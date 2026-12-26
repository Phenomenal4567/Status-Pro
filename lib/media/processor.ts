import {
  detectBrowserCapabilities,
  selectVideoProcessingEngine,
  type BrowserCapabilities,
} from '@/lib/media/capabilities/detect';
import { runFfmpegTask } from '@/lib/media/engines/ffmpegEngine';
import type { VideoEngineTaskRequest } from '@/lib/media/engines/mediabunnyEngine';
import { MediaProcessingError, normalizeMediaError } from '@/lib/media/errors';
import { inspectVideoMetadata, type VideoMetadata } from '@/lib/media/metadata';
import { buildSplitSegmentName, buildVideoExportName } from '@/lib/media/naming';
import {
  calculateAspectCropRect,
  calculateRecommendedBitrateBps,
  calculateSplitSegments,
  calculateTargetDimensions,
  getRotatedDimensions,
  planVideoOptimization,
  VIDEO_PRESETS,
  type AspectRatioPreset,
  type CropRect,
  type EncodingQualityLevel,
  type RotationDegrees,
  type VideoOutputFormat,
  type VideoPresetId,
} from '@/lib/media/presets';
import { registerJob, updateJobStatus, type MediaToolKind } from '@/lib/storage/db';
import { runMediabunnyInWorker } from '@/workers/mediaWorkerClient';

// Memory-safe concurrency gate: serialize high-memory video operations (max 1 at a time)
let activeVideoQueue: Promise<void> = Promise.resolve();

async function withVideoConcurrencyLock<T>(fn: () => Promise<T>): Promise<T> {
  const prev = activeVideoQueue;
  let release!: () => void;
  activeVideoQueue = new Promise<void>((resolve) => {
    release = resolve;
  });
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}

export interface VideoOptimizeParams {
  file: File;
  metadata?: VideoMetadata;
  preset: VideoPresetId;
  maxLongEdge?: number | null; // override preset resolution if provided (undefined = preset default)
  customBitrateMbps?: number | null;
  targetFps?: number | null; // null/undefined = preserve original FPS
  preserveAudio: boolean;
  outputFormat: VideoOutputFormat;
  encodingQuality?: EncodingQualityLevel;
  allowHdrToSdrFallback?: boolean;
  allowFallbackFromOriginal?: boolean;
  onProgress?: (progress: number, stage: string, engineLabel: string) => void;
  signal?: AbortSignal;
}

export interface ProcessedVideoOutput {
  blob: Blob;
  filename: string;
  mimeType: string;
  originalSize: number;
  outputSize: number;
  width: number;
  height: number;
  durationSec: number;
  engineUsed: string;
  streamCopied: boolean;
  audioPreserved: boolean;
  audioStreamCopied?: boolean;
  hardwareAccelerated?: boolean;
  notes: string[];
}

