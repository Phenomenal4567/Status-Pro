export interface CodecSupportMap {
  avcEncode: boolean;
  avcDecode: boolean;
  hevcEncode: boolean;
  hevcDecode: boolean;
  vp9Encode: boolean;
  vp9Decode: boolean;
  av1Encode: boolean;
  av1Decode: boolean;
  aacEncode: boolean;
  aacDecode: boolean;
  opusEncode: boolean;
  opusDecode: boolean;
  // Hardware-specific probes (optional for backwards-compatible mocks)
  hardwareAvcEncode?: boolean;
  hardwareAvc1080pEncode?: boolean;
  hardwareAvc4kEncode?: boolean;
  hardwareHevcDecode?: boolean;
}

export interface BrowserCapabilities {
  hasWebCodecs: boolean;
  hasWebWorkers: boolean;
  hasOffscreenCanvas: boolean;
  hasWebAssembly: boolean;
  hasSharedArrayBuffer: boolean;
  crossOriginIsolated: boolean;
  hasIndexedDB: boolean;
  hasWebShare: boolean;
  supportsWebpEncode: boolean;
  codecs: CodecSupportMap;
  deviceMemoryGb: number | null;
  hardwareConcurrency: number;
  recommendedVideoConcurrency: number;
  recommendedPhotoConcurrency: number;
  isLikelyMobile: boolean;
  detectedAt: number;
}

async function probeVideoEncoder(
  codec: string,
  width = 1280,
  height = 720,
  bitrate = 4_000_000,
  hardwareAcceleration: HardwareAcceleration = 'no-preference',
): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoEncoder.isConfigSupported !== 'function') {
    return false;
  }
  try {
    const res = await VideoEncoder.isConfigSupported({
      codec,
      width,
      height,
      bitrate,
      framerate: 30,
      hardwareAcceleration,
    });
    return Boolean(res?.supported);
  } catch {
    return false;
  }
}

async function probeVideoDecoder(
  codec: string,
  hardwareAcceleration: HardwareAcceleration = 'no-preference',
): Promise<boolean> {
  if (typeof VideoDecoder === 'undefined' || typeof VideoDecoder.isConfigSupported !== 'function') {
    return false;
  }
  try {
    const res = await VideoDecoder.isConfigSupported({
      codec,
      hardwareAcceleration,
    });
    return Boolean(res?.supported);
  } catch {
    return false;
  }
}

async function probeAudioEncoder(codec: string): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioEncoder.isConfigSupported !== 'function') {
    return false;
  }
  try {
    const res = await AudioEncoder.isConfigSupported({
      codec,
      sampleRate: 48_000,
      numberOfChannels: 2,
      bitrate: 128_000,
    });
    return Boolean(res?.supported);
  } catch {
    return false;
  }
}

async function probeAudioDecoder(codec: string): Promise<boolean> {
  if (typeof AudioDecoder === 'undefined' || typeof AudioDecoder.isConfigSupported !== 'function') {
    return false;
  }
  try {
    const res = await AudioDecoder.isConfigSupported({
      codec,
      sampleRate: 48_000,
      numberOfChannels: 2,
    });
    return Boolean(res?.supported);
  } catch {
    return false;
  }
}

async function probeAnyVideoEncoder(
  codecs: string[],
  width = 1280,
  height = 720,
  bitrate = 4_000_000,
  hardwareAcceleration: HardwareAcceleration = 'no-preference',
): Promise<boolean> {
  for (const c of codecs) {
    if (await probeVideoEncoder(c, width, height, bitrate, hardwareAcceleration)) return true;
  }
  return false;
}

async function probeAnyVideoDecoder(
  codecs: string[],
  hardwareAcceleration: HardwareAcceleration = 'no-preference',
): Promise<boolean> {
  for (const c of codecs) {
    if (await probeVideoDecoder(c, hardwareAcceleration)) return true;
  }
  return false;
}

function probeWebpEncodeSync(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 2;
    canvas.height = 2;
    const dataUrl = canvas.toDataURL('image/webp');
    return dataUrl.startsWith('data:image/webp');
  } catch {
    return false;
  }
}

let cachedCapabilities: BrowserCapabilities | null = null;

export function clearCapabilitiesCache(): void {
  cachedCapabilities = null;
}

/**
 * Probes actual browser and WebCodecs capabilities (including explicit hardware acceleration
 * support across 720p, 1080p, and 4K) without hardcoded device assumptions.
 */
