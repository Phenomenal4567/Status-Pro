# Production Deployment Guide (Vercel)

StatusPro is designed for zero-configuration, HTTPS-first deployment on **Vercel** (required for Service Workers, WebCodecs, and iOS PWA installation).

## 1. Prerequisites

- Node.js `>= 22` (tested on `v24.14.1`)
- A Vercel account or Vercel CLI (`npm i -g vercel`)

## 2. Build & Asset Pipeline

During `npm install` (`postinstall`) and `npm run build`, `scripts/copy-ffmpeg-core.mjs` copies the single-threaded `@ffmpeg/core` JS and WASM files into `public/ffmpeg/`.

Why single-threaded `@ffmpeg/core`?
- Requires **no** `Cross-Origin-Opener-Policy` / `Cross-Origin-Embedder-Policy` isolation headers, avoiding third-party/iOS Safari PWA quirks.
- Served from the same origin (`/ffmpeg/ffmpeg-core.js` and `/ffmpeg/ffmpeg-core.wasm`) with `Cache-Control: public, max-age=31536000, immutable` configured in `next.config.ts`, enabling reliable offline Service Worker caching with zero external CDN runtime dependency.

## 3. Deploy to Vercel

### Option A — Git Integration (Recommended)
1. Initialize Git and push the repository to GitHub, GitLab, or Bitbucket.
2. Import the repository in the Vercel Dashboard.
3. Keep the default **Next.js** framework preset:
   - **Install Command:** `npm install`
   - **Build Command:** `npm run build`
   - **Output Directory:** `.next`
4. Deploy. Vercel automatically provisions HTTPS.

### Option B — Vercel CLI
```bash
npm run typecheck
npm run lint
npm run test
npm run build
npx vercel --prod
```

## 4. Post-Deployment Verification Checklist

1. Verify `https://<your-domain>/manifest.webmanifest` returns HTTP 200 with `Content-Type: application/manifest+json`.
2. Verify `https://<your-domain>/sw.js` returns HTTP 200 with `Cache-Control: no-cache, no-store, must-revalidate`.
3. Verify `https://<your-domain>/icons/apple-touch-icon.png`, `icon-192.png`, and `icon-512.png` return HTTP 200.
4. Verify `https://<your-domain>/ffmpeg/ffmpeg-core.wasm` returns HTTP 200.
5. Open `https://<your-domain>` on a real iPhone in Safari, follow [`docs/IPHONE_INSTALLATION_AND_SHARING.md`](./IPHONE_INSTALLATION_AND_SHARING.md), and execute the real-device checklist in [`docs/QA_AND_REAL_IPHONE_TESTING.md`](./QA_AND_REAL_IPHONE_TESTING.md).
