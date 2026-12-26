/* StatusPro Offline-First Service Worker
 *
 * Caching policy:
 * - Caches the application shell, static Next.js bundles, icons, and manifest.
 * - Lazily caches local FFmpeg.wasm core assets (/ffmpeg/*) when requested or explicitly pre-warmed.
 * - NEVER caches user media, blob: URLs, data: URLs, Range requests, or non-GET requests.
 */

const CACHE_VERSION = 'statuspro-v1';
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const ENGINE_CACHE = `${CACHE_VERSION}-engine`;

const APP_SHELL_URLS = [
  '/',
  '/gallery',
  '/history',
  '/settings',
  '/tools/video',
  '/tools/photo',
  '/tools/splitter',
  '/tools/editor',
  '/tools/batch',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
  '/icons/icon.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(async (cache) => {
      await Promise.allSettled(
        APP_SHELL_URLS.map(async (url) => {
          try {
            const response = await fetch(url, { cache: 'reload' });
            if (response.ok) {
              await cache.put(url, response);
            }
          } catch {
            // Individual route prefetch failures should not block install.
          }
        }),
      );
    }),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => !key.startsWith(CACHE_VERSION))
          .map((key) => caches.delete(key)),
      ),
    ),
  );
  self.clients.claim();
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }

  if (data.type === 'PRECACHE_FFMPEG') {
    event.waitUntil(
      (async () => {
        const cache = await caches.open(ENGINE_CACHE);
        const assets = ['/ffmpeg/ffmpeg-core.js', '/ffmpeg/ffmpeg-core.wasm'];
        const results = [];
        for (const asset of assets) {
          try {
            const res = await fetch(asset);
            if (res.ok) {
              await cache.put(asset, res.clone());
              results.push({ asset, ok: true });
            } else {
              results.push({ asset, ok: false, status: res.status });
            }
          } catch (err) {
            results.push({ asset, ok: false, error: String(err) });
          }
        }
        if (event.ports && event.ports[0]) {
          event.ports[0].postMessage({ type: 'PRECACHE_FFMPEG_DONE', results });
        }
      })(),
    );
  }
});

function isUserMediaPath(pathname) {
  const lower = pathname.toLowerCase();
  return (
    lower.endsWith('.mp4') ||
    lower.endsWith('.mov') ||
    lower.endsWith('.m4v') ||
    lower.endsWith('.webm') ||
    lower.endsWith('.heic') ||
    lower.endsWith('.heif') ||
    lower.endsWith('.jpg') ||
    lower.endsWith('.jpeg') ||
    lower.endsWith('.webp')
  );
}

self.addEventListener('fetch', (event) => {
  const req = event.request;

  // Never intercept non-GET, range requests, or non-http(s) schemes (blob:, data:, etc.)
  if (req.method !== 'GET') return;
  if (req.headers.has('range')) return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never cache arbitrary user media files
  if (isUserMediaPath(url.pathname)) return;

  // Lazy-cached FFmpeg core assets: Cache-First
  if (url.pathname.startsWith('/ffmpeg/')) {
    event.respondWith(
      caches.open(ENGINE_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        const fresh = await fetch(req);
        if (fresh.ok) {
          cache.put(req, fresh.clone()).catch(() => {});
        }
        return fresh;
      }),
    );
    return;
  }

  // Immutable Next.js static chunks & icons: Cache-First with network fill
  if (
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname === '/manifest.webmanifest'
  ) {
    event.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        const fresh = await fetch(req);
        if (fresh.ok) {
          cache.put(req, fresh.clone()).catch(() => {});
        }
        return fresh;
      }),
    );
    return;
  }

  // Navigation requests & Next.js data: Network-First with offline cache fallback
  if (req.mode === 'navigate' || url.pathname.startsWith('/_next/')) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        try {
          const fresh = await fetch(req);
          if (fresh.ok && fresh.type === 'basic') {
            cache.put(req, fresh.clone()).catch(() => {});
          }
          return fresh;
        } catch {
          const cached = await cache.match(req);
          if (cached) return cached;
          if (req.mode === 'navigate') {
            const fallback = await cache.match('/');
            if (fallback) return fallback;
          }
          return new Response('Offline and resource not yet cached.', {
            status: 503,
            statusText: 'Service Unavailable',
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          });
        }
      })(),
    );
  }
});
