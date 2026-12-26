import { describe, it, expect } from 'vitest';
import {
  calculateAspectCropRect,
  calculateRecommendedBitrateBps,
  calculateSplitSegments,
  calculateTargetDimensions,
  ensureEvenDimension,
  getRotatedDimensions,
  planVideoOptimization,
  VIDEO_PRESETS,
} from '@/lib/media/presets';
import {
  buildPhotoExportName,
  buildSplitSegmentName,
  buildVideoExportName,
  formatBytes,
  formatDuration,
} from '@/lib/media/naming';

describe('Resolution, Aspect Ratio & Rotation Math', () => {
  it('ensures even dimensions for YUV420 encoders', () => {
    expect(ensureEvenDimension(1920)).toBe(1920);
    expect(ensureEvenDimension(1081)).toBe(1080);
    expect(ensureEvenDimension(1)).toBe(2);
  });

  it('never upscales videos or photos smaller than maxLongEdge', () => {
    expect(calculateTargetDimensions(1280, 720, 1920)).toEqual({ width: 1280, height: 720 });
    expect(calculateTargetDimensions(720, 1280, 1920)).toEqual({ width: 720, height: 1280 });
  });

  it('downscales 4K cleanly to 1080p preserving orientation and even dimensions', () => {
    expect(calculateTargetDimensions(3840, 2160, 1920)).toEqual({ width: 1920, height: 1080 });
    expect(calculateTargetDimensions(2160, 3840, 1920)).toEqual({ width: 1080, height: 1920 });
  });

  it('computes centered crop rectangles for 9:16, 1:1, 16:9, and original without black bars', () => {
    const verticalFromLandscape = calculateAspectCropRect(1920, 1080, '9:16');
    expect(verticalFromLandscape.height).toBe(1080);
    expect(verticalFromLandscape.width).toBe(608); // Math.round(607.5) = 608 (even)
    expect(verticalFromLandscape.x).toBeGreaterThan(0);
    expect(verticalFromLandscape.y).toBe(0);

    const square = calculateAspectCropRect(1920, 1080, '1:1');
    expect(square).toEqual({ x: 420, y: 0, width: 1080, height: 1080 });

    const landscapeFromPortrait = calculateAspectCropRect(1080, 1920, '16:9');
    expect(landscapeFromPortrait.width).toBe(1080);
    expect(landscapeFromPortrait.height).toBe(608);
    expect(landscapeFromPortrait.y).toBeGreaterThan(0);

    const orig = calculateAspectCropRect(1280, 720, 'original');
    expect(orig).toEqual({ x: 0, y: 0, width: 1280, height: 720 });
  });

  it('swaps width and height on 90° and 270° rotation', () => {
    expect(getRotatedDimensions(1920, 1080, 0)).toEqual({ width: 1920, height: 1080 });
    expect(getRotatedDimensions(1920, 1080, 90)).toEqual({ width: 1080, height: 1920 });
    expect(getRotatedDimensions(1920, 1080, 180)).toEqual({ width: 1920, height: 1080 });
    expect(getRotatedDimensions(1920, 1080, 270)).toEqual({ width: 1080, height: 1920 });
  });
});

describe('Presets & Bitrate Calculation', () => {
  it('defines all four required presets with honest metadata', () => {
    expect(VIDEO_PRESETS['maximum-quality'].maxLongEdge).toBeNull();
    expect(VIDEO_PRESETS['whatsapp-optimized'].maxLongEdge).toBe(1920);
    expect(VIDEO_PRESETS['smallest-file'].tradeoffNote).toMatch(/trade-off/i);
    expect(VIDEO_PRESETS['original-quality'].preferStreamCopy).toBe(true);
  });

  it('scales recommended bitrate upward for 60fps and higher resolutions', () => {
    const bps30 = calculateRecommendedBitrateBps({
      width: 1920,
      height: 1080,
      fps: 30,
      preset: 'whatsapp-optimized',
    });
    const bps60 = calculateRecommendedBitrateBps({
      width: 1920,
      height: 1080,
      fps: 60,
      preset: 'whatsapp-optimized',
    });
    const bps4k = calculateRecommendedBitrateBps({
      width: 3840,
      height: 2160,
      fps: 30,
      preset: 'maximum-quality',
    });

    expect(bps60).toBeGreaterThan(bps30);
    expect(bps4k).toBeGreaterThan(bps30);
  });

  it('respects explicit custom bitrate overrides', () => {
    const bps = calculateRecommendedBitrateBps({
      width: 1280,
      height: 720,
      fps: 30,
      preset: 'smallest-file',
      customBitrateMbps: 12,
    });
    expect(bps).toBe(12_000_000);
  });
});

