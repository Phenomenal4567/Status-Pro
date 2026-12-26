# Quality Assurance & Real iPhone Testing Protocol

## 1. Automated Verification Suite

Run all automated checks locally:

```bash
npm run typecheck          # Strict TypeScript check (tsc --noEmit)
npm run lint               # ESLint (Next.js core-web-vitals + TypeScript)
npm run generate:fixtures  # Generate deterministic synthetic video & photo test media
npm run test               # Run all unit tests + real media integration tests
npm run build              # Copy FFmpeg core assets + production Next.js build
```

### Automated Test Coverage

| Test Suite | File | Scope |
| --- | --- | --- |
| Presets, Resolution, Aspect & Naming | `tests/unit/presets.test.ts` | Even dimensions, no upscaling, 9:16/1:1/16:9 crop rects, rotation swaps, bitrate scaling, split segment math, sequential naming |
| Capability & Engine Routing | `tests/unit/capabilities.test.ts` | Independent codec checks, Mediabunny remux vs WebCodecs vs FFmpeg.wasm fallback, unsupported handling, HDR warnings |
| Errors & Local Storage | `tests/unit/errors-and-storage.test.ts` | Error normalization (`AbortError`, `QuotaExceededError`, OOM, offline), IndexedDB CRUD, storage summary, abandoned job & temp cleanup |
| FFmpeg Fallback Args | `tests/unit/ffmpeg-args.test.ts` | Stream-copy, audio sync/mute, rotation `transpose`, crop/scale filters, `+faststart` |
| Real Media Integration | `tests/integration/media-pipeline.test.ts` | Real Mediabunny metadata inspection (720p, 1080p, 4K, 30fps, 60fps, portrait, 95s long, HEVC, HDR, corrupted), real remux & 4-part split decoding via `ffmpeg-static`, black-frame detection, audio preservation, EXIF orientation 6 parsing, PNG alpha check, WebP check, objective PSNR & SSIM checks |

### Objective Quality & Perceptual Inspection Guidance

- Objective metrics (`PSNR` and `SSIM`) are measured in `tests/integration/media-pipeline.test.ts` using FFmpeg's `psnr` and `ssim` filters.
- **Important:** PSNR and SSIM alone do not fully capture perceptual quality (banding, motion judder, skin-tone artifacts, HDR clipping). Always pair automated metrics with visual inspection on an actual iPhone OLED/LCD screen and after posting a test Status in WhatsApp.

## 2. Real iPhone Hardware Testing Matrix

> **Honest Status Notice:** Automated tests in this repository were executed on a Windows desktop Node.js environment (`v24.14.1`). Desktop browser and Node.js testing **do not prove iPhone Safari compatibility**. Every item below is explicitly marked **`PENDING REAL DEVICE EXECUTION`** until executed on physical iPhone hardware (at least one older supported iPhone and one newer iPhone) and documented with real device data.

### Target Test Devices (Fill In During Real-Device QA)

| Slot | Device Model | iOS Version | Safari / WebKit Version | Tester | Date |
| --- | --- | --- | --- | --- | --- |
| Device A (Older Supported iPhone) | _TBD (e.g., iPhone 11 / SE 2nd gen)_ | _TBD_ | _TBD_ | _TBD_ | _TBD_ |
| Device B (Newer iPhone) | _TBD (e.g., iPhone 15 Pro / 16 Pro)_ | _TBD_ | _TBD_ | _TBD_ | _TBD_ |

### Real iPhone Test Cases

| # | Scenario | Expected Behavior | Device A Status | Device B Status | Notes / Metrics (Time, Size, Memory) |
| --- | --- | --- | --- | --- | --- |
| 1 | Initial Safari Install (Add to Home Screen) | Icon & title render properly; installs cleanly | `PENDING REAL DEVICE EXECUTION` | `PENDING REAL DEVICE EXECUTION` | |
| 2 | Standalone Offline Launch (Airplane Mode) | Opens full-screen without Safari chrome; all tools navigate offline | `PENDING REAL DEVICE EXECUTION` | `PENDING REAL DEVICE EXECUTION` | |
| 3 | Photo Selection (Photos Library & Files — JPEG, PNG, Transparent PNG, WebP, HEIC) | Imports cleanly; EXIF orientation intact; transparency warning appears for JPEG | `PENDING REAL DEVICE EXECUTION` | `PENDING REAL DEVICE EXECUTION` | |
| 4 | Video Selection (720p, 1080p, 4K, 30fps, 60fps, HEVC, HDR, Portrait, Silent) | Accurate metadata extraction & playback preview | `PENDING REAL DEVICE EXECUTION` | `PENDING REAL DEVICE EXECUTION` | |
| 5 | Large Video Import (> 250 MB 4K 60fps clip) | Does not crash tab; cancellation works cleanly | `PENDING REAL DEVICE EXECUTION` | `PENDING REAL DEVICE EXECUTION` | |
| 6 | Video Optimization (all 4 presets) | Outputs decode cleanly in iOS Photos & WhatsApp; audio synced; HDR guard honored | `PENDING REAL DEVICE EXECUTION` | `PENDING REAL DEVICE EXECUTION` | |
| 7 | Video Splitting (90s+ clip into 30s parts — Keyframe Copy & Exact Cuts) | Sequential parts export cleanly; honest keyframe notice vs re-encode accuracy | `PENDING REAL DEVICE EXECUTION` | `PENDING REAL DEVICE EXECUTION` | |
| 8 | Video Editor (Trim, Rotate 90°, Crop 9:16 / 1:1 / 16:9) | Preview matches exported video; no unintended black bars; orientation correct | `PENDING REAL DEVICE EXECUTION` | `PENDING REAL DEVICE EXECUTION` | |
| 9 | Batch Operations (Mixed 3+ photos & 2 videos) | Sequential queue completes without tab crash; multi-file share works | `PENDING REAL DEVICE EXECUTION` | `PENDING REAL DEVICE EXECUTION` | |
| 10 | App Switching & Returning from Background | UI remains responsive; interrupted jobs detected & cleaned cleanly | `PENDING REAL DEVICE EXECUTION` | `PENDING REAL DEVICE EXECUTION` | |
| 11 | File Saving & Native iOS Share Sheet → WhatsApp | `navigator.canShare({ files })` succeeds; user completes posting in WhatsApp | `PENDING REAL DEVICE EXECUTION` | `PENDING REAL DEVICE EXECUTION` | |
| 12 | Storage Exhaustion & Cleanup | Graceful metadata-only fallback / clear error; Settings cleanup reclaims space | `PENDING REAL DEVICE EXECUTION` | `PENDING REAL DEVICE EXECUTION` | |
