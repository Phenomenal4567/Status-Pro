import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const iconsDir = path.join(rootDir, 'public', 'icons');
fs.mkdirSync(iconsDir, { recursive: true });

function buildIconSvg(size, maskable = false) {
  const pad = maskable ? Math.round(size * 0.14) : Math.round(size * 0.08);
  const rx = maskable ? 0 : Math.round(size * 0.22);
  const cx = size / 2;
  const cy = size / 2;
  const ringR = size * (maskable ? 0.28 : 0.32);
  const strokeW = Math.max(6, Math.round(size * 0.055));
  const playScale = maskable ? 0.13 : 0.15;
  const p1x = cx - size * playScale * 0.55;
  const p1y = cy - size * playScale * 0.85;
  const p2x = cx - size * playScale * 0.55;
  const p2y = cy + size * playScale * 0.85;
  const p3x = cx + size * playScale * 0.95;
  const p3y = cy;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#111615" />
      <stop offset="100%" stop-color="#070909" />
    </linearGradient>
    <linearGradient id="accent" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#34d399" />
      <stop offset="100%" stop-color="#059669" />
    </linearGradient>
  </defs>
  <rect x="0" y="0" width="${size}" height="${size}" rx="${rx}" fill="url(#bg)" />
  <rect x="${pad}" y="${pad}" width="${size - pad * 2}" height="${size - pad * 2}" rx="${Math.round((size - pad * 2) * 0.22)}" fill="none" stroke="rgba(52,211,153,0.16)" stroke-width="${Math.max(2, Math.round(size * 0.008))}" />
  <circle cx="${cx}" cy="${cy}" r="${ringR}" fill="none" stroke="rgba(255,255,255,0.10)" stroke-width="${strokeW}" />
  <circle cx="${cx}" cy="${cy}" r="${ringR}" fill="none" stroke="url(#accent)" stroke-width="${strokeW}" stroke-linecap="round" stroke-dasharray="${Math.round(ringR * 4.4)} ${Math.round(ringR * 2.2)}" transform="rotate(-110 ${cx} ${cy})" />
  <polygon points="${p1x.toFixed(1)},${p1y.toFixed(1)} ${p2x.toFixed(1)},${p2y.toFixed(1)} ${p3x.toFixed(1)},${p3y.toFixed(1)}" fill="#ecfdf5" />
</svg>`;
}

const targets = [
  { name: 'icon-192.png', size: 192, maskable: false },
  { name: 'icon-512.png', size: 512, maskable: false },
  { name: 'icon-512-maskable.png', size: 512, maskable: true },
  { name: 'apple-touch-icon.png', size: 180, maskable: false },
];

fs.writeFileSync(path.join(iconsDir, 'icon.svg'), buildIconSvg(512, false), 'utf8');

for (const t of targets) {
  const svg = Buffer.from(buildIconSvg(t.size, t.maskable));
  await sharp(svg).png({ compressionLevel: 9 }).toFile(path.join(iconsDir, t.name));
  console.log(`[generate-icons] Wrote public/icons/${t.name}`);
}
