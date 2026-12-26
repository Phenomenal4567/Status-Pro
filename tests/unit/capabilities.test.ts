import { describe, it, expect } from 'vitest';
import {
  selectVideoProcessingEngine,
  type BrowserCapabilities,
} from '@/lib/media/capabilities/detect';

function makeCaps(overrides?: Partial<BrowserCapabilities>): BrowserCapabilities {
  return {
    hasWebCodecs: true,
    hasWebWorkers: true,
    hasOffscreenCanvas: true,
    hasWebAssembly: true,
    hasSharedArrayBuffer: false,
    crossOriginIsolated: false,
    hasIndexedDB: true,
    hasWebShare: true,
    supportsWebpEncode: true,
    codecs: {
      avcEncode: true,
      avcDecode: true,
      hevcEncode: false,
      hevcDecode: true,
      vp9Encode: false,
      vp9Decode: false,
      av1Encode: false,
      av1Decode: false,
      aacEncode: true,
      aacDecode: true,
      opusEncode: false,
      opusDecode: false,
    },
    deviceMemoryGb: 4,
    hardwareConcurrency: 6,
    recommendedVideoConcurrency: 1,
    recommendedPhotoConcurrency: 2,
    isLikelyMobile: true,
    detectedAt: Date.now(),
    ...overrides,
  };
}

describe('Hybrid Engine Selection & Codec Capability Routing', () => {
  it('selects Mediabunny direct remuxing for compatible Original Quality streams', () => {
    const decision = selectVideoProcessingEngine({
      capabilities: makeCaps(),
      sourceVideoCodec: 'avc',
      sourceAudioCodec: 'aac',
      targetOutputFormat: 'mp4',
      preferStreamCopy: true,
      requiresVideoTranscode: false,
      hasAudio: true,
    });

    expect(decision.engine).toBe('mediabunny-webcodecs');
    expect(decision.canStreamCopy).toBe(true);
  });

  it('selects Mediabunny + WebCodecs when source decode and target encode codecs are supported', () => {
    const decision = selectVideoProcessingEngine({
      capabilities: makeCaps(),
      sourceVideoCodec: 'hevc',
      sourceAudioCodec: 'aac',
      targetOutputFormat: 'mp4',
      preferStreamCopy: false,
      requiresVideoTranscode: true,
      hasAudio: true,
    });

    expect(decision.engine).toBe('mediabunny-webcodecs');
    expect(decision.canStreamCopy).toBe(false);
  });

  it('does NOT assume AVC support guarantees VP9 decode; falls back to FFmpeg.wasm', () => {
    const decision = selectVideoProcessingEngine({
      capabilities: makeCaps(),
      sourceVideoCodec: 'vp9',
      sourceAudioCodec: 'opus',
      targetOutputFormat: 'mp4',
      preferStreamCopy: false,
      requiresVideoTranscode: true,
      hasAudio: true,
    });

    expect(decision.engine).toBe('ffmpeg-wasm');
    expect(decision.warnings.some((w) => /decode/i.test(w))).toBe(true);
  });

  it('falls back to FFmpeg.wasm when WebCodecs is unavailable', () => {
    const decision = selectVideoProcessingEngine({
      capabilities: makeCaps({ hasWebCodecs: false }),
      sourceVideoCodec: 'avc',
      sourceAudioCodec: 'aac',
      targetOutputFormat: 'mp4',
      preferStreamCopy: false,
      requiresVideoTranscode: true,
      hasAudio: true,
    });

    expect(decision.engine).toBe('ffmpeg-wasm');
  });

  it('returns unsupported with an understandable error when neither WebCodecs nor WASM exists', () => {
    const decision = selectVideoProcessingEngine({
      capabilities: makeCaps({ hasWebCodecs: false, hasWebAssembly: false }),
      sourceVideoCodec: 'avc',
      sourceAudioCodec: 'aac',
      targetOutputFormat: 'mp4',
      preferStreamCopy: false,
      requiresVideoTranscode: true,
      hasAudio: true,
    });

    expect(decision.engine).toBe('unsupported');
    expect(decision.reason).toMatch(/WebCodecs|WebAssembly/i);
  });

  it('emits an explicit HDR warning when HDR input is detected', () => {
    const decision = selectVideoProcessingEngine({
      capabilities: makeCaps(),
      sourceVideoCodec: 'hevc',
      sourceAudioCodec: 'aac',
      targetOutputFormat: 'mp4',
      preferStreamCopy: false,
      requiresVideoTranscode: true,
      hasAudio: true,
      isHdr: true,
    });

    expect(decision.warnings.some((w) => /HDR/i.test(w))).toBe(true);
  });

  it('prefers hardware acceleration when confirmed for target resolution and enables audio stream-copy', () => {
    const decision = selectVideoProcessingEngine({
      capabilities: makeCaps({
        codecs: {
          ...makeCaps().codecs,
          hardwareAvcEncode: true,
          hardwareAvc1080pEncode: true,
          hardwareAvc4kEncode: false,
        },
      }),
      sourceVideoCodec: 'hevc',
      sourceAudioCodec: 'aac',
      targetOutputFormat: 'mp4',
      preferStreamCopy: false,
      requiresVideoTranscode: true,
      hasAudio: true,
      targetWidth: 1920,
      targetHeight: 1080,
    });

    expect(decision.engine).toBe('mediabunny-webcodecs');
    expect(decision.hardwareAcceleration).toBe('prefer-hardware');
    expect(decision.audioCanStreamCopy).toBe(true);
  });
});
