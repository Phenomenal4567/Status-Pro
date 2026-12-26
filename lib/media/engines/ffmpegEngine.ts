import type { FFmpeg } from '@ffmpeg/ffmpeg';
import { isAudioCodecContainerCompatible } from '@/lib/media/capabilities/detect';
import { MediaProcessingError, normalizeMediaError } from '@/lib/media/errors';
import type { CropRect, EncodingQualityLevel, RotationDegrees, VideoOutputFormat } from '@/lib/media/presets';
import type { VideoEngineTaskRequest } from './mediabunnyEngine';

export interface FfmpegTaskResult {
  buffer: ArrayBuffer;
  mimeType: string;
  engineUsed: 'ffmpeg-wasm';
  streamCopied: boolean;
  audioPreserved: boolean;
  audioStreamCopied?: boolean;
  notes: string[];
}

let ffmpegInstance: FFmpeg | null = null;
let ffmpegLoadingPromise: Promise<FFmpeg> | null = null;

function getOutputMime(format: VideoOutputFormat): string {
  if (format === 'mov') return 'video/quicktime';
  if (format === 'webm') return 'video/webm';
  return 'video/mp4';
}

function getInputExtension(blob: Blob): string {
  const name = blob instanceof File ? blob.name.toLowerCase() : '';
  const match = name.match(/\.([a-z0-9]{2,5})$/);
  if (match && match[1]) return match[1];
  if (blob.type.includes('quicktime')) return 'mov';
  if (blob.type.includes('webm')) return 'webm';
  if (blob.type.includes('matroska')) return 'mkv';
  return 'mp4';
}

function buildRotationFilter(rotate?: RotationDegrees): string | null {
  if (rotate === 90) return 'transpose=1';
  if (rotate === 180) return 'transpose=1,transpose=1';
  if (rotate === 270) return 'transpose=2';
  return null;
}

function buildCropFilter(crop?: CropRect): string | null {
  if (!crop) return null;
  const w = Math.max(2, Math.round(crop.width));
  const h = Math.max(2, Math.round(crop.height));
  const x = Math.max(0, Math.round(crop.x));
  const y = Math.max(0, Math.round(crop.y));
  return `crop=${w}:${h}:${x}:${y}`;
}

function qualityToCrf(level?: EncodingQualityLevel): string {
  if (level === 'high') return '18';
  if (level === 'compact') return '27';
  return '21';
}

export async function loadFfmpegLazy(
  onProgress?: (progress: number, stage: string) => void,
  signal?: AbortSignal,
): Promise<FFmpeg> {
  if (ffmpegInstance && ffmpegInstance.loaded) {
    return ffmpegInstance;
  }
  if (ffmpegLoadingPromise) {
    return ffmpegLoadingPromise;
  }

  ffmpegLoadingPromise = (async () => {
    try {
      onProgress?.(0.03, 'Loading offline FFmpeg.wasm fallback engine…');
      const [{ FFmpeg: FFmpegClass }] = await Promise.all([import('@ffmpeg/ffmpeg')]);
      const instance = new FFmpegClass();

      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const coreURL = `${origin}/ffmpeg/ffmpeg-core.js`;
      const wasmURL = `${origin}/ffmpeg/ffmpeg-core.wasm`;

      await instance.load({ coreURL, wasmURL }, { signal });
      ffmpegInstance = instance;
      return instance;
    } catch (err) {
      ffmpegInstance = null;
      const msg = err instanceof Error ? err.message : String(err);
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        throw new MediaProcessingError(
          'OFFLINE_ASSET_UNAVAILABLE',
          'FFmpeg.wasm fallback assets are not cached offline yet. Connect once and tap "Cache Fallback Engine" in Settings.',
          msg,
        );
      }
      throw new MediaProcessingError(
        'FFMPEG_INIT_FAILED',
        'Failed to initialize the FFmpeg.wasm fallback engine in this browser.',
        msg,
      );
    } finally {
      ffmpegLoadingPromise = null;
    }
  })();

  return ffmpegLoadingPromise;
}

export function terminateFfmpegInstance(): void {
  if (ffmpegInstance) {
    try {
      ffmpegInstance.terminate();
    } catch {
      // ignore
    }
    ffmpegInstance = null;
  }
}

