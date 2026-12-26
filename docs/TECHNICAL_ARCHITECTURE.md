# StatusPro — Technical Architecture

## 1. Overview

StatusPro is a private, offline-first, iPhone-first Progressive Web Application (PWA) built with Next.js 16 (App Router), strict TypeScript, and Tailwind CSS v4. All photo and video processing happens strictly on the user's device—zero uploads, zero cloud APIs, zero mandatory accounts.

## 2. Module Layout

```text
app/                      Next.js App Router pages (Home, Gallery, History, Settings, 5 Tool routes)
components/               Shared PWA shell, iOS install guide, dropzone, progress, export/share card
features/
  video/                  Video Optimizer UI
  photos/                 Photo Optimizer UI (single + batch + before/after slider)
  splitter/               Video Splitter UI (configurable segments, custom range, preview)
  editor/                 Video Editor UI (trim, crop, rotate, 9:16 / 1:1 / 16:9 WYSIWYG preview)
lib/
  media/
    capabilities/         Runtime WebCodecs, codec, WebP, WASM & concurrency capability probing
    engines/              Mediabunny/WebCodecs engine, lazy FFmpeg.wasm fallback, Canvas photo engine
    errors.ts             Normalized user-facing error taxonomy
    metadata.ts           Local Mediabunny container/track/FPS/HDR metadata inspector
    naming.ts             Deterministic sanitized output filenames & formatting helpers
    presets.ts            Pure preset definitions, even-dimension resize, aspect crop & split math
    processor.ts          Hybrid routing orchestrator with concurrency semaphore & IndexedDB job tracking
  sharing/                Web Share API (`navigator.canShare({ files })`) & download fallback
  storage/                IndexedDB local storage (exports, gallery blobs, temp files, jobs, settings)
workers/                  Dedicated Web Worker wrapper for Mediabunny/WebCodecs + main-thread fallback
public/                   Manifest, generated PNG/SVG icons, offline Service Worker, local FFmpeg core assets
tests/                    Vitest unit & real media integration tests
scripts/                  Asset copying, icon generation, and deterministic test media generation
docs/                     Technical, iOS installation, QA, limitations, and deployment guides
```

## 3. Hybrid Media Processing Engine

The processing router (`lib/media/processor.ts` + `lib/media/capabilities/detect.ts`) follows a strict capability-first workflow:

1. **Runtime Capability Detection:** Independently checks `VideoEncoder.isConfigSupported`, `VideoDecoder.isConfigSupported`, `AudioEncoder.isConfigSupported`, and `AudioDecoder.isConfigSupported` across AVC (H.264), HEVC (H.265), VP9, AV1, AAC, and Opus. Support for one codec is never assumed to imply support for another.
2. **Primary Path — Mediabunny + WebCodecs:**
   - For compatible **Original Quality** and **Stream Copy** split operations, Mediabunny remuxes encoded packets directly without re-encoding (`copy: { mode: 'forced' }`).
   - For transcoding, resizing, trimming, cropping, and rotating, Mediabunny orchestrates hardware-accelerated browser WebCodecs inside a dedicated Web Worker (`workers/mediabunny.worker.ts`) using zero-copy `ArrayBuffer` transfer back to the main thread. If WebCodecs is unavailable inside a worker scope on an older iOS build, `workers/mediaWorkerClient.ts` falls back automatically to main-thread Mediabunny execution.
   - `Input.dispose()` and `conversion.cancel()` are always executed on cancellation or completion to release decoders, encoders, and buffers promptly.
3. **Fallback Path — Lazy-Loaded FFmpeg.wasm:**
   - `@ffmpeg/ffmpeg` is imported dynamically only when WebCodecs cannot decode the input codec, cannot encode the target output, or fails mid-configuration.
   - Loads single-threaded local assets from `/ffmpeg/ffmpeg-core.js` and `/ffmpeg/ffmpeg-core.wasm` (copied from `@ffmpeg/core@0.13.0` during install/build), avoiding mandatory `SharedArrayBuffer` / COOP-COEP restrictions on iOS Safari and working 100% offline once cached.
   - Cleans up virtual FS files in `finally` blocks and terminates the worker immediately upon user cancellation.
4. **Concurrency Control:** High-memory video jobs are serialized through a module-level concurrency lock (`max 1` concurrent video operation) to protect iOS Safari tabs from memory pressure and Jetsam kills.

## 4. Audio, Video & Color Integrity

- **Audio Preservation:** Whenever an input has audio and preservation is enabled, Mediabunny verifies that the audio track was not silently discarded in `conversion.discardedTracks`. If WebCodecs cannot encode/preserve the audio track, the router fails over to FFmpeg.wasm instead of outputting silent video.
- **HDR / Wide-Gamut Protection:** `inspectVideoMetadata()` checks `videoTrack.hasHighDynamicRange()`. StatusPro refuses to silently transcode HDR video to SDR; users must either select **Original Quality** remuxing (keeping the HDR bitstream intact) or explicitly opt into SDR conversion.
- **Photo Integrity:** Canvas photo optimization uses `createImageBitmap(blob, { imageOrientation: 'from-image' })`, multi-step halving downscale for sharp resizing, alpha-channel scanning to warn before flattening transparent images to JPEG, and preserves native resolution by default.

## 5. Offline Caching & Privacy Policy

- `public/sw.js` caches the app shell, static Next.js chunks, icons, and manifest.
- Optional `/ffmpeg/*` fallback assets are cached lazily on first use or via the explicit **"Cache Fallback Engine for Offline Use"** action in Settings.
- User media (`blob:` URLs, media extensions, Range requests, POST requests) is **never** cached in the Service Worker.
- Local export history and optional gallery copies live solely in browser IndexedDB (`statuspro_local_db`), with one-tap deletion and stale-job cleanup in Settings.
