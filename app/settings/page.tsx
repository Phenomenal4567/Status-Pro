'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Check, RefreshCw, ChevronDown, ChevronUp } from 'lucide-react';
import {
  cleanupAbandonedJobs,
  clearAllExports,
  clearTempFiles,
  DEFAULT_USER_SETTINGS,
  getStorageSummary,
  getUserSettings,
  saveUserSettings,
  type StorageSummary,
  type UserSettings,
} from '@/lib/storage/db';
import {
  detectBrowserCapabilities,
  type BrowserCapabilities,
} from '@/lib/media/capabilities/detect';
import { VIDEO_PRESETS, type VideoPresetId } from '@/lib/media/presets';
import { formatBytes } from '@/lib/media/naming';
import { usePwa } from '@/components/PwaProvider';
import { IosInstallGuide } from '@/components/IosInstallGuide';

export default function SettingsPage() {
  const { swReady, isOnline, ffmpegCached, cachingFfmpeg, precacheFfmpeg } = usePwa();

  const [settings, setSettings] = useState<UserSettings>(DEFAULT_USER_SETTINGS);
  const [storage, setStorage] = useState<StorageSummary | null>(null);
  const [caps, setCaps] = useState<BrowserCapabilities | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showCaps, setShowCaps] = useState(false);

  const refreshStats = useCallback(async () => {
    const [s, st, c] = await Promise.all([
      getUserSettings(),
      getStorageSummary(),
      detectBrowserCapabilities(),
    ]);
    setSettings(s);
    setStorage(st);
    setCaps(c);
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([getUserSettings(), getStorageSummary(), detectBrowserCapabilities()])
      .then(([s, st, c]) => {
        if (!active) return;
        setSettings(s);
        setStorage(st);
        setCaps(c);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const updateSetting = async (patch: Partial<Omit<UserSettings, 'id'>>) => {
    const next = await saveUserSettings(patch);
    setSettings(next);
    setNotice('Preferences saved locally.');
  };

  const handleClearTemp = async () => {
    const [removedTemp, jobStats] = await Promise.all([
      clearTempFiles(),
      cleanupAbandonedJobs(0),
    ]);
    await refreshStats();
    setNotice(
      `Cleared ${removedTemp} temporary file(s) and cleaned ${jobStats.abandonedJobsMarked} stale job(s).`,
    );
  };

  const handleClearHistory = async () => {
    await clearAllExports();
    await refreshStats();
    setNotice('Deleted all export history and local gallery copies.');
  };

  const handlePrecacheFfmpeg = async () => {
    const res = await precacheFfmpeg();
    setNotice(res.detail);
  };

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#f3f4f6]">Settings</h1>
        <p className="text-[13px] text-[#9ca3af]">Defaults, offline cache, and local storage</p>
      </header>

      {notice && (
        <div className="rounded-xl border border-[#159969]/30 bg-[#159969]/10 px-3.5 py-2.5 text-[13px] text-[#9ae6c5]">
          {notice}
        </div>
      )}

      {/* Default Preferences */}
      <section className="space-y-2">
        <h2 className="px-1 text-[12px] font-medium uppercase tracking-[0.06em] text-[#737b86]">
          Defaults
        </h2>
        <div className="rounded-2xl border border-white/[0.08] bg-[#141619] p-4 space-y-4">
          <div className="space-y-1.5">
            <label className="block text-[12px] font-medium text-[#9ca3af]">
              Default Video Preset
            </label>
            <select
              value={settings.defaultVideoPreset}
              onChange={(e) =>
                updateSetting({ defaultVideoPreset: e.target.value as VideoPresetId })
              }
              className="min-h-[44px] w-full rounded-xl border border-white/[0.1] bg-[#101214] px-3 text-[14px] text-[#f3f4f6]"
            >
              {Object.values(VIDEO_PRESETS).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-[12px] font-medium text-[#9ca3af]">Photo Format</label>
              <select
                value={settings.defaultPhotoFormat}
                onChange={(e) =>
                  updateSetting({
                    defaultPhotoFormat: e.target.value as 'image/jpeg' | 'image/webp',
                  })
                }
                className="min-h-[44px] w-full rounded-xl border border-white/[0.1] bg-[#101214] px-3 text-[13px] text-[#f3f4f6]"
              >
                <option value="image/jpeg">JPEG</option>
                <option value="image/webp">WebP</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[12px] font-medium text-[#9ca3af]">Split Length</label>
              <select
                value={settings.defaultSplitSeconds}
                onChange={(e) =>
                  updateSetting({ defaultSplitSeconds: Number(e.target.value) })
                }
                className="min-h-[44px] w-full rounded-xl border border-white/[0.1] bg-[#101214] px-3 text-[13px] text-[#f3f4f6]"
              >
                <option value={15}>15 seconds</option>
                <option value={30}>30 seconds</option>
                <option value={60}>60 seconds</option>
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-white/[0.07] pt-3.5">
            <div>
              <span className="block text-[14px] font-medium text-[#f3f4f6]">
                Save to Local Gallery
              </span>
              <span className="text-[12px] text-[#737b86]">
                Keep processed copies in browser IndexedDB for re-sharing
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.saveExportsToLocalGallery}
              onClick={() =>
                updateSetting({ saveExportsToLocalGallery: !settings.saveExportsToLocalGallery })
              }
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                settings.saveExportsToLocalGallery ? 'bg-[#159969]' : 'bg-[#2a2e35]'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${
                  settings.saveExportsToLocalGallery ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>
      </section>

      {/* Offline Readiness */}
      <section className="space-y-2">
        <h2 className="px-1 text-[12px] font-medium uppercase tracking-[0.06em] text-[#737b86]">
          Offline Readiness
        </h2>
        <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619] divide-y divide-white/[0.07]">
          <div className="flex items-center justify-between px-4 py-3 text-[13px]">
            <span className="text-[#9ca3af]">App Shell Cache</span>
            <span className="font-medium text-[#f3f4f6]">
              {swReady ? 'Ready Offline' : 'Not registered'}
            </span>
          </div>
          <div className="flex items-center justify-between px-4 py-3 text-[13px]">
            <span className="text-[#9ca3af]">FFmpeg Fallback (~35 MB)</span>
            <span className="font-medium text-[#f3f4f6]">
              {ffmpegCached ? 'Cached Offline' : 'On-Demand'}
            </span>
          </div>
          <div className="p-4 space-y-2.5">
            <p className="text-[12px] leading-[1.45] text-[#737b86]">
              WebCodecs and Mediabunny work offline automatically. Pre-cache FFmpeg.wasm if you want
              fallback codec support without a connection.
            </p>
            <button
              type="button"
              onClick={handlePrecacheFfmpeg}
              disabled={cachingFfmpeg || !isOnline}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-white/[0.1] bg-[#1b1e22] px-4 text-[13px] font-medium text-[#f3f4f6] transition-colors hover:bg-[#23272c] disabled:opacity-45"
            >
              {ffmpegCached ? (
                <Check className="h-4 w-4 text-[#2cc289]" />
              ) : (
                <RefreshCw className={`h-4 w-4 ${cachingFfmpeg ? 'animate-spin' : ''}`} />
              )}
              {cachingFfmpeg
                ? 'Caching FFmpeg.wasm…'
                : ffmpegCached
                  ? 'Refresh Cached Fallback Engine'
                  : 'Cache Fallback Engine for Offline Use'}
            </button>
          </div>
        </div>
      </section>

      {/* Storage & Privacy */}
      <section className="space-y-2">
        <h2 className="px-1 text-[12px] font-medium uppercase tracking-[0.06em] text-[#737b86]">
          Local Storage
        </h2>
        <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619] divide-y divide-white/[0.07]">
          {storage && (
            <>
              <div className="flex items-center justify-between px-4 py-3 text-[13px]">
                <span className="text-[#9ca3af]">Local Gallery</span>
                <span className="font-medium text-[#f3f4f6] tabular-nums">
                  {storage.storedGalleryCount} items ({formatBytes(storage.storedGalleryBytes)})
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-3 text-[13px]">
                <span className="text-[#9ca3af]">Temporary Files</span>
                <span className="font-medium text-[#f3f4f6] tabular-nums">
                  {storage.tempFilesCount} ({formatBytes(storage.tempBytes)})
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-3 text-[13px]">
                <span className="text-[#9ca3af]">History Entries</span>
                <span className="font-medium text-[#f3f4f6] tabular-nums">
                  {storage.exportsCount}
                </span>
              </div>
              {storage.browserUsageBytes !== null && (
                <div className="flex items-center justify-between px-4 py-3 text-[13px]">
                  <span className="text-[#9ca3af]">Browser Storage Used</span>
                  <span className="font-medium text-[#f3f4f6] tabular-nums">
                    {formatBytes(storage.browserUsageBytes)}
                  </span>
                </div>
              )}
            </>
          )}
          <div className="grid grid-cols-2 gap-2.5 p-4">
            <button
              type="button"
              onClick={handleClearTemp}
              className="flex min-h-[42px] items-center justify-center rounded-xl border border-white/[0.1] bg-[#1b1e22] px-3 text-[13px] font-medium text-[#f3f4f6] hover:bg-[#23272c]"
            >
              Clear Temp
            </button>
            <button
              type="button"
              onClick={handleClearHistory}
              className="flex min-h-[42px] items-center justify-center rounded-xl border border-[#e05252]/25 bg-[#e05252]/10 px-3 text-[13px] font-medium text-[#e05252] hover:bg-[#e05252]/15"
            >
              Delete Exports
            </button>
          </div>
        </div>
      </section>

      {/* Progressive Disclosure: Device Capabilities */}
      <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619]">
        <button
          type="button"
          onClick={() => setShowCaps((v) => !v)}
          className="flex min-h-[48px] w-full items-center justify-between px-4 py-3 text-[14px] font-medium text-[#d1d5db]"
        >
          <span>Device Media Capabilities</span>
          {showCaps ? (
            <ChevronUp className="h-4 w-4 text-[#737b86]" />
          ) : (
            <ChevronDown className="h-4 w-4 text-[#737b86]" />
          )}
        </button>

        {showCaps && caps && (
          <div className="divide-y divide-white/[0.07] border-t border-white/[0.07] text-[13px]">
            <div className="flex justify-between px-4 py-2.5">
              <span className="text-[#9ca3af]">WebCodecs API</span>
              <span className="font-medium text-[#f3f4f6]">
                {caps.hasWebCodecs ? 'Supported' : 'Unavailable'}
              </span>
            </div>
            <div className="flex justify-between px-4 py-2.5">
              <span className="text-[#9ca3af]">H.264 Hardware Encode</span>
              <span className="font-medium text-[#f3f4f6]">
                {caps.codecs.hardwareAvc1080pEncode
                  ? '1080p' + (caps.codecs.hardwareAvc4kEncode ? ' / 4K' : '')
                  : caps.codecs.avcEncode
                    ? 'Software / Standard'
                    : 'No'}
              </span>
            </div>
            <div className="flex justify-between px-4 py-2.5">
              <span className="text-[#9ca3af]">HEVC / H.265 Decode</span>
              <span className="font-medium text-[#f3f4f6]">
                {caps.codecs.hevcDecode ? 'Supported' : 'Fallback'}
              </span>
            </div>
            <div className="flex justify-between px-4 py-2.5">
              <span className="text-[#9ca3af]">AAC / Opus Audio</span>
              <span className="font-medium text-[#f3f4f6]">
                AAC {caps.codecs.aacEncode ? 'Yes' : 'Copy'} · Opus{' '}
                {caps.codecs.opusEncode ? 'Yes' : 'Copy'}
              </span>
            </div>
            <div className="flex justify-between px-4 py-2.5">
              <span className="text-[#9ca3af]">WebP Canvas Encode</span>
              <span className="font-medium text-[#f3f4f6]">
                {caps.supportsWebpEncode ? 'Supported' : 'JPEG / PNG fallback'}
              </span>
            </div>
            <div className="flex justify-between px-4 py-2.5">
              <span className="text-[#9ca3af]">Web Share Files</span>
              <span className="font-medium text-[#f3f4f6]">
                {caps.hasWebShare ? 'Available' : 'Download fallback'}
              </span>
            </div>
          </div>
        )}
      </section>

      <IosInstallGuide defaultOpen />
    </div>
  );
}