export function buildFfmpegArgs(
  inputFile: string,
  outputFile: string,
  request: VideoEngineTaskRequest,
): { args: string[]; streamCopied: boolean; audioStreamCopied: boolean } {
  const hasGeometricEdit = Boolean(
    request.crop ||
      (request.rotate !== undefined && request.rotate !== 0) ||
      request.targetWidth ||
      request.targetHeight,
  );
  const hasTrim = request.trimStartSec !== undefined || request.trimEndSec !== undefined;
  const streamCopy = request.preferStreamCopy && !hasGeometricEdit && !request.targetFps;

  const args: string[] = [];

  if (streamCopy) {
    if (request.trimStartSec !== undefined && request.trimStartSec > 0) {
      args.push('-ss', String(request.trimStartSec));
    }
    args.push('-i', inputFile);
    if (request.trimEndSec !== undefined) {
      const dur = Math.max(0.1, request.trimEndSec - (request.trimStartSec ?? 0));
      args.push('-t', String(dur));
    }
    args.push('-c:v', 'copy');
    if (request.preserveAudio) {
      args.push('-c:a', 'copy');
    } else {
      args.push('-an');
    }
    if (hasTrim) {
      args.push('-avoid_negative_ts', 'make_zero');
    }
    if (request.outputFormat === 'mp4' || request.outputFormat === 'mov') {
      args.push('-movflags', '+faststart');
    }
    args.push(outputFile);
    return { args, streamCopied: true, audioStreamCopied: request.preserveAudio };
  }

  // Fast, frame-accurate input seeking (-ss before -i uses container index in O(1)
  // and remains frame-accurate during transcoding in modern FFmpeg, avoiding O(N²) full decode on splits).
  if (request.trimStartSec !== undefined && request.trimStartSec > 0) {
    args.push('-ss', String(request.trimStartSec));
  }
  args.push('-i', inputFile);
  if (request.trimEndSec !== undefined) {
    const dur = Math.max(0.1, request.trimEndSec - (request.trimStartSec ?? 0));
    args.push('-t', String(dur));
  }

  const filters: string[] = [];
  const rot = buildRotationFilter(request.rotate);
  if (rot) filters.push(rot);
  const crop = buildCropFilter(request.crop);
  if (crop) filters.push(crop);
  if (request.targetWidth && request.targetHeight) {
    const needsScale =
      !request.sourceWidth ||
      !request.sourceHeight ||
      Boolean(request.crop) ||
      Boolean(rot) ||
      request.targetWidth !== request.sourceWidth ||
      request.targetHeight !== request.sourceHeight;
    if (needsScale) {
      filters.push(`scale=${request.targetWidth}:${request.targetHeight}:flags=lanczos`);
    }
  }
  if (filters.length > 0) {
    args.push('-vf', filters.join(','));
  }

  if (request.targetFps && request.targetFps > 0) {
    args.push('-r', String(request.targetFps));
  }

  if (request.outputFormat === 'webm') {
    args.push('-c:v', 'libvpx', '-b:v', `${Math.round((request.targetBitrateBps ?? 4_000_000) / 1000)}k`);
  } else {
    args.push('-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p');
    if (request.targetBitrateBps && request.targetBitrateBps > 0) {
      const kbps = Math.round(request.targetBitrateBps / 1000);
      args.push('-b:v', `${kbps}k`, '-maxrate', `${Math.round(kbps * 1.35)}k`, '-bufsize', `${kbps * 2}k`);
    } else {
      args.push('-crf', qualityToCrf(request.encodingQuality));
    }
  }

  // Stream-copy compatible audio without re-encoding when not trimming
  const canCopyAudio =
    request.preserveAudio &&
    !hasTrim &&
    isAudioCodecContainerCompatible(request.sourceAudioCodec, request.outputFormat);

  if (request.preserveAudio) {
    if (canCopyAudio) {
      args.push('-c:a', 'copy');
    } else if (request.outputFormat === 'webm') {
      args.push('-c:a', 'libopus', '-b:a', `${request.audioBitrateKbps ?? 128}k`);
    } else {
      args.push('-c:a', 'aac', '-b:a', `${request.audioBitrateKbps ?? 160}k`);
    }
  } else {
    args.push('-an');
  }

  if (request.outputFormat === 'mp4' || request.outputFormat === 'mov') {
    args.push('-movflags', '+faststart');
  }

  args.push(outputFile);
  return { args, streamCopied: false, audioStreamCopied: canCopyAudio };
}

