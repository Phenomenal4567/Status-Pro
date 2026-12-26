# iPhone Installation & WhatsApp Status Sharing Guide

## 1. Installing StatusPro on iPhone (Safari PWA)

> **Important:** First installation and initial asset caching require an active internet connection. Once installed and cached, StatusPro processes your photos and videos completely offline on your iPhone.

1. Open your deployed StatusPro HTTPS URL in **Safari** on iPhone (not Chrome or an in-app browser, as iOS Home Screen PWA installation is driven by Safari).
2. Wait for the page to load completely.
3. Tap the Safari **Share** button (square with upward arrow) in the bottom toolbar.
4. Scroll down the sheet and tap **Add to Home Screen**.
5. Confirm the name **StatusPro** and tap **Add** in the top right.
6. Launch **StatusPro** from your Home Screen icon. It opens in full-screen standalone mode without Safari browser chrome.
7. *(Optional for full offline fallback)* Open **Settings → Offline Engine Cache** while online and tap **Cache Fallback Engine for Offline Use** (~35 MB). This caches the local FFmpeg.wasm fallback engine alongside the already-cached WebCodecs + Mediabunny primary engine.

## 2. Sharing Processed Media to WhatsApp Status

iOS does not allow web applications to post directly or automatically to WhatsApp Status. StatusPro uses iOS's official native sharing and saving mechanisms:

1. After optimization, splitting, or editing completes, review the **Export Ready** preview.
2. **Option A — Native iOS Share Sheet (Recommended):**
   - Tap **Share via iOS Sheet** (or **Share All** for multi-part splits / batch outputs).
   - StatusPro checks `navigator.canShare({ files })` before opening the sheet.
   - In the iOS Share Sheet, either choose **WhatsApp** directly or tap **Save Video / Save Image** to save to your iPhone Photos library at full processed quality.
   - Complete the final posting step inside WhatsApp (**Updates → My Status**).
3. **Option B — Save File Fallback:**
   - Tap **Save File** (or **Save All**) to download the file to the iPhone **Files** app (**Downloads**).
   - Save it to Photos or attach it directly from Files inside WhatsApp.

## 3. Best Practices for Maximum WhatsApp Status Quality

- **Videos:** Start with **WhatsApp Optimized** (sharp H.264 MP4 up to 1080p, original frame rate) or **Maximum Quality** if your clip is short and you want minimum local compression. Use **Original Quality** when your source clip is already a clean H.264/HEVC MP4/MOV and you want zero local re-encoding.
- **Long Videos:** Use **Video Splitter** set to 30s (or 60s where WhatsApp supports longer Status clips) and share the parts in sequential order (`part01_of_03`, `part02_of_03`, ...).
- **Photos:** Keep **Preserve Original Resolution** selected and use JPEG 90–95% (or WebP/PNG when preserving transparency).
- **Keep Screen Awake During Video Exports:** iOS Safari may pause background tabs quickly. Keep StatusPro in the foreground while long video transcodes are running.
