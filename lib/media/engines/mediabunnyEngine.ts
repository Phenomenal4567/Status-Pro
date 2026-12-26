import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Conversion,
  ConversionCanceledError,
  Input,
  MovOutputFormat,
  Mp4OutputFormat,
  Output,
  Quality,
  WebMOutputFormat,
  type ConversionAudioOptions,
  type ConversionCopyOptions,
  type ConversionVideoOptions,
} from 'mediabunny';
import { MediaProcessingError, normalizeMediaError } from '@/lib/media/errors';
import type { CropRect, EncodingQualityLevel, RotationDegrees, VideoOutputFormat } from '@/lib/media/presets';

export interface VideoEngineTaskRequest {
  file: Blob;
  outputFormat: VideoOutputFormat;
  preferStreamCopy: boolean;
  forceStreamCopyOnly?: boolean;
  targetWidth?: number;
  targetHeight?: number;
  targetBitrateBps?: number;
  targetFps?: number;
  encodingQuality?: EncodingQualityLevel;
  preserveAudio: boolean;
  audioBitrateKbps?: number;
  trimStartSec?: number;
  trimEndSec?: number;
  crop?: CropRect;
  rotate?: RotationDegrees;
  bakeTransformations?: boolean;
  onProgress?: (progress: number, stage: string) => void;
  signal?: AbortSignal;
}

export interface VideoEngineTaskResult {
  buffer: ArrayBuffer;
  mimeType: string;
  engineUsed: 'mediabunny-webcodecs' | 'mediabunny-remux';
  streamCopied: boolean;
  audioPreserved: boolean;
  notes: string[];
}

function createOutputFormat(format: VideoOutputFormat) {
  if (format === 'mov') {
    return new MovOutputFormat({ fastStart: 'in-memory' });
  }
  if (format === 'webm') {
    return new WebMOutputFormat();
  }
  return new Mp4OutputFormat({ fastStart: 'in-memory' });
}

function getOutputMime(format: VideoOutputFormat): string {
  if (format === 'mov') return 'video/quicktime';
  if (format === 'webm') return 'video/webm';
  return 'video/mp4';
}

function mapQualityLevel(level: EncodingQualityLevel | undefined, bitrateBps?: number): Quality {
  if (bitrateBps && bitrateBps > 0) {
    return new Quality({ bitrate: bitrateBps, bitrateMode: 'variable' });
  }
  if (level === 'high') return new Quality('high');
  if (level === 'compact') return new Quality('low');
  return new Quality('medium');
}

