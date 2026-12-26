import {
  isAudioCodecContainerCompatible,
  isVideoCodecContainerCompatible,
  normalizeCodecFamily,
} from '@/lib/media/capabilities/detect';

export type VideoPresetId =
  | 'maximum-quality'
  | 'whatsapp-optimized'
  | 'smallest-file'
  | 'original-quality';

export type VideoOutputFormat = 'mp4' | 'mov' | 'webm';
export type EncodingQualityLevel = 'high' | 'balanced' | 'compact';
export type AspectRatioPreset = 'original' | '9:16' | '1:1' | '16:9';
export type RotationDegrees = 0 | 90 | 180 | 270;

export interface VideoPresetDefinition {
  id: VideoPresetId;
  label: string;
  tagline: string;
  description: string;
  tradeoffNote: string;
  preferStreamCopy: boolean;
  maxLongEdge: number | null; // null = keep original
  defaultBitrateMbps: number; // reference for 1080p@30fps
  audioBitrateKbps: number;
  preserveFrameRate: boolean;
  encodingQuality: EncodingQualityLevel;
}

export const VIDEO_PRESETS: Record<VideoPresetId, VideoPresetDefinition> = {
  'maximum-quality': {
    id: 'maximum-quality',
    label: 'Maximum Quality',
    tagline: 'Highest detail, native resolution & frame rate',
    description:
      'Preserves your original resolution and frame rate with high-bitrate H.264/AAC encoding to minimize generational loss.',
    tradeoffNote:
      'Produces larger files. WhatsApp may still apply its own server-side compression if the file exceeds its current upload threshold.',
    preferStreamCopy: false,
    maxLongEdge: null,
    defaultBitrateMbps: 14,
    audioBitrateKbps: 192,
    preserveFrameRate: true,
    encodingQuality: 'high',
  },
  'whatsapp-optimized': {
    id: 'whatsapp-optimized',
    label: 'WhatsApp Optimized',
    tagline: 'Sharp 1080p compatible MP4 balanced for Status',
    description:
      'Targets a WhatsApp-friendly H.264 MP4 stream at up to 1080p while keeping your original frame rate and crisp audio.',
    tradeoffNote:
      '4K inputs are cleanly downscaled to 1080p long-edge (up to 1920px) to reduce heavy WhatsApp re-compression while preserving clarity.',
    preferStreamCopy: false,
    maxLongEdge: 1920,
    defaultBitrateMbps: 7.5,
    audioBitrateKbps: 160,
    preserveFrameRate: true,
    encodingQuality: 'balanced',
  },
  'smallest-file': {
    id: 'smallest-file',
    label: 'Smallest File',
    tagline: 'Compact 720p output for fast uploads & low data',
    description:
      'Prioritizes small file sizes at up to 720p with lower video bitrate for quick sharing over slow connections.',
    tradeoffNote:
      'Trade-off: fine textures, fast motion, and very high-resolution details will be softer than Maximum Quality or WhatsApp Optimized.',
    preferStreamCopy: false,
    maxLongEdge: 1280,
    defaultBitrateMbps: 3.2,
    audioBitrateKbps: 128,
    preserveFrameRate: true,
    encodingQuality: 'compact',
  },
  'original-quality': {
    id: 'original-quality',
    label: 'Original Quality',
    tagline: 'Remux / stream-copy without re-encoding when compatible',
    description:
      'Copies the original video and audio streams directly into an MP4 container when codecs are already compatible—zero re-encoding loss.',
    tradeoffNote:
      'If the source uses an incompatible codec or container stream, StatusPro will notify you clearly before re-encoding.',
    preferStreamCopy: true,
    maxLongEdge: null,
    defaultBitrateMbps: 14,
    audioBitrateKbps: 192,
    preserveFrameRate: true,
    encodingQuality: 'high',
  },
};

export interface Dimensions {
  width: number;
  height: number;
}

/**
 * Ensures even dimensions (required by H.264 / YUV420 encoders).
 */