async function executeRoutedVideoTask(params: {
  tool: MediaToolKind;
  fileName: string;
  metadata: VideoMetadata;
  task: Omit<VideoEngineTaskRequest, 'onProgress' | 'signal'>;
  requiresVideoTranscode: boolean;
  allowHdrToSdrFallback?: boolean;
  onProgress?: (progress: number, stage: string, engineLabel: string) => void;
  signal?: AbortSignal;
}): Promise<{
  buffer: ArrayBuffer;
  mimeType: string;
  engineUsed: string;
  streamCopied: boolean;
  audioPreserved: boolean;
  audioStreamCopied?: boolean;
  hardwareAccelerated?: boolean;
  notes: string[];
}> {
  if (params.signal?.aborted) {
    throw new MediaProcessingError('CANCELLED', 'Processing was cancelled.');
  }

  // Explicit HDR protection: do not silently downgrade HDR to SDR
  if (params.metadata.isHdr && params.requiresVideoTranscode && !params.allowHdrToSdrFallback) {
    throw new MediaProcessingError(
      'HDR_UNSUPPORTED',
      'This video is HDR / wide-gamut. Re-encoding in the browser may convert HDR to SDR. Use "Original Quality" remuxing to preserve HDR untouched, or enable "Allow SDR conversion for HDR videos" to proceed explicitly.',
    );
  }

  const capabilities: BrowserCapabilities = await detectBrowserCapabilities();
  const decision = selectVideoProcessingEngine({
    capabilities,
    sourceVideoCodec: params.metadata.videoCodec,
    sourceAudioCodec: params.metadata.audioCodec,
    targetOutputFormat: params.task.outputFormat,
    preferStreamCopy: params.task.preferStreamCopy,
    requiresVideoTranscode: params.requiresVideoTranscode,
    hasAudio: params.metadata.hasAudio && params.task.preserveAudio,
    isHdr: params.metadata.isHdr,
    trackCanDecodeVideo:
      params.metadata.probedBy === 'mediabunny' ? params.metadata.canDecodeVideo : undefined,
    trackCanDecodeAudio:
      params.metadata.probedBy === 'mediabunny' ? params.metadata.canDecodeAudio : undefined,
    targetWidth: params.task.targetWidth ?? params.metadata.width,
    targetHeight: params.task.targetHeight ?? params.metadata.height,
  });

  if (decision.engine === 'unsupported') {
    throw new MediaProcessingError('UNSUPPORTED_CODEC', decision.reason);
  }

  const jobId = crypto.randomUUID();
  await registerJob({
    id: jobId,
    tool: params.tool,
    status: 'running',
    fileName: params.fileName,
  }).catch(() => {});

  // Enrich task with inspected source stream metadata for accurate encoder & audio-copy decisions
  const enrichedTask: Omit<VideoEngineTaskRequest, 'onProgress' | 'signal'> = {
    ...params.task,
    sourceAudioCodec: params.metadata.audioCodec,
    sourceFps: params.metadata.fps,
    sourceFpsIsConstant: params.metadata.fpsIsConstant,
    sourceWidth: params.metadata.width,
    sourceHeight: params.metadata.height,
    sourceRotation: params.metadata.rotation,
    hardwareAcceleration: decision.hardwareAcceleration,
  };

  try {
    if (decision.engine === 'mediabunny-webcodecs') {
      const label = decision.canStreamCopy
        ? 'Direct Stream Remux'
        : decision.hardwareAcceleration === 'prefer-hardware'
          ? 'Hardware WebCodecs'
          : 'Mediabunny + WebCodecs';
      try {
        const res = await runMediabunnyInWorker({
          ...enrichedTask,
          signal: params.signal,
          onProgress: (p, stage) => params.onProgress?.(p, stage, label),
        });
        await updateJobStatus(jobId, 'completed').catch(() => {});
        return {
          ...res,
          notes: [...res.notes, ...decision.warnings],
        };
      } catch (primaryErr) {
        const normalized = normalizeMediaError(primaryErr, 'EXPORT_FAILED');
        if (normalized.code === 'CANCELLED') {
          await updateJobStatus(jobId, 'cancelled').catch(() => {});
          throw normalized;
        }
        // If user explicitly required stream-copy only, do not silently transcode
        if (params.task.forceStreamCopyOnly) {
          await updateJobStatus(jobId, 'failed').catch(() => {});
          throw normalized;
        }
        // Fall back lazily to FFmpeg.wasm if available
        if (!capabilities.hasWebAssembly) {
          await updateJobStatus(jobId, 'failed').catch(() => {});
          throw normalized;
        }
        params.onProgress?.(
          0.05,
          'WebCodecs configuration unsupported — switching to FFmpeg.wasm fallback…',
          'FFmpeg.wasm Fallback',
        );
        const fallbackRes = await runFfmpegTask({
          ...enrichedTask,
          signal: params.signal,
          onProgress: (p, stage) => params.onProgress?.(p, stage, 'FFmpeg.wasm Fallback'),
        });
        await updateJobStatus(jobId, 'completed').catch(() => {});
        return {
          ...fallbackRes,
          notes: [
            `Fell back to FFmpeg.wasm after WebCodecs reported: ${normalized.userMessage}`,
            ...fallbackRes.notes,
            ...decision.warnings,
          ],
        };
      }
    }

    // Direct FFmpeg.wasm fallback path
    const ffRes = await runFfmpegTask({
      ...enrichedTask,
      signal: params.signal,
      onProgress: (p, stage) => params.onProgress?.(p, stage, 'FFmpeg.wasm Fallback'),
    });
    await updateJobStatus(jobId, 'completed').catch(() => {});
    return {
      ...ffRes,
      notes: [...ffRes.notes, ...decision.warnings],
    };
  } catch (err) {
    const normalized = normalizeMediaError(err, 'EXPORT_FAILED');
    await updateJobStatus(
      jobId,
      normalized.code === 'CANCELLED' ? 'cancelled' : 'failed',
    ).catch(() => {});
    throw normalized;
  }
}