export async function detectBrowserCapabilities(forceRefresh = false): Promise<BrowserCapabilities> {
  if (cachedCapabilities && !forceRefresh) {
    return cachedCapabilities;
  }

  const hasWebCodecs =
    typeof VideoEncoder !== 'undefined' &&
    typeof VideoDecoder !== 'undefined' &&
    typeof AudioEncoder !== 'undefined' &&
    typeof AudioDecoder !== 'undefined';

  const hasWebWorkers = typeof Worker !== 'undefined';
  const hasOffscreenCanvas = typeof OffscreenCanvas !== 'undefined';
  const hasWebAssembly = typeof WebAssembly !== 'undefined';
  const hasSharedArrayBuffer = typeof SharedArrayBuffer !== 'undefined';
  const crossOriginIsolated =
    typeof globalThis.crossOriginIsolated === 'boolean' ? globalThis.crossOriginIsolated : false;
  const hasIndexedDB = typeof indexedDB !== 'undefined';
  const hasWebShare =
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function';

  const avcCodecs = ['avc1.640028', 'avc1.4d002a', 'avc1.42001f'];
  const avc4kCodecs = ['avc1.640033', 'avc1.640032', 'avc1.4d0033'];
  const hevcCodecs = ['hvc1.1.6.L93.B0', 'hev1.1.6.L93.B0'];

  const [
    avcEncode,
    avcDecode,
    hardwareAvcEncode,
    hardwareAvc1080pEncode,
    hardwareAvc4kEncode,
    hevcEncode,
    hevcDecode,
    hardwareHevcDecode,
    vp9Encode,
    vp9Decode,
    av1Encode,
    av1Decode,
    aacEncode,
    aacDecode,
    opusEncode,
    opusDecode,
  ] = await Promise.all([
    probeAnyVideoEncoder(avcCodecs, 1280, 720, 4_000_000, 'no-preference'),
    probeAnyVideoDecoder(avcCodecs, 'no-preference'),
    probeAnyVideoEncoder(avcCodecs, 1280, 720, 4_000_000, 'prefer-hardware'),
    probeAnyVideoEncoder(avcCodecs, 1920, 1080, 7_500_000, 'prefer-hardware'),
    probeAnyVideoEncoder(avc4kCodecs, 3840, 2160, 16_000_000, 'prefer-hardware'),
    probeAnyVideoEncoder(hevcCodecs, 1280, 720, 4_000_000, 'no-preference'),
    probeAnyVideoDecoder(hevcCodecs, 'no-preference'),
    probeAnyVideoDecoder(hevcCodecs, 'prefer-hardware'),
    probeAnyVideoEncoder(['vp09.00.10.08'], 1280, 720, 4_000_000, 'no-preference'),
    probeAnyVideoDecoder(['vp09.00.10.08'], 'no-preference'),
    probeAnyVideoEncoder(['av01.0.04M.08'], 1280, 720, 4_000_000, 'no-preference'),
    probeAnyVideoDecoder(['av01.0.04M.08'], 'no-preference'),
    probeAudioEncoder('mp4a.40.2'),
    probeAudioDecoder('mp4a.40.2'),
    probeAudioEncoder('opus'),
    probeAudioDecoder('opus'),
  ]);

  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { deviceMemory?: number })
      : undefined;
  const deviceMemoryGb = typeof nav?.deviceMemory === 'number' ? nav.deviceMemory : null;
  const hardwareConcurrency = Math.max(1, nav?.hardwareConcurrency ?? 2);
  const ua = nav?.userAgent ?? '';
  const isLikelyMobile = /iPhone|iPad|iPod|Android|Mobile/i.test(ua);

  const recommendedVideoConcurrency = 1;
  const recommendedPhotoConcurrency =
    isLikelyMobile || (deviceMemoryGb !== null && deviceMemoryGb <= 4)
      ? 2
      : Math.min(4, Math.max(2, Math.floor(hardwareConcurrency / 2)));

  cachedCapabilities = {
    hasWebCodecs,
    hasWebWorkers,
    hasOffscreenCanvas,
    hasWebAssembly,
    hasSharedArrayBuffer,
    crossOriginIsolated,
    hasIndexedDB,
    hasWebShare,
    supportsWebpEncode: probeWebpEncodeSync(),
    codecs: {
      avcEncode,
      avcDecode,
      hevcEncode,
      hevcDecode,
      vp9Encode,
      vp9Decode,
      av1Encode,
      av1Decode,
      aacEncode,
      aacDecode,
      opusEncode,
      opusDecode,
      hardwareAvcEncode,
      hardwareAvc1080pEncode,
      hardwareAvc4kEncode,
      hardwareHevcDecode,
    },
    deviceMemoryGb,
    hardwareConcurrency,
    recommendedVideoConcurrency,
    recommendedPhotoConcurrency,
    isLikelyMobile,
    detectedAt: Date.now(),
  };

  return cachedCapabilities;
}

