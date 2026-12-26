'use client';

import React, { createContext, useContext, useEffect, useState, useCallback, useSyncExternalStore } from 'react';

interface PwaContextValue {
  isOnline: boolean;
  isStandalone: boolean;
  isIosSafari: boolean;
  swReady: boolean;
  updateAvailable: boolean;
  ffmpegCached: boolean;
  cachingFfmpeg: boolean;
  applyUpdate: () => void;
  precacheFfmpeg: () => Promise<{ ok: boolean; detail: string }>;
}

const PwaContext = createContext<PwaContextValue>({
  isOnline: true,
  isStandalone: false,
  isIosSafari: false,
  swReady: false,
  updateAvailable: false,
  ffmpegCached: false,
  cachingFfmpeg: false,
  applyUpdate: () => {},
  precacheFfmpeg: async () => ({ ok: false, detail: 'Service Worker unavailable.' }),
});

export function usePwa(): PwaContextValue {
  return useContext(PwaContext);
}

function subscribeOnline(cb: () => void) {
  window.addEventListener('online', cb);
  window.addEventListener('offline', cb);
  return () => {
    window.removeEventListener('online', cb);
    window.removeEventListener('offline', cb);
  };
}

function getOnlineSnapshot() {
  return typeof navigator !== 'undefined' ? navigator.onLine : true;
}

function getServerOnlineSnapshot() {
  return true;
}

function subscribeNoop() {
  return () => {};
}

function getStandaloneSnapshot() {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true;
}

function getIosSafariSnapshot() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS/i.test(ua);
  return isIos && isSafari;
}

export function PwaProvider({ children }: { children: React.ReactNode }) {
  const isOnline = useSyncExternalStore(subscribeOnline, getOnlineSnapshot, getServerOnlineSnapshot);
  const isStandalone = useSyncExternalStore(subscribeNoop, getStandaloneSnapshot, () => false);
  const isIosSafari = useSyncExternalStore(subscribeNoop, getIosSafariSnapshot, () => false);

  const [swReady, setSwReady] = useState(false);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [ffmpegCached, setFfmpegCached] = useState(false);
  const [cachingFfmpeg, setCachingFfmpeg] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    if ('caches' in window) {
      caches
        .match('/ffmpeg/ffmpeg-core.wasm')
        .then((match) => setFfmpegCached(Boolean(match)))
        .catch(() => {});
    }

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .then((registration) => {
          setSwReady(true);
          if (registration.waiting) {
            setWaitingWorker(registration.waiting);
            setUpdateAvailable(true);
          }
          registration.addEventListener('updatefound', () => {
            const installing = registration.installing;
            if (!installing) return;
            installing.addEventListener('statechange', () => {
              if (installing.state === 'installed' && navigator.serviceWorker.controller) {
                setWaitingWorker(installing);
                setUpdateAvailable(true);
              }
            });
          });
        })
        .catch(() => {
          setSwReady(false);
        });
    }
  }, []);

  const applyUpdate = useCallback(() => {
    if (waitingWorker) {
      waitingWorker.postMessage({ type: 'SKIP_WAITING' });
      window.location.reload();
    }
  }, [waitingWorker]);

  const precacheFfmpeg = useCallback(async (): Promise<{ ok: boolean; detail: string }> => {
    if (!navigator.onLine) {
      return {
        ok: false,
        detail: 'Connect to the internet once to download the offline fallback engine (~35 MB).',
      };
    }
    if (!('serviceWorker' in navigator)) {
      return { ok: false, detail: 'Service Worker is not supported in this browser.' };
    }
    setCachingFfmpeg(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const target = reg.active;
      if (!target) {
        return { ok: false, detail: 'Service Worker is still activating. Try again in a moment.' };
      }
      const response = await new Promise<{
        results?: Array<{ asset: string; ok: boolean }>;
      }>((resolve, reject) => {
        const channel = new MessageChannel();
        const timer = setTimeout(
          () => reject(new Error('Timed out while caching FFmpeg assets.')),
          90_000,
        );
        channel.port1.onmessage = (e) => {
          clearTimeout(timer);
          resolve(e.data as { results?: Array<{ asset: string; ok: boolean }> });
        };
        target.postMessage({ type: 'PRECACHE_FFMPEG' }, [channel.port2]);
      });

      const allOk = Boolean(response.results?.length && response.results.every((r) => r.ok));
      setFfmpegCached(allOk);
      return allOk
        ? { ok: true, detail: 'Offline fallback engine cached for offline use.' }
        : { ok: false, detail: 'Could not cache all FFmpeg fallback files. Check your connection.' };
    } catch (err) {
      return {
        ok: false,
        detail: err instanceof Error ? err.message : 'Failed to cache FFmpeg fallback assets.',
      };
    } finally {
      setCachingFfmpeg(false);
    }
  }, []);

  return (
    <PwaContext.Provider
      value={{
        isOnline,
        isStandalone,
        isIosSafari,
        swReady,
        updateAvailable,
        ffmpegCached,
        cachingFfmpeg,
        applyUpdate,
        precacheFfmpeg,
      }}
    >
      {children}
    </PwaContext.Provider>
  );
}