export async function processVideoOptimize(
  params: VideoOptimizeParams,
): Promise<ProcessedVideoOutput> {
  return withVideoConcurrencyLock(async () => {
    const metadata = params.metadata ?? (await inspectVideoMetadata(params.file));
    const presetDef = VIDEO_PRESETS[params.preset];

    const plan = planVideoOptimization({
      width: metadata.width,
      height: metadata.height,
      fps: metadata.fps,
      durationSec: metadata.durationSec,
      fileSizeBytes: metadata.size,
      bitrateBps: metadata.bitrateBps,
      videoCodec: metadata.videoCodec,
      audioCodec: metadata.audioCodec,
      hasAudio: metadata.hasAudio,
      isHdr: metadata.isHdr,
      preset: params.preset,
      maxLongEdge: params.maxLongEdge,
      customBitrateMbps: params.customBitrateMbps,
      targetFps: params.targetFps,
      preserveAudio: params.preserveAudio,
      outputFormat: params.outputFormat,
    });

    const explicitOriginal = presetDef.preferStreamCopy && !plan.needsResize && !plan.needsFpsChange;

    const result = await executeRoutedVideoTask({
      tool: 'video',
      fileName: params.file.name,
      metadata,
      requiresVideoTranscode: !plan.preferStreamCopy,
      allowHdrToSdrFallback: params.allowHdrToSdrFallback,
      onProgress: params.onProgress,
      signal: params.signal,
      task: {
        file: params.file,
        outputFormat: params.outputFormat,
        preferStreamCopy: plan.preferStreamCopy,
        forceStreamCopyOnly: explicitOriginal && !params.allowFallbackFromOriginal,
        smartPassThrough: plan.smartPassThrough,
        targetWidth: plan.needsResize ? plan.targetWidth : undefined,
        targetHeight: plan.needsResize ? plan.targetHeight : undefined,
        targetBitrateBps: plan.preferStreamCopy ? undefined : plan.targetBitrateBps,
        targetFps: plan.needsFpsChange ? (params.targetFps ?? undefined) : undefined,
        encodingQuality: params.encodingQuality ?? presetDef.encodingQuality,
        preserveAudio: params.preserveAudio,
        audioBitrateKbps: presetDef.audioBitrateKbps,
      },
    });

    const blob = new Blob([result.buffer], { type: result.mimeType });
    const filename = buildVideoExportName(
      params.file.name,
      params.preset.replace(/-/g, '_'),
      params.outputFormat,
    );

    return {
      blob,
      filename,
      mimeType: result.mimeType,
      originalSize: params.file.size,
      outputSize: blob.size,
      width: plan.targetWidth,
      height: plan.targetHeight,
      durationSec: metadata.durationSec,
      engineUsed: result.engineUsed,
      streamCopied: result.streamCopied,
      audioPreserved: result.audioPreserved,
      audioStreamCopied: result.audioStreamCopied,
      hardwareAccelerated: result.hardwareAccelerated,
      notes: result.notes,
    };
  });
}