export type SelectedVideoEngine = 'mediabunny-webcodecs' | 'ffmpeg-wasm' | 'unsupported';

export interface EngineSelectionInput {
  capabilities: BrowserCapabilities;
  sourceVideoCodec?: string | null;
  sourceAudioCodec?: string | null;
  targetOutputFormat: 'mp4' | 'mov' | 'webm';
  preferStreamCopy?: boolean;
  requiresVideoTranscode: boolean;
  hasAudio: boolean;
  isHdr?: boolean;
  /** Exact track-level WebCodecs decodeability probed by Mediabunny when available */
  trackCanDecodeVideo?: boolean;
  trackCanDecodeAudio?: boolean;
  /** Target output dimensions for hardware-acceleration routing */
  targetWidth?: number;
  targetHeight?: number;
}

export interface EngineSelectionDecision {
  engine: SelectedVideoEngine;
  reason: string;
  canStreamCopy: boolean;
  audioCanStreamCopy: boolean;
  hardwareAcceleration: 'prefer-hardware' | 'no-preference';
  warnings: string[];
}

export function normalizeCodecFamily(
  codec?: string | null,
): 'avc' | 'hevc' | 'vp9' | 'av1' | 'aac' | 'opus' | 'other' {
  if (!codec) return 'other';
  const c = codec.toLowerCase();
  if (c.includes('avc') || c.includes('h264') || c.includes('h.264')) return 'avc';
  if (c.includes('hvc') || c.includes('hev') || c.includes('hevc') || c.includes('h265') || c.includes('h.265')) return 'hevc';
  if (c.includes('vp9') || c.includes('vp09')) return 'vp9';
  if (c.includes('av01') || c.includes('av1')) return 'av1';
  if (c.includes('aac') || c.includes('mp4a')) return 'aac';
  if (c.includes('opus')) return 'opus';
  return 'other';
}

export function isAudioCodecContainerCompatible(
  audioCodec: string | null | undefined,
  outputFormat: 'mp4' | 'mov' | 'webm',
): boolean {
  const family = normalizeCodecFamily(audioCodec);
  if (outputFormat === 'webm') return family === 'opus';
  return family === 'aac' || family === 'opus';
}

export function isVideoCodecContainerCompatible(
  videoCodec: string | null | undefined,
  outputFormat: 'mp4' | 'mov' | 'webm',
): boolean {
  const family = normalizeCodecFamily(videoCodec);
  if (outputFormat === 'webm') return family === 'vp9' || family === 'av1';
  return family === 'avc' || family === 'hevc' || family === 'av1';
}

/**
 * Pure, deterministic processing router that inspects actual detected capabilities
 * and track-level metadata to select Mediabunny remux, hardware-preferred WebCodecs,
 * lazy FFmpeg.wasm fallback, or an explicit unsupported error.
 */
