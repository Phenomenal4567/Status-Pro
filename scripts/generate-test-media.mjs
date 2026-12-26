import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import ffmpegPath from 'ffmpeg-static';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'tests', 'fixtures', 'generated');
fs.mkdirSync(outDir, { recursive: true });

if (!ffmpegPath) {
  throw new Error('ffmpeg-static binary path not found.');
}

function runFfmpeg(args, optional = false) {
  const res = spawnSync(ffmpegPath, ['-y', '-hide_banner', '-loglevel', 'error', ...args], {
    encoding: 'utf8',
  });
  if (res.status !== 0) {
    if (optional) {
      console.warn(`[fixtures] Optional fixture skipped: ${res.stderr.trim()}`);
      return false;
    }
    throw new Error(`ffmpeg failed (${res.status}): ${res.stderr}`);
  }
  return true;
}

function fixturePath(name) {
  return path.join(outDir, name);
}

console.log('[fixtures] Generating synthetic video test suite...');

// 1. 720p 30fps with AAC audio
runFfmpeg([
  '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=4',
  '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=4',
  '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', '30',
  '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart',
  fixturePath('video_720p_30fps_audio.mp4'),
]);

// 2. 1080p 30fps with AAC audio
runFfmpeg([
  '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30:duration=3',
  '-f', 'lavfi', '-i', 'sine=frequency=523:sample_rate=48000:duration=3',
  '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', '30',
  '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart',
  fixturePath('video_1080p_30fps_audio.mp4'),
]);

// 3. 4K 30fps silent video
runFfmpeg([
  '-f', 'lavfi', '-i', 'testsrc2=size=3840x2160:rate=30:duration=2',
  '-an',
  '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', '30',
  '-movflags', '+faststart',
  fixturePath('video_4k_30fps_silent.mp4'),
]);

// 4. 720p 60fps with AAC audio
runFfmpeg([
  '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=60:duration=3',
  '-f', 'lavfi', '-i', 'sine=frequency=660:sample_rate=48000:duration=3',
  '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', '60',
  '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart',
  fixturePath('video_720p_60fps_audio.mp4'),
]);

// 5. Portrait 720x1280 video with audio
runFfmpeg([
  '-f', 'lavfi', '-i', 'testsrc2=size=720x1280:rate=30:duration=3',
  '-f', 'lavfi', '-i', 'sine=frequency=330:sample_rate=48000:duration=3',
  '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', '30',
  '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart',
  fixturePath('video_portrait_720x1280_audio.mp4'),
]);

// 6. Long 95s video (compact 320x180 for fast deterministic split testing)
runFfmpeg([
  '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=15:duration=95',
  '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100:duration=95',
  '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', '15',
  '-c:a', 'aac', '-b:a', '64k', '-movflags', '+faststart',
  fixturePath('video_long_95s_audio.mp4'),
]);

// 7. Optional HEVC 720p fixture
runFfmpeg(
  [
    '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=2',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=2',
    '-c:v', 'libx265', '-preset', 'ultrafast', '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart',
    fixturePath('video_hevc_720p.mp4'),
  ],
  true,
);

// 8. Optional HDR10 BT.2020/PQ fixture
runFfmpeg(
  [
    '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=2',
    '-c:v', 'libx265', '-preset', 'ultrafast', '-tag:v', 'hvc1',
    '-pix_fmt', 'yuv420p10le',
    '-color_primaries', 'bt2020', '-color_trc', 'smpte2084', '-colorspace', 'bt2020nc',
    '-movflags', '+faststart',
    fixturePath('video_hdr_10bit.mp4'),
  ],
  true,
);

// 9. Corrupted media fixture
fs.writeFileSync(fixturePath('corrupted.mp4'), Buffer.from('not-a-valid-mp4-stream-0000'));

console.log('[fixtures] Generating synthetic photo test suite...');

// Rich gradient photo buffer for realistic JPEG/PNG/WebP testing
const width = 1600;
const height = 1200;
const rgbData = Buffer.alloc(width * height * 3);
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const idx = (y * width + x) * 3;
    rgbData[idx] = Math.round((x / width) * 255);
    rgbData[idx + 1] = Math.round((y / height) * 255);
    rgbData[idx + 2] = Math.round(((x + y) / (width + height)) * 200);
  }
}

await sharp(rgbData, { raw: { width, height, channels: 3 } })
  .jpeg({ quality: 95 })
  .toFile(fixturePath('photo_jpeg_landscape.jpg'));

// JPEG with explicit EXIF orientation 6 (90° CW)
await sharp(rgbData, { raw: { width, height, channels: 3 } })
  .withMetadata({ orientation: 6 })
  .jpeg({ quality: 92 })
  .toFile(fixturePath('photo_jpeg_exif6.jpg'));

await sharp(rgbData, { raw: { width, height, channels: 3 } })
  .png()
  .toFile(fixturePath('photo_png_opaque.png'));

// Transparent PNG with genuine alpha gradient
const rgbaData = Buffer.alloc(800 * 800 * 4);
for (let y = 0; y < 800; y++) {
  for (let x = 0; x < 800; x++) {
    const idx = (y * 800 + x) * 4;
    const dx = x - 400;
    const dy = y - 400;
    const inside = dx * dx + dy * dy < 260 * 260;
    rgbaData[idx] = 52;
    rgbaData[idx + 1] = 211;
    rgbaData[idx + 2] = 153;
    rgbaData[idx + 3] = inside ? 255 : 0;
  }
}

await sharp(rgbaData, { raw: { width: 800, height: 800, channels: 4 } })
  .png()
  .toFile(fixturePath('photo_png_transparent.png'));

await sharp(rgbData, { raw: { width, height, channels: 3 } })
  .webp({ quality: 90 })
  .toFile(fixturePath('photo_webp.webp'));

console.log('[fixtures] Generated all fixtures in tests/fixtures/generated/');
