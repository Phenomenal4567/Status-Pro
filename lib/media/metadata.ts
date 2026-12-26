import { ALL_FORMATS, BlobSource, Input, UnsupportedInputFormatError } from 'mediabunny';
import { MediaProcessingError, normalizeMediaError } from '@/lib/media/errors';
import type { RotationDegrees } from '@/lib/media/presets';

export interface VideoColorInfo {
  primaries: string | null;
  transfer: string | null;
  matrix: string | null;
  fullRange: boolean | null;
}

export interface VideoMetadata {
  name: string;
  size: number;
  mimeType: string;
  containerFormat: string;
  durationSec: number;
  width: number;
  height: number;
  codedWidth: number;
  codedHeight: number;
  rotation: RotationDegrees;
  flipped: boolean;
  videoCodec: string | null;
  videoCodecParameterString: string | null;
  fps: number;
  fpsIsConstant: boolean;
  bitrateBps: number | null;
  hasAudio: boolean;
  audioCodec: string | null;
  audioChannels: number | null;
  audioSampleRate: number | null;
  isHdr: boolean;
  colorSpace: VideoColorInfo;
  canDecodeVideo: boolean;
  canDecodeAudio: boolean;
  probedBy: 'mediabunny' | 'html-video-fallback';
}

function normalizeRotationDeg(rot: number): RotationDegrees {
  const mod = ((Math.round(rot) % 360) + 360) % 360;
  if (mod === 90 || mod === 180 || mod === 270) return mod;
  return 0;
}

