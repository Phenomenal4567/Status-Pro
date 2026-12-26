import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import ffmpegPath from 'ffmpeg-static';
import sharp from 'sharp';
import { inspectVideoMetadata } from '@/lib/media/metadata';
import { runMediabunnyTask } from '@/lib/media/engines/mediabunnyEngine';
import { readExifOrientation } from '@/lib/media/engines/photoEngine';
import { MediaProcessingError } from '@/lib/media/errors';
import { calculateSplitSegments } from '@/lib/media/presets';
import { buildSplitSegmentName } from '@/lib/media/naming';

const FIXTURES_DIR = path.resolve(process.cwd(), 'tests', 'fixtures', 'generated');
let tempOutDir = '';

function readFixtureFile(filename: string, mimeType: string): File {
  const fullPath = path.join(FIXTURES_DIR, filename);
  const data = fs.readFileSync(fullPath);
  return new File([data], filename, { type: mimeType });
}

function assertFfmpegDecodesCleanly(filePath: string): void {
  expect(ffmpegPath).toBeTruthy();
  const res = spawnSync(
    ffmpegPath!,
    ['-v', 'error', '-i', filePath, '-f', 'null', '-'],
    { encoding: 'utf8' },
  );
  expect(res.status).toBe(0);
  expect(res.stderr.trim()).toBe('');
}

function measurePsnrAndSsim(origPath: string, testPath: string): { psnr: number; ssim: number } {
  const res = spawnSync(
    ffmpegPath!,
    [
      '-i', origPath,
      '-i', testPath,
      '-lavfi', '[0:v][1:v]ssim;[0:v][1:v]psnr',
      '-f', 'null',
      '-',
    ],
    { encoding: 'utf8' },
  );
  expect(res.status).toBe(0);
  const output = `${res.stdout}\n${res.stderr}`;
  const ssimMatch = output.match(/All:([0-9.]+)/);
  const psnrMatch = output.match(/average:(inf|[0-9.]+)/i);
  const ssim = ssimMatch?.[1] ? Number(ssimMatch[1]) : 0;
  const psnr =
    psnrMatch?.[1]?.toLowerCase() === 'inf'
      ? Number.POSITIVE_INFINITY
      : psnrMatch?.[1]
        ? Number(psnrMatch[1])
        : 0;
  return { psnr, ssim };
}

function countBlackFrameSegments(filePath: string): number {
  const res = spawnSync(
    ffmpegPath!,
    ['-i', filePath, '-vf', 'blackdetect=d=0.1:pix_th=0.10', '-an', '-f', 'null', '-'],
    { encoding: 'utf8' },
  );
  expect(res.status).toBe(0);
  const matches = res.stderr.match(/black_start:/g);
  return matches ? matches.length : 0;
}