export interface VideoSplitParams {
  file: File;
  metadata?: VideoMetadata;
  segmentDurationSec: number;
  rangeStartSec?: number;
  rangeEndSec?: number;
  mode: 'keyframe-copy' | 'exact-reencode';
  preserveAudio: boolean;
  outputFormat: VideoOutputFormat;
  allowHdrToSdrFallback?: boolean;
  onProgress?: (
    overallProgress: number,
    stage: string,
    engineLabel: string,
    currentSegment: number,
    totalSegments: number,
  ) => void;
  signal?: AbortSignal;
}

export async function processVideoSplit(
  params: VideoSplitParams,
): Promise<ProcessedVideoOutput[]> {
  return withVideoConcurrencyLock(async () => {
    const metadata = params.metadata ?? (await inspectVideoMetadata(params.file));
    const segments = calculateSplitSegments({
      totalDurationSec: metadata.durationSec,
      segmentDurationSec: params.segmentDurationSec,
      rangeStartSec: params.rangeStartSec,
      rangeEndSec: params.rangeEndSec,
    });

    if (segments.length === 0) {
      throw new MediaProcessingError(
        'EXPORT_FAILED',
        'Selected start and end range is too short to produce any video segments.',
      );
    }

    const outputs: ProcessedVideoOutput[] = [];
    const preferStreamCopy = params.mode === 'keyframe-copy';

    for (let i = 0; i < segments.length; i++) {
      if (params.signal?.aborted) {
        throw new MediaProcessingError('CANCELLED', 'Splitting was cancelled.');
      }
      const seg = segments[i]!;
      const segResult = await executeRoutedVideoTask({
        tool: 'splitter',
        fileName: params.file.name,
        metadata,
        requiresVideoTranscode: !preferStreamCopy,
        allowHdrToSdrFallback: params.allowHdrToSdrFallback,
        signal: params.signal,
        onProgress: (p, stage, engineLabel) => {
          const overall = (i + p) / segments.length;
          params.onProgress?.(
            overall,
            `Part ${seg.index}/${segments.length}: ${stage}`,
            engineLabel,
            seg.index,
            segments.length,
          );
        },
        task: {
          file: params.file,
          outputFormat: params.outputFormat,
          preferStreamCopy,
          forceStreamCopyOnly: preferStreamCopy,
          trimStartSec: seg.startSec,
          trimEndSec: seg.endSec,
          preserveAudio: params.preserveAudio,
          encodingQuality: 'high',
          targetBitrateBps: preferStreamCopy
            ? undefined
            : calculateRecommendedBitrateBps({
                width: metadata.width,
                height: metadata.height,
                fps: metadata.fps,
                preset: 'maximum-quality',
                sourceBitrateBps: metadata.bitrateBps,
                sourceVideoCodec: metadata.videoCodec,
              }),
          audioBitrateKbps: 192,
        },
      });

      const blob = new Blob([segResult.buffer], { type: segResult.mimeType });
      const filename = buildSplitSegmentName(
        params.file.name,
        seg.index,
        segments.length,
        params.outputFormat,
      );

      const notes = [...segResult.notes];
      if (!segResult.streamCopied) {
        notes.push(
          `Frame-accurate cut (${seg.startSec.toFixed(1)}s–${seg.endSec.toFixed(1)}s) created via high-quality re-encoding (not lossless stream copy).`,
        );
      }

      outputs.push({
        blob,
        filename,
        mimeType: segResult.mimeType,
        originalSize: params.file.size,
        outputSize: blob.size,
        width: metadata.width,
        height: metadata.height,
        durationSec: seg.durationSec,
        engineUsed: segResult.engineUsed,
        streamCopied: segResult.streamCopied,
        audioPreserved: segResult.audioPreserved,
        audioStreamCopied: segResult.audioStreamCopied,
        hardwareAccelerated: segResult.hardwareAccelerated,
        notes,
      });
    }

    return outputs;
  });
}