export function ensureEvenDimension(value: number): number {
  const rounded = Math.max(2, Math.round(value));
  return rounded % 2 === 0 ? rounded : rounded - 1;
}

/**
 * Computes output dimensions respecting maxLongEdge without EVER upscaling.
 */
export function calculateTargetDimensions(
  sourceWidth: number,
  sourceHeight: number,
  maxLongEdge: number | null,
): Dimensions {
  if (sourceWidth <= 0 || sourceHeight <= 0) {
    throw new Error('Invalid source dimensions');
  }
  const longEdge = Math.max(sourceWidth, sourceHeight);
  if (!maxLongEdge || longEdge <= maxLongEdge) {
    return {
      width: ensureEvenDimension(sourceWidth),
      height: ensureEvenDimension(sourceHeight),
    };
  }
  const scale = maxLongEdge / longEdge;
  return {
    width: ensureEvenDimension(sourceWidth * scale),
    height: ensureEvenDimension(sourceHeight * scale),
  };
}

/**
 * Computes a sensible video bitrate in bits/sec scaled by pixel count and frame rate.
 */
export function calculateRecommendedBitrateBps(params: {
  width: number;
  height: number;
  fps: number;
  preset: VideoPresetId;
  customBitrateMbps?: number | null;
  sourceBitrateBps?: number | null;
  sourceVideoCodec?: string | null;
}): number {
  if (params.customBitrateMbps && params.customBitrateMbps > 0) {
    return Math.round(params.customBitrateMbps * 1_000_000);
  }
  const def = VIDEO_PRESETS[params.preset];
  const refPixels = 1920 * 1080;
  const pixels = Math.max(1, params.width * params.height);
  const pixelFactor = Math.pow(pixels / refPixels, 0.78);
  const clampedFps = Math.max(15, Math.min(120, params.fps || 30));
  const fpsFactor = clampedFps > 35 ? 1 + ((clampedFps - 30) / 30) * 0.42 : 1;

  const rawMbps = def.defaultBitrateMbps * pixelFactor * fpsFactor;
  const clampedMbps = Math.max(1.0, Math.min(35, rawMbps));
  let targetBps = Math.round(clampedMbps * 1_000_000);

  // Prevent bloating an already-lower-bitrate H.264 stream when transcoding to H.264
  if (params.sourceBitrateBps && params.sourceBitrateBps > 500_000) {
    const srcFamily = normalizeCodecFamily(params.sourceVideoCodec);
    if (srcFamily === 'avc') {
      const capBps = Math.round(params.sourceBitrateBps * 1.05);
      targetBps = Math.min(targetBps, Math.max(1_000_000, capBps));
    }
  }

  return targetBps;
}

export interface VideoOptimizationPlanInput {
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  fileSizeBytes: number;
  bitrateBps: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  hasAudio: boolean;
  isHdr: boolean;
  preset: VideoPresetId;
  maxLongEdge?: number | null;
  customBitrateMbps?: number | null;
  targetFps?: number | null;
  preserveAudio: boolean;
  outputFormat: VideoOutputFormat;
}

export interface VideoOptimizationPlan {
  targetWidth: number;
  targetHeight: number;
  targetBitrateBps: number;
  needsResize: boolean;
  needsFpsChange: boolean;
  preferStreamCopy: boolean;
  smartPassThrough: boolean;
  audioCanStreamCopy: boolean;
  estimatedOutputBytes: number | null;
  routeSummary: string;
}

/**
 * Inspects source media properties + chosen preset to determine the fastest
 * quality-preserving processing route (direct remux / smart pass-through vs transcode).
 */
