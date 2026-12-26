import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import ffmpegPath from 'ffmpeg-static';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'benchmarks', 'fixtures');
fs.mkdirSync(outDir, { recursive: true });

if (!ffmpegPath) {
  throw new Error('ffmpeg-static binary path not found.');
}

function runFfmpeg(label, args, outPath, optional = false) {
  if (fs.existsSync(outPath) && fs.statSync(outPath).size > 10_000) {
    console.log(`[bench-fixtures] Reusing existing ${label} (${(fs.statSync(outPath).size / 1048576).toFixed(2)} MB)`);
    return true;
  }
  const t0 = performance.now();
  const res = spawnSync(ffmpegPath, ['-y', '-hide_banner', '-loglevel', 'error', ...args, outPath], {
    encoding: 'utf8',
  });
  if (res.status !== 0) {
    if (optional) {
      console.warn(`[bench-fixtures] Optional fixture ${label} skipped: ${res.stderr.trim()}`);
      return false;
    }
    throw new Error(`ffmpeg failed for ${label}: ${res.stderr}`);
  }
  const sizeMb = (fs.statSync(outPath).size / 1048576).toFixed(2);
  console.log(`[bench-fixtures] Generated ${label} (${sizeMb} MB) in ${((performance.now() - t0) / 1000).toFixed(1)}s`);
  return true;
}

const p = (name) => path.join(outDir, name);

// 1. 30-second 1080p video (high bitrate camera-like H.264 + AAC)
runFfmpeg('30s 1080p (high bitrate)', [
  '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30:duration=30',
  '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=30',
  '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
  '-b:v', '12000k', '-maxrate', '15000k', '-bufsize', '24000k', '-g', '60',
  '-c:a', 'aac', '-b:a', '160k', '-ac', '2', '-movflags', '+faststart',
], p('bench_1080p_30s.mp4'));

// 1b. 30-second 1080p video (already WhatsApp-compliant ~4.5 Mbps H.264 + AAC)
runFfmpeg('30s 1080p (compliant 4.5Mbps)', [
  '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30:duration=30',
  '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=30',
  '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
  '-b:v', '4500k', '-maxrate', '5500k', '-bufsize', '9000k', '-g', '60',
  '-c:a', 'aac', '-b:a', '160k', '-ac', '2', '-movflags', '+faststart',
], p('bench_1080p_30s_compliant.mp4'));

// 2. 60-second 1080p video
runFfmpeg('60s 1080p', [
  '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30:duration=60',
  '-f', 'lavfi', '-i', 'sine=frequency=523:sample_rate=48000:duration=60',
  '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
  '-b:v', '11000k', '-maxrate', '14000k', '-bufsize', '22000k', '-g', '60',
  '-c:a', 'aac', '-b:a', '160k', '-ac', '2', '-movflags', '+faststart',
], p('bench_1080p_60s.mp4'));

// 3. 2-minute (120s) 1080p video
runFfmpeg('120s 1080p', [
  '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30:duration=120',
  '-f', 'lavfi', '-i', 'sine=frequency=392:sample_rate=48000:duration=120',
  '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
  '-b:v', '10000k', '-maxrate', '13000k', '-bufsize', '20000k', '-g', '60',
  '-c:a', 'aac', '-b:a', '160k', '-ac', '2', '-movflags', '+faststart',
], p('bench_1080p_120s.mp4'));

// 4. 30-second 4K video
runFfmpeg('30s 4K', [
  '-f', 'lavfi', '-i', 'testsrc2=size=3840x2160:rate=30:duration=30',
  '-f', 'lavfi', '-i', 'sine=frequency=659:sample_rate=48000:duration=30',
  '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
  '-b:v', '18000k', '-maxrate', '22000k', '-bufsize', '36000k', '-g', '60',
  '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-movflags', '+faststart',
], p('bench_4k_30s.mp4'));

// 5. 60fps video (20s 1080p@60fps)
runFfmpeg('20s 1080p 60fps', [
  '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=60:duration=20',
  '-f', 'lavfi', '-i', 'sine=frequency=587:sample_rate=48000:duration=20',
  '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
  '-b:v', '14000k', '-maxrate', '18000k', '-bufsize', '28000k', '-g', '120',
  '-c:a', 'aac', '-b:a', '160k', '-ac', '2', '-movflags', '+faststart',
], p('bench_1080p_60fps_20s.mp4'));

// 6. iPhone-style HEVC portrait MOV (20s 1080x1920 hvc1 + AAC)
runFfmpeg('20s iPhone HEVC MOV', [
  '-f', 'lavfi', '-i', 'testsrc2=size=1080x1920:rate=30:duration=20',
  '-f', 'lavfi', '-i', 'sine=frequency=494:sample_rate=48000:duration=20',
  '-c:v', 'libx265', '-preset', 'ultrafast', '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p',
  '-b:v', '10000k', '-g', '60',
  '-c:a', 'aac', '-b:a', '160k', '-ac', '2', '-movflags', '+faststart',
], p('bench_hevc_iphone_20s.mov'), true);

// 7. Large video file (~95-110 MB, 40s 4K high-bitrate)
runFfmpeg('Large 40s 4K (~100MB)', [
  '-f', 'lavfi', '-i', 'testsrc2=size=3840x2160:rate=30:duration=40',
  '-f', 'lavfi', '-i', 'sine=frequency=330:sample_rate=48000:duration=40',
  '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
  '-b:v', '20000k', '-maxrate', '25000k', '-bufsize', '40000k', '-g', '60',
  '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-movflags', '+faststart',
], p('bench_large_file.mp4'));

console.log('[bench-fixtures] Done.');