export interface VideoEditParams {
  file: File;
  metadata?: VideoMetadata;
  trimStartSec: number;
  trimEndSec: number;
  rotate: RotationDegrees;
  aspectRatio: AspectRatioPreset;
  customCrop?: CropRect; // overrides aspect-ratio centered crop if provided
  maxLongEdge?: number | null;
  preserveAudio: boolean;
  outputFormat: VideoOutputFormat;
  allowHdrToSdrFallback?: boolean;
  onProgress?: (progress: number, stage: string, engineLabel: string) => void;
  signal?: AbortSignal;
}

export async function processVideoEdit(
  params: VideoEditParams,
): Promise<ProcessedVideoOutput> {
  return withVideoConcurrencyLock(async () => {
    const metadata = params.metadata ?? (await inspectVideoMetadata(params.file));
    const rotatedDims = getRotatedDimensions(metadata.width, metadata.height, params.rotate);
    const cropRect =
      params.customCrop ??
      calculateAspectCropRect(rotatedDims.width, rotatedDims.height, params.aspectRatio);

    const isFullFrameCrop =
      cropRect.x === 0 &&
      cropRect.y === 0 &&
      cropRect.width >= rotatedDims.width &&
      cropRect.height >= rotatedDims.height;

    const targetDims = calculateTargetDimensions(
      cropRect.width,
      cropRect.height,
      params.maxLongEdge ?? 1920,
    );

    const needsResize =
      targetDims.width !== cropRect.width || targetDims.height !== cropRect.height;

    const trimmedDuration = Math.max(0.1, params.trimEndSec - params.trimStartSec);
    const targetBitrateBps = calculateRecommendedBitrateBps({
      width: targetDims.width,
      height: targetDims.height,
      fps: metadata.fps,
      preset: 'maximum-quality',
      sourceBitrateBps: metadata.bitrateBps,
      sourceVideoCodec: metadata.videoCodec,
    });

    const result = await executeRoutedVideoTask({
      tool: 'editor',
      fileName: params.file.name,
      metadata,
      requiresVideoTranscode: true,
      allowHdrToSdrFallback: params.allowHdrToSdrFallback,
      onProgress: params.onProgress,
      signal: params.signal,
      task: {
        file: params.file,
        outputFormat: params.outputFormat,
        preferStreamCopy: false,
        trimStartSec: params.trimStartSec,
        trimEndSec: params.trimEndSec,
        rotate: params.rotate,
        crop: isFullFrameCrop ? undefined : cropRect,
        targetWidth: needsResize ? targetDims.width : undefined,
        targetHeight: needsResize ? targetDims.height : undefined,
        targetBitrateBps,
        encodingQuality: 'high',
        preserveAudio: params.preserveAudio,
        audioBitrateKbps: 192,
        bakeTransformations: params.rotate !== 0 || metadata.rotation !== 0 || metadata.flipped,
      },
    });

    const blob = new Blob([result.buffer], { type: result.mimeType });
    const aspectTag = params.aspectRatio === 'original' ? 'edited' : params.aspectRatio.replace(':', 'x');
    const filename = buildVideoExportName(params.file.name, aspectTag, params.outputFormat);

    return {
      blob,
      filename,
      mimeType: result.mimeType,
      originalSize: params.file.size,
      outputSize: blob.size,
      width: targetDims.width,
      height: targetDims.height,
      durationSec: trimmedDuration,
      engineUsed: result.engineUsed,
      streamCopied: false,
      audioPreserved: result.audioPreserved,
      audioStreamCopied: result.audioStreamCopied,
      hardwareAccelerated: result.hardwareAccelerated,
      notes: [
        `Exported ${targetDims.width}×${targetDims.height} (${params.aspectRatio}) cleanly with no unintended black bars.`,
        ...result.notes,
      ],
    };
  });
}