export function selectVideoProcessingEngine(
  input: EngineSelectionInput,
): EngineSelectionDecision {
  const { capabilities, targetOutputFormat, preferStreamCopy, requiresVideoTranscode, hasAudio } = input;
  const srcVideo = normalizeCodecFamily(input.sourceVideoCodec);
  const warnings: string[] = [];

  if (input.isHdr) {
    warnings.push(
      'HDR / wide-gamut video detected. Browser WebCodecs transcoding does not preserve Dolby Vision / HDR10 metadata on all iOS versions; use Original Quality remuxing to preserve HDR untouched, or explicitly acknowledge SDR conversion.',
    );
  }

  const mp4OrMov = targetOutputFormat === 'mp4' || targetOutputFormat === 'mov';

  const videoCopyCompatible = isVideoCodecContainerCompatible(input.sourceVideoCodec, targetOutputFormat);
  const audioCopyCompatible = !hasAudio || isAudioCodecContainerCompatible(input.sourceAudioCodec, targetOutputFormat);
  const canStreamCopy = Boolean(
    preferStreamCopy && !requiresVideoTranscode && videoCopyCompatible && audioCopyCompatible,
  );

  if (canStreamCopy) {
    return {
      engine: 'mediabunny-webcodecs',
      reason: 'Compatible streams detected — using Mediabunny direct remuxing without re-encoding.',
      canStreamCopy: true,
      audioCanStreamCopy: audioCopyCompatible,
      hardwareAcceleration: 'no-preference',
      warnings,
    };
  }

  // Prefer exact track-level decode check when provided, otherwise fall back to codec family probe
  const genericCanDecodeSource =
    srcVideo === 'avc'
      ? capabilities.codecs.avcDecode
      : srcVideo === 'hevc'
        ? capabilities.codecs.hevcDecode
        : srcVideo === 'vp9'
          ? capabilities.codecs.vp9Decode
          : srcVideo === 'av1'
            ? capabilities.codecs.av1Decode
            : false;

  const canDecodeSource =
    typeof input.trackCanDecodeVideo === 'boolean'
      ? input.trackCanDecodeVideo || genericCanDecodeSource
      : genericCanDecodeSource;

  const canEncodeTargetVideo = mp4OrMov
    ? capabilities.codecs.avcEncode
    : capabilities.codecs.vp9Encode || capabilities.codecs.av1Encode;

  // Audio can be stream-copied directly when container-compatible (no AudioEncoder needed!)
  // or transcoded when AudioEncoder supports the target codec.
  const canHandleAudio =
    !hasAudio ||
    audioCopyCompatible ||
    (mp4OrMov ? capabilities.codecs.aacEncode : capabilities.codecs.opusEncode);

  // Determine whether hardware acceleration was confirmed for the target resolution
  const targetPixels = (input.targetWidth ?? 1920) * (input.targetHeight ?? 1080);
  const hwSupportedForTarget = mp4OrMov
    ? targetPixels > 1920 * 1080
      ? Boolean(capabilities.codecs.hardwareAvc4kEncode)
      : targetPixels > 1280 * 720
        ? Boolean(capabilities.codecs.hardwareAvc1080pEncode ?? capabilities.codecs.hardwareAvcEncode)
        : Boolean(capabilities.codecs.hardwareAvcEncode)
    : false;

  const hardwareAcceleration: 'prefer-hardware' | 'no-preference' = hwSupportedForTarget
    ? 'prefer-hardware'
    : 'no-preference';

  if (capabilities.hasWebCodecs && canDecodeSource && canEncodeTargetVideo && canHandleAudio) {
    return {
      engine: 'mediabunny-webcodecs',
      reason: hwSupportedForTarget
        ? 'Using hardware-accelerated browser WebCodecs via Mediabunny for fast, high-quality local processing.'
        : 'Using browser WebCodecs via Mediabunny for local processing.',
      canStreamCopy: false,
      audioCanStreamCopy: audioCopyCompatible,
      hardwareAcceleration,
      warnings,
    };
  }

  // Fallback to FFmpeg.wasm when WebAssembly is available
  if (capabilities.hasWebAssembly) {
    if (!capabilities.hasWebCodecs) {
      warnings.push('WebCodecs is unavailable in this browser; falling back to FFmpeg.wasm (slower software processing).');
    } else if (!canDecodeSource) {
      warnings.push(
        `Browser WebCodecs cannot decode source video codec (${input.sourceVideoCodec ?? 'unknown'}); falling back to FFmpeg.wasm.`,
      );
    } else if (!canEncodeTargetVideo) {
      warnings.push(
        `Browser WebCodecs cannot encode ${targetOutputFormat.toUpperCase()} video here; falling back to FFmpeg.wasm.`,
      );
    } else if (!canHandleAudio) {
      warnings.push(
        `Browser WebCodecs cannot encode target audio (${input.sourceAudioCodec ?? 'unknown'}); falling back to FFmpeg.wasm.`,
      );
    }

    return {
      engine: 'ffmpeg-wasm',
      reason: 'Selected lazy-loaded FFmpeg.wasm fallback engine for codec compatibility.',
      canStreamCopy: false,
      audioCanStreamCopy: audioCopyCompatible,
      hardwareAcceleration: 'no-preference',
      warnings,
    };
  }

  return {
    engine: 'unsupported',
    reason:
      'Neither WebCodecs nor WebAssembly is available in this browser to process this video locally.',
    canStreamCopy: false,
    audioCanStreamCopy: false,
    hardwareAcceleration: 'no-preference',
    warnings,
  };
}