describe('Split Segment Calculations & Export Naming', () => {
  it('calculates sequential 30s segments for a 95s video', () => {
    const segs = calculateSplitSegments({ totalDurationSec: 95, segmentDurationSec: 30 });
    expect(segs).toHaveLength(4);
    expect(segs[0]).toEqual({ index: 1, startSec: 0, endSec: 30, durationSec: 30 });
    expect(segs[1]).toEqual({ index: 2, startSec: 30, endSec: 60, durationSec: 30 });
    expect(segs[2]).toEqual({ index: 3, startSec: 60, endSec: 90, durationSec: 30 });
    expect(segs[3]).toEqual({ index: 4, startSec: 90, endSec: 95, durationSec: 5 });
  });

  it('respects custom start and end points', () => {
    const segs = calculateSplitSegments({
      totalDurationSec: 120,
      segmentDurationSec: 15,
      rangeStartSec: 10,
      rangeEndSec: 50,
    });
    expect(segs).toHaveLength(3);
    expect(segs[0]?.startSec).toBe(10);
    expect(segs[2]?.endSec).toBe(50);
  });

  it('merges sub-tolerance tiny tails instead of producing broken 0.1s clips', () => {
    const segs = calculateSplitSegments({
      totalDurationSec: 30.2,
      segmentDurationSec: 30,
    });
    expect(segs).toHaveLength(1);
    expect(segs[0]?.endSec).toBe(30.2);
  });

  it('builds sanitized sequential export filenames', () => {
    expect(buildSplitSegmentName('My Vacation Clip!.mov', 1, 4, 'mp4')).toBe(
      'My_Vacation_Clip_part01_of_04.mp4',
    );
    expect(buildVideoExportName('IMG_1234.MOV', 'whatsapp_optimized', 'mp4')).toBe(
      'IMG_1234_whatsapp_optimized.mp4',
    );
    expect(buildPhotoExportName('Portrait Shot.HEIC', 'jpg')).toBe(
      'Portrait_Shot_statuspro.jpg',
    );
    expect(formatBytes(1024 * 1024 * 2.5)).toBe('2.50 MB');
    expect(formatDuration(95)).toBe('1:35');
  });
});

describe('Intelligent Video Optimization Planner', () => {
  it('chooses smart pass-through remux when 1080p H.264/AAC is already within WhatsApp Optimized bounds', () => {
    const plan = planVideoOptimization({
      width: 1920,
      height: 1080,
      fps: 30,
      durationSec: 30,
      fileSizeBytes: 17_000_000,
      bitrateBps: 4_500_000,
      videoCodec: 'avc',
      audioCodec: 'aac',
      hasAudio: true,
      isHdr: false,
      preset: 'whatsapp-optimized',
      preserveAudio: true,
      outputFormat: 'mp4',
    });
    expect(plan.smartPassThrough).toBe(true);
    expect(plan.preferStreamCopy).toBe(true);
    expect(plan.audioCanStreamCopy).toBe(true);
  });

  it('transcodes 4K input down to 1080p while stream-copying compatible AAC audio', () => {
    const plan = planVideoOptimization({
      width: 3840,
      height: 2160,
      fps: 30,
      durationSec: 30,
      fileSizeBytes: 68_000_000,
      bitrateBps: 18_000_000,
      videoCodec: 'avc',
      audioCodec: 'aac',
      hasAudio: true,
      isHdr: false,
      preset: 'whatsapp-optimized',
      preserveAudio: true,
      outputFormat: 'mp4',
    });
    expect(plan.smartPassThrough).toBe(false);
    expect(plan.preferStreamCopy).toBe(false);
    expect(plan.needsResize).toBe(true);
    expect(plan.targetWidth).toBe(1920);
    expect(plan.targetHeight).toBe(1080);
    expect(plan.audioCanStreamCopy).toBe(true);
  });

  it('transcodes HEVC iPhone video to H.264 for WhatsApp Optimized rather than pass-through', () => {
    const plan = planVideoOptimization({
      width: 1080,
      height: 1920,
      fps: 30,
      durationSec: 20,
      fileSizeBytes: 25_000_000,
      bitrateBps: 6_000_000,
      videoCodec: 'hevc',
      audioCodec: 'aac',
      hasAudio: true,
      isHdr: false,
      preset: 'whatsapp-optimized',
      preserveAudio: true,
      outputFormat: 'mp4',
    });
    expect(plan.smartPassThrough).toBe(false);
    expect(plan.preferStreamCopy).toBe(false);
    expect(plan.audioCanStreamCopy).toBe(true);
  });
});