export async function runMediabunnyTask(
  request: VideoEngineTaskRequest,
): Promise<VideoEngineTaskResult> {
  if (request.signal?.aborted) {
    throw new MediaProcessingError('CANCELLED', 'Processing was cancelled.');
  }

  const input = new Input({
    formats: ALL_FORMATS,
    source: new BlobSource(request.file),
  });

  let activeConversion: Conversion | null = null;

  const onAbort = () => {
    if (activeConversion) {
      activeConversion.cancel().catch(() => {});
    }
    input.dispose();
  };

  request.signal?.addEventListener('abort', onAbort, { once: true });

  try {
    const primaryVideo = await input.getPrimaryVideoTrack();
    const primaryAudio = await input.getPrimaryAudioTrack();
    if (!primaryVideo) {
      throw new MediaProcessingError('CORRUPTED_MEDIA', 'No video track found in source file.');
    }

    const target = new BufferTarget();
    const output = new Output({
      format: createOutputFormat(request.outputFormat),
      target,
    });

    const hasGeometricEdit = Boolean(
      request.crop ||
        (request.rotate !== undefined && request.rotate !== 0) ||
        request.targetWidth ||
        request.targetHeight,
    );
    const hasTrim = request.trimStartSec !== undefined || request.trimEndSec !== undefined;
    const isStreamCopyAttempt = request.preferStreamCopy && !hasGeometricEdit && !request.targetFps;

    const videoOptions: ConversionVideoOptions = {};
    if (!isStreamCopyAttempt) {
      videoOptions.forceTranscode = true;
      videoOptions.codec = request.outputFormat === 'webm' ? 'vp9' : 'avc';
      videoOptions.quality = mapQualityLevel(request.encodingQuality, request.targetBitrateBps);
      videoOptions.hardwareAcceleration = 'no-preference';
      if (request.rotate !== undefined && request.rotate !== 0) {
        videoOptions.rotate = request.rotate;
      }
      if (request.crop) {
        videoOptions.crop = {
          left: Math.max(0, Math.round(request.crop.x)),
          top: Math.max(0, Math.round(request.crop.y)),
          width: Math.max(2, Math.round(request.crop.width)),
          height: Math.max(2, Math.round(request.crop.height)),
        };
      }
      if (request.targetWidth && request.targetHeight) {
        videoOptions.width = request.targetWidth;
        videoOptions.height = request.targetHeight;
        videoOptions.fit = 'cover';
      }
      if (request.targetFps && request.targetFps > 0) {
        videoOptions.frameRate = request.targetFps;
      }
      if (request.bakeTransformations) {
        videoOptions.allowTransformationMetadata = false;
      }
    }

    const audioOptions: ConversionAudioOptions = !request.preserveAudio
      ? { discard: true }
      : isStreamCopyAttempt
        ? {}
        : {
            codec: request.outputFormat === 'webm' ? 'opus' : 'aac',
            quality: new Quality({
              bitrate: (request.audioBitrateKbps ?? 160) * 1000,
              bitrateMode: 'variable',
            }),
          };

    const copyOptions: ConversionCopyOptions | false = isStreamCopyAttempt
      ? {
          mode: request.forceStreamCopyOnly ? 'forced' : 'preferred',
          boundaryPolicy: 'expand',
          shiftTolerance: hasTrim ? Infinity : 0,
        }
      : false;

    request.onProgress?.(0.05, isStreamCopyAttempt ? 'Analyzing streams for remux…' : 'Configuring WebCodecs pipeline…');

    const conversion = await Conversion.init({
      input,
      output,
      tracks: 'primary',
      video: videoOptions,
      audio: audioOptions,
      trim: hasTrim
        ? {
            start: request.trimStartSec,
            end: request.trimEndSec,
          }
        : undefined,
      copy: copyOptions,
      showWarnings: false,
    });

    activeConversion = conversion;

    if (!conversion.isValid) {
      const reasons = conversion.discardedTracks
        .map((d) => `${d.track.type}: ${d.reason}`)
        .join(', ');
      throw new MediaProcessingError(
        'UNSUPPORTED_CODEC',
        request.forceStreamCopyOnly
          ? `Direct stream-copy is not compatible with this file (${reasons || 'incompatible stream'}). Switch to re-encoding mode to process it.`
          : `WebCodecs cannot process this media configuration (${reasons || 'invalid track setup'}).`,
        reasons,
      );
    }

    // Verify audio was not silently dropped when requested and present in source
    const audioWasDiscarded =
      Boolean(primaryAudio) &&
      request.preserveAudio &&
      conversion.discardedTracks.some((d) => d.track.type === 'audio' && d.reason !== 'discarded_by_user');

    if (audioWasDiscarded) {
      const audioDiscardReason = conversion.discardedTracks.find((d) => d.track.type === 'audio')?.reason;
      throw new MediaProcessingError(
        'UNSUPPORTED_CODEC',
        `Audio track could not be preserved via WebCodecs (${audioDiscardReason ?? 'codec unsupported'}).`,
        `audio_discarded:${audioDiscardReason}`,
      );
    }

    conversion.onProgress = (progress) => {
      const scaled = 0.08 + Math.max(0, Math.min(1, progress)) * 0.88;
      request.onProgress?.(
        scaled,
        isStreamCopyAttempt ? 'Remuxing streams without re-encoding…' : 'Encoding video with WebCodecs…',
      );
    };

    await conversion.execute();

    if (request.signal?.aborted) {
      throw new MediaProcessingError('CANCELLED', 'Processing was cancelled.');
    }

    const buffer = target.buffer;
    if (!buffer || buffer.byteLength === 0) {
      throw new MediaProcessingError(
        'EXPORT_FAILED',
        'Output container finalized with 0 bytes.',
      );
    }

    request.onProgress?.(1, 'Finalized output file.');

    const notes: string[] = [];
    if (isStreamCopyAttempt) {
      notes.push('Original video and audio streams were remuxed without re-encoding.');
      if (hasTrim) {
        notes.push(
          'Stream-copy cuts align to the nearest keyframes to avoid re-encoding, so exact start/end timestamps may shift slightly.',
        );
      }
    } else {
      notes.push('Encoded locally using Mediabunny and browser-native WebCodecs.');
    }

    const audioPreserved =
      Boolean(primaryAudio) &&
      request.preserveAudio &&
      conversion.utilizedTracks.some((t) => t.type === 'audio');

    return {
      buffer,
      mimeType: getOutputMime(request.outputFormat),
      engineUsed: isStreamCopyAttempt ? 'mediabunny-remux' : 'mediabunny-webcodecs',
      streamCopied: isStreamCopyAttempt,
      audioPreserved,
      notes,
    };
  } catch (err) {
    if (err instanceof ConversionCanceledError || request.signal?.aborted) {
      throw new MediaProcessingError('CANCELLED', 'Processing was cancelled.');
    }
    throw normalizeMediaError(err, 'EXPORT_FAILED');
  } finally {
    request.signal?.removeEventListener('abort', onAbort);
    input.dispose();
  }
}