export async function runFfmpegTask(
  request: VideoEngineTaskRequest,
): Promise<FfmpegTaskResult> {
  if (request.signal?.aborted) {
    throw new MediaProcessingError('CANCELLED', 'Processing was cancelled.');
  }

  const ffmpeg = await loadFfmpegLazy(request.onProgress, request.signal);
  const runId = crypto.randomUUID().slice(0, 8);
  const inName = `in_${runId}.${getInputExtension(request.file)}`;
  const outName = `out_${runId}.${request.outputFormat}`;

  let lastProgressAt = 0;
  const onProgressEvent = ({ progress }: { progress: number }) => {
    const now = performance.now();
    if (now - lastProgressAt < 100 && progress < 0.99) return;
    lastProgressAt = now;
    const clamped = Math.max(0, Math.min(1, progress));
    request.onProgress?.(0.1 + clamped * 0.85, 'Processing with FFmpeg.wasm fallback…');
  };

  const onAbort = () => {
    terminateFfmpegInstance();
  };

  ffmpeg.on('progress', onProgressEvent);
  request.signal?.addEventListener('abort', onAbort, { once: true });

  try {
    request.onProgress?.(0.08, 'Preparing local buffer for FFmpeg.wasm…');
    const bytes = new Uint8Array(await request.file.arrayBuffer());
    await ffmpeg.writeFile(inName, bytes, { signal: request.signal, transfer: true });

    const { args, streamCopied, audioStreamCopied } = buildFfmpegArgs(inName, outName, request);
    const exitCode = await ffmpeg.exec(args, -1, { signal: request.signal });

    if (request.signal?.aborted) {
      throw new MediaProcessingError('CANCELLED', 'Processing was cancelled.');
    }
    if (exitCode !== 0) {
      throw new MediaProcessingError(
        'EXPORT_FAILED',
        `FFmpeg.wasm exited with error code ${exitCode}. The file codec or settings may not be supported.`,
        `ffmpeg_exit:${exitCode}`,
      );
    }

    const outData = await ffmpeg.readFile(outName, 'binary', { signal: request.signal });
    const outBytes =
      typeof outData === 'string'
        ? new TextEncoder().encode(outData)
        : new Uint8Array(outData);

    // Avoid duplicating the entire output ArrayBuffer when outBytes already owns it exclusively
    let outBuffer: ArrayBuffer;
    if (
      outBytes.buffer instanceof ArrayBuffer &&
      outBytes.byteOffset === 0 &&
      outBytes.byteLength === outBytes.buffer.byteLength
    ) {
      outBuffer = outBytes.buffer;
    } else {
      const copy = new Uint8Array(outBytes.byteLength);
      copy.set(outBytes);
      outBuffer = copy.buffer;
    }

    request.onProgress?.(1, 'Finalized output file.');

    const notes: string[] = [
      streamCopied
        ? 'Processed locally via FFmpeg.wasm stream-copy without re-encoding.'
        : 'Encoded locally via FFmpeg.wasm software fallback.',
    ];
    if (!streamCopied && audioStreamCopied) {
      notes.push('Original audio stream was copied without re-encoding.');
    }
    if (streamCopied && (request.trimStartSec !== undefined || request.trimEndSec !== undefined)) {
      notes.push(
        'Stream-copy cuts align to keyframes rather than exact timestamps. Switch to Exact Cuts for frame-accurate boundaries.',
      );
    }

    return {
      buffer: outBuffer,
      mimeType: getOutputMime(request.outputFormat),
      engineUsed: 'ffmpeg-wasm',
      streamCopied,
      audioPreserved: request.preserveAudio,
      audioStreamCopied,
      notes,
    };
  } catch (err) {
    if (request.signal?.aborted) {
      throw new MediaProcessingError('CANCELLED', 'Processing was cancelled.');
    }
    throw normalizeMediaError(err, 'EXPORT_FAILED');
  } finally {
    ffmpeg.off('progress', onProgressEvent);
    request.signal?.removeEventListener('abort', onAbort);
    if (ffmpegInstance?.loaded) {
      await Promise.allSettled([
        ffmpegInstance.deleteFile(inName),
        ffmpegInstance.deleteFile(outName),
      ]);
    }
  }
}
