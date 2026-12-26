import { describe, it, expect } from 'vitest';
import { buildFfmpegArgs } from '@/lib/media/engines/ffmpegEngine';

describe('FFmpeg.wasm Fallback Argument Builder', () => {
  const dummyBlob = new Blob([new Uint8Array(16)], { type: 'video/mp4' });

  it('builds stream-copy args with faststart when preferStreamCopy is true and no edits', () => {
    const { args, streamCopied } = buildFfmpegArgs('in.mp4', 'out.mp4', {
      file: dummyBlob,
      outputFormat: 'mp4',
      preferStreamCopy: true,
      preserveAudio: true,
    });

    expect(streamCopied).toBe(true);
    expect(args).toContain('-c:v');
    expect(args).toContain('copy');
    expect(args).toContain('-c:a');
    expect(args).toContain('+faststart');
  });

  it('preserves audio sync and applies rotate + crop + scale filters cleanly on edits', () => {
    const { args, streamCopied } = buildFfmpegArgs('in.mp4', 'out.mp4', {
      file: dummyBlob,
      outputFormat: 'mp4',
      preferStreamCopy: false,
      trimStartSec: 2,
      trimEndSec: 12,
      rotate: 90,
      crop: { x: 100, y: 0, width: 606, height: 1080 },
      targetWidth: 606,
      targetHeight: 1080,
      targetBitrateBps: 7_500_000,
      preserveAudio: true,
      audioBitrateKbps: 160,
    });

    expect(streamCopied).toBe(false);
    expect(args).toContain('-vf');
    const vfIdx = args.indexOf('-vf');
    expect(args[vfIdx + 1]).toContain('transpose=1');
    expect(args[vfIdx + 1]).toContain('crop=606:1080:100:0');
    expect(args[vfIdx + 1]).toContain('scale=606:1080:flags=lanczos');
    expect(args).toContain('-c:a');
    expect(args).toContain('aac');
    expect(args).toContain('-pix_fmt');
    expect(args).toContain('yuv420p');
  });

  it('strips audio only when preserveAudio is false', () => {
    const { args } = buildFfmpegArgs('in.mp4', 'out.mp4', {
      file: dummyBlob,
      outputFormat: 'mp4',
      preferStreamCopy: false,
      preserveAudio: false,
    });

    expect(args).toContain('-an');
    expect(args).not.toContain('aac');
  });
});