export function planVideoOptimization(
  input: VideoOptimizationPlanInput,
): VideoOptimizationPlan {
  const presetDef = VIDEO_PRESETS[input.preset];
  const effectiveMaxLongEdge =
    input.maxLongEdge !== undefined ? input.maxLongEdge : presetDef.maxLongEdge;
  const targetDims = calculateTargetDimensions(input.width, input.height, effectiveMaxLongEdge);

  const needsResize =
    targetDims.width !== ensureEvenDimension(input.width) ||
    targetDims.height !== ensureEvenDimension(input.height);
  const needsFpsChange = Boolean(
    input.targetFps &&
      input.targetFps > 0 &&
      Math.abs(input.targetFps - input.fps) > 1.5,
  );
  const hasCustomBitrate = Boolean(input.customBitrateMbps && input.customBitrateMbps > 0);

  const targetBitrateBps = calculateRecommendedBitrateBps({
    width: targetDims.width,
    height: targetDims.height,
    fps: input.targetFps ?? input.fps,
    preset: input.preset,
    customBitrateMbps: input.customBitrateMbps,
    sourceBitrateBps: input.bitrateBps,
    sourceVideoCodec: input.videoCodec,
  });

  const audioCanStreamCopy =
    !input.hasAudio ||
    !input.preserveAudio ||
    isAudioCodecContainerCompatible(input.audioCodec, input.outputFormat);

  const srcVideoFamily = normalizeCodecFamily(input.videoCodec);
  const videoContainerCompatible = isVideoCodecContainerCompatible(
    input.videoCodec,
    input.outputFormat,
  );

  // Explicit Original Quality preset always prefers direct remuxing
  const explicitOriginalCopy = presetDef.preferStreamCopy && !needsResize && !needsFpsChange;

  // Smart Pass-Through: avoid wasteful, quality-degrading re-encoding when the source
  // is ALREADY in the target WhatsApp-compatible codec (H.264 for MP4/MOV; VP9/AV1 for WebM),
  // already within resolution & bitrate bounds, and has no custom bitrate/FPS overrides.
  const codecMatchesTargetGoal =
    input.outputFormat === 'webm'
      ? srcVideoFamily === 'vp9' || srcVideoFamily === 'av1'
      : srcVideoFamily === 'avc';

  const bitrateHeadroomMultiplier =
    input.preset === 'maximum-quality'
      ? 1.25
      : input.preset === 'whatsapp-optimized'
        ? 1.15
        : 1.08;

  const bitrateAlreadyCompliant =
    input.bitrateBps !== null &&
    input.bitrateBps > 0 &&
    input.bitrateBps <= targetBitrateBps * bitrateHeadroomMultiplier;

  const smartPassThrough = Boolean(
    !explicitOriginalCopy &&
      !needsResize &&
      !needsFpsChange &&
      !hasCustomBitrate &&
      codecMatchesTargetGoal &&
      videoContainerCompatible &&
      audioCanStreamCopy &&
      bitrateAlreadyCompliant,
  );

  const preferStreamCopy = explicitOriginalCopy || smartPassThrough;

  let estimatedOutputBytes: number | null = null;
  if (preferStreamCopy) {
    estimatedOutputBytes = input.preserveAudio
      ? input.fileSizeBytes
      : Math.round(input.fileSizeBytes * 0.94);
  } else if (input.durationSec > 0) {
    const audioBps = input.hasAudio && input.preserveAudio ? presetDef.audioBitrateKbps * 1000 : 0;
    // Account for ~2% container overhead
    estimatedOutputBytes = Math.round(((targetBitrateBps + audioBps) * input.durationSec * 1.02) / 8);
  }

  let routeSummary: string;
  if (explicitOriginalCopy) {
    routeSummary = 'Direct stream remux — preserves original streams with zero re-encoding';
  } else if (smartPassThrough) {
    routeSummary =
      'Smart remux pass-through — video is already compatible and within target bitrate (zero quality loss)';
  } else if (needsResize) {
    routeSummary = `Re-encode ${input.width}×${input.height} → ${targetDims.width}×${targetDims.height}${
      audioCanStreamCopy && input.hasAudio && input.preserveAudio ? ' (audio stream-copied)' : ''
    }`;
  } else {
    routeSummary = `Re-encode to ${input.outputFormat.toUpperCase()} (${(targetBitrateBps / 1_000_000).toFixed(1)} Mbps target)${
      audioCanStreamCopy && input.hasAudio && input.preserveAudio ? ' • audio stream-copied' : ''
    }`;
  }

  return {
    targetWidth: targetDims.width,
    targetHeight: targetDims.height,
    targetBitrateBps,
    needsResize,
    needsFpsChange,
    preferStreamCopy,
    smartPassThrough,
    audioCanStreamCopy,
    estimatedOutputBytes,
    routeSummary,
  };
}