describe('Real Media Integration Suite (Mediabunny + FFmpeg Verification)', () => {
  beforeAll(() => {
    if (!fs.existsSync(path.join(FIXTURES_DIR, 'video_720p_30fps_audio.mp4'))) {
      const gen = spawnSync(process.execPath, [path.resolve(process.cwd(), 'scripts', 'generate-test-media.mjs')], {
        encoding: 'utf8',
      });
      if (gen.status !== 0) {
        throw new Error(`Fixture generation failed: ${gen.stderr}`);
      }
    }
    tempOutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'statuspro-qa-'));
  });

  afterAll(() => {
    if (tempOutDir && fs.existsSync(tempOutDir)) {
      fs.rmSync(tempOutDir, { recursive: true, force: true });
    }
  });

  it('extracts accurate metadata for 720p 30fps video with audio', async () => {
    const file = readFixtureFile('video_720p_30fps_audio.mp4', 'video/mp4');
    const meta = await inspectVideoMetadata(file);
    expect(meta.width).toBe(1280);
    expect(meta.height).toBe(720);
    expect(meta.durationSec).toBeGreaterThan(3.8);
    expect(meta.durationSec).toBeLessThan(4.2);
    expect(Math.round(meta.fps)).toBe(30);
    expect(meta.videoCodec).toBe('avc');
    expect(meta.hasAudio).toBe(true);
    expect(meta.audioCodec).toBe('aac');
    expect(meta.isHdr).toBe(false);
  });

  it('extracts accurate metadata for 1080p, 4K silent, 60fps, portrait, and 95s long videos', async () => {
    const m1080 = await inspectVideoMetadata(
      readFixtureFile('video_1080p_30fps_audio.mp4', 'video/mp4'),
    );
    expect(m1080.width).toBe(1920);
    expect(m1080.height).toBe(1080);
    expect(m1080.hasAudio).toBe(true);

    const m4k = await inspectVideoMetadata(
      readFixtureFile('video_4k_30fps_silent.mp4', 'video/mp4'),
    );
    expect(m4k.width).toBe(3840);
    expect(m4k.height).toBe(2160);
    expect(m4k.hasAudio).toBe(false);

    const m60 = await inspectVideoMetadata(
      readFixtureFile('video_720p_60fps_audio.mp4', 'video/mp4'),
    );
    expect(Math.round(m60.fps)).toBe(60);
    expect(m60.hasAudio).toBe(true);

    const mPortrait = await inspectVideoMetadata(
      readFixtureFile('video_portrait_720x1280_audio.mp4', 'video/mp4'),
    );
    expect(mPortrait.width).toBe(720);
    expect(mPortrait.height).toBe(1280);
    expect(mPortrait.hasAudio).toBe(true);

    const mLong = await inspectVideoMetadata(
      readFixtureFile('video_long_95s_audio.mp4', 'video/mp4'),
    );
    expect(mLong.durationSec).toBeGreaterThan(94);
    const plan = calculateSplitSegments({
      totalDurationSec: mLong.durationSec,
      segmentDurationSec: 30,
    });
    expect(plan).toHaveLength(4);
  });

  it('detects HEVC and HDR10 metadata when optional fixtures exist', async () => {
    const hevcPath = path.join(FIXTURES_DIR, 'video_hevc_720p.mp4');
    if (fs.existsSync(hevcPath)) {
      const mHevc = await inspectVideoMetadata(readFixtureFile('video_hevc_720p.mp4', 'video/mp4'));
      expect(mHevc.videoCodec).toBe('hevc');
      expect(mHevc.width).toBe(1280);
    }

    const hdrPath = path.join(FIXTURES_DIR, 'video_hdr_10bit.mp4');
    if (fs.existsSync(hdrPath)) {
      const mHdr = await inspectVideoMetadata(readFixtureFile('video_hdr_10bit.mp4', 'video/mp4'));
      expect(mHdr.isHdr).toBe(true);
    }
  });

  it('rejects corrupted media cleanly with MediaProcessingError', async () => {
    const badFile = readFixtureFile('corrupted.mp4', 'video/mp4');
    await expect(inspectVideoMetadata(badFile)).rejects.toBeInstanceOf(MediaProcessingError);
  });

  it('remuxes 720p video via Mediabunny preserving resolution, audio, zero black frames, and lossless PSNR/SSIM', async () => {
    const srcFile = readFixtureFile('video_720p_30fps_audio.mp4', 'video/mp4');
    const started = performance.now();

    const result = await runMediabunnyTask({
      file: srcFile,
      outputFormat: 'mp4',
      preferStreamCopy: true,
      forceStreamCopyOnly: true,
      preserveAudio: true,
    });
    const elapsedMs = performance.now() - started;

    expect(result.streamCopied).toBe(true);
    expect(result.audioPreserved).toBe(true);
    expect(result.buffer.byteLength).toBeGreaterThan(10_000);
    expect(elapsedMs).toBeLessThan(15_000);

    const outPath = path.join(tempOutDir, 'remuxed_720p.mp4');
    fs.writeFileSync(outPath, Buffer.from(result.buffer));

    // Verify clean decode + zero black frames + exact metadata + lossless PSNR/SSIM
    assertFfmpegDecodesCleanly(outPath);
    expect(countBlackFrameSegments(outPath)).toBe(0);

    const outMeta = await inspectVideoMetadata(
      new File([result.buffer], 'remuxed_720p.mp4', { type: 'video/mp4' }),
    );
    expect(outMeta.width).toBe(1280);
    expect(outMeta.height).toBe(720);
    expect(outMeta.hasAudio).toBe(true);
    expect(Math.abs(outMeta.durationSec - 4.0)).toBeLessThan(0.2);

    const { psnr, ssim } = measurePsnrAndSsim(
      path.join(FIXTURES_DIR, 'video_720p_30fps_audio.mp4'),
      outPath,
    );
    expect(ssim).toBeGreaterThanOrEqual(0.999);
    expect(psnr === Number.POSITIVE_INFINITY || psnr > 50).toBe(true);
  });

  it('splits a 95s video into sequential keyframe-copied parts that all decode with audio', async () => {
    const longFile = readFixtureFile('video_long_95s_audio.mp4', 'video/mp4');
    const meta = await inspectVideoMetadata(longFile);
    const segments = calculateSplitSegments({
      totalDurationSec: meta.durationSec,
      segmentDurationSec: 30,
    });
    expect(segments).toHaveLength(4);

    for (const seg of segments) {
      const part = await runMediabunnyTask({
        file: longFile,
        outputFormat: 'mp4',
        preferStreamCopy: true,
        forceStreamCopyOnly: true,
        trimStartSec: seg.startSec,
        trimEndSec: seg.endSec,
        preserveAudio: true,
      });

      const partName = buildSplitSegmentName(longFile.name, seg.index, segments.length, 'mp4');
      const partPath = path.join(tempOutDir, partName);
      fs.writeFileSync(partPath, Buffer.from(part.buffer));

      assertFfmpegDecodesCleanly(partPath);
      const partMeta = await inspectVideoMetadata(
        new File([part.buffer], partName, { type: 'video/mp4' }),
      );
      expect(partMeta.hasAudio).toBe(true);
      expect(partMeta.width).toBe(320);
      expect(partMeta.height).toBe(180);
      // Keyframe-copy tolerance: within ±2.5s of requested segment duration
      expect(Math.abs(partMeta.durationSec - seg.durationSec)).toBeLessThan(2.5);
    }
  });

  it('honors AbortSignal cancellation cleanly', async () => {
    const srcFile = readFixtureFile('video_720p_30fps_audio.mp4', 'video/mp4');
    const controller = new AbortController();
    controller.abort();

    await expect(
      runMediabunnyTask({
        file: srcFile,
        outputFormat: 'mp4',
        preferStreamCopy: true,
        preserveAudio: true,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ code: 'CANCELLED' });
  });

  it('inspects EXIF orientation, PNG alpha transparency, WebP, and verifies high-quality photo output', async () => {
    const exif6File = readFixtureFile('photo_jpeg_exif6.jpg', 'image/jpeg');
    const normalJpeg = readFixtureFile('photo_jpeg_landscape.jpg', 'image/jpeg');

    expect(await readExifOrientation(exif6File)).toBe(6);
    expect(await readExifOrientation(normalJpeg)).toBe(1);

    // Verify transparent PNG has genuine alpha channel & non-opaque pixels
    const transparentPngBuf = fs.readFileSync(path.join(FIXTURES_DIR, 'photo_png_transparent.png'));
    const pngInfo = await sharp(transparentPngBuf).metadata();
    expect(pngInfo.hasAlpha).toBe(true);
    expect(pngInfo.width).toBe(800);
    expect(pngInfo.height).toBe(800);

    // Verify WebP fixture decodes cleanly
    const webpBuf = fs.readFileSync(path.join(FIXTURES_DIR, 'photo_webp.webp'));
    const webpInfo = await sharp(webpBuf).metadata();
    expect(webpInfo.format).toBe('webp');
    expect(webpInfo.width).toBe(1600);
    expect(webpInfo.height).toBe(1200);

    // Verify high-quality JPEG re-encode maintains high PSNR/SSIM
    const reencodedJpegPath = path.join(tempOutDir, 'photo_q92.jpg');
    await sharp(path.join(FIXTURES_DIR, 'photo_jpeg_landscape.jpg'))
      .jpeg({ quality: 92 })
      .toFile(reencodedJpegPath);

    const { psnr, ssim } = measurePsnrAndSsim(
      path.join(FIXTURES_DIR, 'photo_jpeg_landscape.jpg'),
      reencodedJpegPath,
    );
    expect(ssim).toBeGreaterThan(0.96);
    expect(psnr).toBeGreaterThan(36);
  });
});