async function probeViaHtmlVideo(file: Blob, name: string): Promise<VideoMetadata> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    throw new MediaProcessingError(
      'UNSUPPORTED_FORMAT',
      'Unable to inspect this video container format.',
    );
  }

  const url = URL.createObjectURL(file);
  try {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(
          new MediaProcessingError(
            'CORRUPTED_MEDIA',
            'Timed out while reading video metadata. The file may be corrupted or unsupported.',
          ),
        );
      }, 15_000);

      video.onloadedmetadata = () => {
        clearTimeout(timeout);
        resolve();
      };
      video.onerror = () => {
        clearTimeout(timeout);
        reject(
          new MediaProcessingError(
            'UNSUPPORTED_FORMAT',
            'This browser could not read the video container. The file may be corrupted or use an unsupported container.',
          ),
        );
      };
      video.src = url;
    });

    const width = video.videoWidth || 0;
    const height = video.videoHeight || 0;
    const durationSec = Number.isFinite(video.duration) ? video.duration : 0;

    if (width <= 0 || height <= 0) {
      throw new MediaProcessingError(
        'CORRUPTED_MEDIA',
        'No readable video stream was found in this file.',
      );
    }

    return {
      name,
      size: file.size,
      mimeType: file.type || 'video/mp4',
      containerFormat: file.type || 'unknown',
      durationSec,
      width,
      height,
      codedWidth: width,
      codedHeight: height,
      rotation: 0,
      flipped: false,
      videoCodec: null,
      videoCodecParameterString: null,
      fps: 30,
      fpsIsConstant: false,
      bitrateBps: durationSec > 0 ? Math.round((file.size * 8) / durationSec) : null,
      hasAudio: true, // HTML video cannot reliably tell without playing; assume audio may exist so we preserve it
      audioCodec: null,
      audioChannels: null,
      audioSampleRate: null,
      isHdr: false,
      colorSpace: { primaries: null, transfer: null, matrix: null, fullRange: null },
      canDecodeVideo: false,
      canDecodeAudio: false,
      probedBy: 'html-video-fallback',
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Inspects container and track metadata locally using Mediabunny (with HTMLVideo fallback for uncommon containers).
 */
export async function inspectVideoMetadata(
  file: Blob,
  filename?: string,
): Promise<VideoMetadata> {
  const name = filename ?? (file instanceof File ? file.name : 'video.mp4');
  if (file.size === 0) {
    throw new MediaProcessingError('CORRUPTED_MEDIA', 'This video file is empty (0 bytes).');
  }

  const input = new Input({
    formats: ALL_FORMATS,
    source: new BlobSource(file),
  });

  try {
    const [format, videoTrack, audioTrack, mimeType] = await Promise.all([
      input.getFormat(),
      input.getPrimaryVideoTrack(),
      input.getPrimaryAudioTrack(),
      input.getMimeType().catch(() => file.type || 'video/mp4'),
    ]);

    if (!videoTrack) {
      throw new MediaProcessingError(
        'CORRUPTED_MEDIA',
        'No video track was found in this file. Please choose a valid video file.',
      );
    }

    const [
      durationFromMeta,
      displayWidth,
      displayHeight,
      codedWidth,
      codedHeight,
      rotation,
      flipped,
      videoCodec,
      videoCodecParam,
      colorSpaceRaw,
      isHdr,
      canDecodeVideo,
      fpsMetrics,
      avgBitrate,
    ] = await Promise.all([
      input.getDurationFromMetadata().catch(() => null),
      videoTrack.getDisplayWidth(),
      videoTrack.getDisplayHeight(),
      videoTrack.getCodedWidth(),
      videoTrack.getCodedHeight(),
      videoTrack.getRotation(),
      videoTrack.getFlip(),
      videoTrack.getCodec(),
      videoTrack.getCodecParameterString().catch(() => null),
      videoTrack.getColorSpace().catch(() => ({}) as VideoColorSpaceInit),
      videoTrack.hasHighDynamicRange().catch(() => false),
      videoTrack.canDecode().catch(() => false),
      videoTrack
        .computeFrameRateMetrics({ targetPacketCount: 90 })
        .catch(() => null),
      videoTrack.getAverageBitrate().catch(() => null),
    ]);

    // Only pay the cost of packet-scanning duration if container metadata lacks it
    const durationSec =
      durationFromMeta !== null && Number.isFinite(durationFromMeta) && durationFromMeta > 0
        ? durationFromMeta
        : await input.computeDuration().catch(() => 0);

    let audioCodec: string | null = null;
    let audioChannels: number | null = null;
    let audioSampleRate: number | null = null;
    let canDecodeAudio = true;

    if (audioTrack) {
      const [aCodec, aCh, aSr, aDec] = await Promise.all([
        audioTrack.getCodec(),
        audioTrack.getNumberOfChannels(),
        audioTrack.getSampleRate(),
        audioTrack.canDecode().catch(() => false),
      ]);
      audioCodec = aCodec;
      audioChannels = aCh;
      audioSampleRate = aSr;
      canDecodeAudio = aDec;
    }

    const fps =
      fpsMetrics && Number.isFinite(fpsMetrics.bestGuessFrameRate) && fpsMetrics.bestGuessFrameRate > 0
        ? Number(fpsMetrics.bestGuessFrameRate.toFixed(2))
        : 30;

    return {
      name,
      size: file.size,
      mimeType: mimeType || file.type || 'video/mp4',
      containerFormat: format.name,
      durationSec: Number(durationSec.toFixed(3)),
      width: displayWidth,
      height: displayHeight,
      codedWidth,
      codedHeight,
      rotation: normalizeRotationDeg(rotation),
      flipped,
      videoCodec,
      videoCodecParameterString: videoCodecParam,
      fps,
      fpsIsConstant: Boolean(fpsMetrics?.frameRateIsConstant),
      bitrateBps:
        avgBitrate && Number.isFinite(avgBitrate)
          ? Math.round(avgBitrate)
          : durationSec > 0
            ? Math.round((file.size * 8) / durationSec)
            : null,
      hasAudio: Boolean(audioTrack),
      audioCodec,
      audioChannels,
      audioSampleRate,
      isHdr: Boolean(isHdr),
      colorSpace: {
        primaries: colorSpaceRaw.primaries ?? null,
        transfer: colorSpaceRaw.transfer ?? null,
        matrix: colorSpaceRaw.matrix ?? null,
        fullRange: colorSpaceRaw.fullRange ?? null,
      },
      canDecodeVideo,
      canDecodeAudio,
      probedBy: 'mediabunny',
    };
  } catch (err) {
    if (err instanceof UnsupportedInputFormatError) {
      return probeViaHtmlVideo(file, name);
    }
    throw normalizeMediaError(err, 'CORRUPTED_MEDIA');
  } finally {
    input.dispose();
  }
}
