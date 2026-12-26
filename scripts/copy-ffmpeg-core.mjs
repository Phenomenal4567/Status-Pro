import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const srcDir = path.join(rootDir, 'node_modules', '@ffmpeg', 'core', 'dist', 'esm');
const umdSrcDir = path.join(rootDir, 'node_modules', '@ffmpeg', 'core', 'dist', 'umd');
const destDir = path.join(rootDir, 'public', 'ffmpeg');

const sourceFolder = fs.existsSync(srcDir) ? srcDir : umdSrcDir;

if (!fs.existsSync(sourceFolder)) {
  console.log('[copy-ffmpeg-core] @ffmpeg/core dist not found yet; skipping.');
  process.exit(0);
}

fs.mkdirSync(destDir, { recursive: true });

for (const file of fs.readdirSync(sourceFolder)) {
  if (file.endsWith('.js') || file.endsWith('.wasm') || file.endsWith('.mjs')) {
    fs.copyFileSync(path.join(sourceFolder, file), path.join(destDir, file));
  }
}

console.log(`[copy-ffmpeg-core] Copied @ffmpeg/core assets from ${path.relative(rootDir, sourceFolder)} to public/ffmpeg`);