/**
 * Computes centered crop rectangle (in source pixel coordinates) to fit a target aspect ratio.
 */
export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function calculateAspectCropRect(
  sourceWidth: number,
  sourceHeight: number,
  aspect: AspectRatioPreset,
): CropRect {
  if (sourceWidth <= 0 || sourceHeight <= 0) {
    throw new Error('Invalid source dimensions');
  }
  if (aspect === 'original') {
    return {
      x: 0,
      y: 0,
      width: ensureEvenDimension(sourceWidth),
      height: ensureEvenDimension(sourceHeight),
    };
  }

  const targetRatio = aspect === '9:16' ? 9 / 16 : aspect === '1:1' ? 1 : 16 / 9;
  const sourceRatio = sourceWidth / sourceHeight;

  let cropW = sourceWidth;
  let cropH = sourceHeight;

  if (sourceRatio > targetRatio) {
    cropW = sourceHeight * targetRatio;
  } else {
    cropH = sourceWidth / targetRatio;
  }

  const evenW = Math.min(ensureEvenDimension(sourceWidth), ensureEvenDimension(cropW));
  const evenH = Math.min(ensureEvenDimension(sourceHeight), ensureEvenDimension(cropH));
  const x = Math.max(0, Math.floor((sourceWidth - evenW) / 2));
  const y = Math.max(0, Math.floor((sourceHeight - evenH) / 2));

  return { x, y, width: evenW, height: evenH };
}

export interface SplitSegmentSpec {
  index: number; // 1-based
  startSec: number;
  endSec: number;
  durationSec: number;
}

/**
 * Calculates sequential split segments between [rangeStart, rangeEnd] with a configurable segment length.
 */
export function calculateSplitSegments(params: {
  totalDurationSec: number;
  segmentDurationSec: number;
  rangeStartSec?: number;
  rangeEndSec?: number;
  minLastSegmentSec?: number;
}): SplitSegmentSpec[] {
  const total = Math.max(0, params.totalDurationSec);
  const segLen = Math.max(1, params.segmentDurationSec);
  const start = Math.max(0, Math.min(total, params.rangeStartSec ?? 0));
  const end = Math.max(start, Math.min(total, params.rangeEndSec ?? total));
  const minTail = params.minLastSegmentSec ?? 0.4;

  if (end - start <= 0.05) {
    return [];
  }

  const segments: SplitSegmentSpec[] = [];
  let cursor = start;
  let index = 1;

  while (cursor < end - 0.01) {
    const nextEnd = Math.min(end, cursor + segLen);
    const remaining = end - nextEnd;

    if (remaining > 0 && remaining < minTail && segments.length >= 0) {
      segments.push({
        index,
        startSec: Number(cursor.toFixed(3)),
        endSec: Number(end.toFixed(3)),
        durationSec: Number((end - cursor).toFixed(3)),
      });
      break;
    }

    segments.push({
      index,
      startSec: Number(cursor.toFixed(3)),
      endSec: Number(nextEnd.toFixed(3)),
      durationSec: Number((nextEnd - cursor).toFixed(3)),
    });
    cursor = nextEnd;
    index += 1;
  }

  return segments;
}

export function getRotatedDimensions(
  width: number,
  height: number,
  rotation: RotationDegrees,
): Dimensions {
  if (rotation === 90 || rotation === 270) {
    return { width: height, height: width };
  }
  return { width, height };
}
