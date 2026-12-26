'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Cpu,
  HardDrive,
  Trash2,
  DownloadCloud,
  CheckCircle2,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';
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
      `Cleared ${removedTemp} temporary file(s) and marked ${jobStats.abandonedJobsMarked} stale job(s) cleaned.`,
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
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-white">Settings</h1>
        <p className="text-xs text-zinc-400">
          Preferences, offline readiness, device capabilities &amp; local storage
        </p>
      </div>

      {notice && (
        <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
          {notice}
        </div>
      )}

      {/* Default Processing Preferences */}
      <section className="rounded-3xl border border-white/[0.08] bg-[#131817] p-4 space-y-3.5 text-xs">
        <h2 className="text-sm font-semibold text-white">Default Preferences</h2>

        <div className="space-y-1.5">
          <label className="block font-medium text-zinc-300">Default Video Preset</label>
          <select
            value={settings.defaultVideoPreset}
            onChange={(e) =>
              updateSetting({ defaultVideoPreset: e.target.value as VideoPresetId })
            }
            className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0b0e0d] px-3 text-sm text-white"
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
            <label className="block font-medium text-zinc-300">Default Photo Format</label>
            <select
              value={settings.defaultPhotoFormat}
              onChange={(e) =>
                updateSetting({
                  defaultPhotoFormat: e.target.value as 'image/jpeg' | 'image/webp',
                })
              }
              className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0b0e0d] px-3 text-xs text-white"
            >
              <option value="image/jpeg">JPEG</option>
              <option value="image/webp">WebP</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block font-medium text-zinc-300">Default Split Length</label>
            <select
              value={settings.defaultSplitSeconds}
              onChange={(e) =>
                updateSetting({ defaultSplitSeconds: Number(e.target.value) })
              }
              className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0b0e0d] px-3 text-xs text-white"
            >
              <option value={15}>15 seconds</option>
              <option value={30}>30 seconds</option>
              <option value={60}>60 seconds</option>
            </select>
          </div>
        </div>

        <label className="flex items-start gap-2.5 rounded-2xl border border-white/[0.06] bg-[#0b0e0d] p-3 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.saveExportsToLocalGallery}
            onChange={(e) =>
              updateSetting({ saveExportsToLocalGallery: e.target.checked })
            }
            className="mt-0.5 h-4 w-4 accent-emerald-500"
          />
          <div>
            <span className="block font-medium text-zinc-100">
              Keep processed copies in Local Gallery
            </span>
            <span className="block text-[11px] text-zinc-400">
              Disable this if you prefer to share/save immediately without storing media blobs in
              IndexedDB.
            </span>
          </div>
        </label>
      </section>

      {/* Offline Readiness */}
      <section className="rounded-3xl border border-white/[0.08] bg-[#131817] p-4 space-y-3 text-xs">
        <div className="flex items-center gap-2">
          <DownloadCloud className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-white">Offline Engine Cache</h2>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-2xl bg-[#0b0e0d] p-3">
            <span className="block text-zinc-500">App Shell (SW)</span>
            <span className="font-semibold text-zinc-100">
              {swReady ? 'Active & Ready' : 'Not registered'}
            </span>
          </div>
          <div className="rounded-2xl bg-[#0b0e0d] p-3">
            <span className="block text-zinc-500">FFmpeg Fallback</span>
            <span className="font-semibold text-zinc-100">
              {ffmpegCached ? 'Cached Offline' : 'Lazy (On-Demand)'}
            </span>
          </div>
        </div>

        <p className="text-[11px] leading-relaxed text-zinc-400">
          Primary WebCodecs + Mediabunny processing is bundled in the offline app shell. Pre-cache
          the optional FFmpeg.wasm fallback (~35 MB) while online if you want fallback codec support
          while offline.
        </p>

        <button
          type="button"
          onClick={handlePrecacheFfmpeg}
          disabled={cachingFfmpeg || !isOnline}
          className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl border border-emerald-400/30 bg-emerald-500/12 px-4 text-xs font-semibold text-emerald-200 disabled:opacity-50"
        >
          {ffmpegCached ? (
            <CheckCircle2 className="h-4 w-4" />
          ) : (
            <RefreshCw className={`h-4 w-4 ${cachingFfmpeg ? 'animate-spin' : ''}`} />
          )}
          {cachingFfmpeg
            ? 'Caching FFmpeg.wasm (~35 MB)…'
            : ffmpegCached
              ? 'Refresh Cached Fallback Engine'
              : 'Cache Fallback Engine for Offline Use'}
        </button>
      </section>

      {/* Local Storage & Cleanup */}
      <section className="rounded-3xl border border-white/[0.08] bg-[#131817] p-4 space-y-3 text-xs">
        <div className="flex items-center gap-2">
          <HardDrive className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-white">Local Storage &amp; Privacy</h2>
        </div>

        {storage && (
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-2xl bg-[#0b0e0d] p-3">
              <span className="block text-zinc-500">Local Gallery Blobs</span>
              <span className="font-semibold text-zinc-100">
                {storage.storedGalleryCount} ({formatBytes(storage.storedGalleryBytes)})
              </span>
            </div>
            <div className="rounded-2xl bg-[#0b0e0d] p-3">
              <span className="block text-zinc-500">Temp Files</span>
              <span className="font-semibold text-zinc-100">
                {storage.tempFilesCount} ({formatBytes(storage.tempBytes)})
              </span>
            </div>
            <div className="rounded-2xl bg-[#0b0e0d] p-3">
              <span className="block text-zinc-500">History Records</span>
              <span className="font-semibold text-zinc-100">{storage.exportsCount}</span>
            </div>
            <div className="rounded-2xl bg-[#0b0e0d] p-3">
              <span className="block text-zinc-500">Browser Quota Used</span>
              <span className="font-semibold text-zinc-100">
                {storage.browserUsageBytes !== null
                  ? formatBytes(storage.browserUsageBytes)
                  : 'Unavailable'}
              </span>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleClearTemp}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-2xl border border-white/10 bg-[#0b0e0d] px-3 text-xs font-medium text-zinc-200 active:scale-[0.98]"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear Temp Files
          </button>
          <button
            type="button"
            onClick={handleClearHistory}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-2xl border border-red-400/25 bg-red-500/10 px-3 text-xs font-medium text-red-300 active:scale-[0.98]"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete All Exports
          </button>
        </div>

        <p className="flex items-start gap-2 rounded-xl bg-white/[0.03] p-2.5 text-[11px] text-zinc-400">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
          <span>
            Zero uploads, zero accounts, zero analytics tracking your media. All files stay strictly
            on your device.
          </span>
        </p>
      </section>

      {/* Detected Device Capabilities */}
      <section className="rounded-3xl border border-white/[0.08] bg-[#131817] p-4 space-y-3 text-xs">
        <div className="flex items-center gap-2">
          <Cpu className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-white">Detected Device Capabilities</h2>
        </div>

        {caps && (
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="rounded-xl bg-[#0b0e0d] p-2.5">
              <span className="text-zinc-500 block">WebCodecs API</span>
              <span className={caps.hasWebCodecs ? 'text-emerald-300 font-semibold' : 'text-amber-300 font-semibold'}>
                {caps.hasWebCodecs ? 'Supported' : 'Unavailable (WASM fallback)'}
              </span>
            </div>
            <div className="rounded-xl bg-[#0b0e0d] p-2.5">
              <span className="text-zinc-500 block">H.264 / AVC</span>
              <span className="text-zinc-200 font-medium">
                Enc: {caps.codecs.avcEncode ? 'Yes' : 'No'} • Dec: {caps.codecs.avcDecode ? 'Yes' : 'No'}
              </span>
            </div>
            <div className="rounded-xl bg-[#0b0e0d] p-2.5">
              <span className="text-zinc-500 block">HEVC / H.265</span>
              <span className="text-zinc-200 font-medium">
                Enc: {caps.codecs.hevcEncode ? 'Yes' : 'No'} • Dec: {caps.codecs.hevcDecode ? 'Yes' : 'No'}
              </span>
            </div>
            <div className="rounded-xl bg-[#0b0e0d] p-2.5">
              <span className="text-zinc-500 block">AAC / Opus Audio</span>
              <span className="text-zinc-200 font-medium">
                AAC: {caps.codecs.aacEncode ? 'Yes' : 'No'} • Opus: {caps.codecs.opusEncode ? 'Yes' : 'No'}
              </span>
            </div>
            <div className="rounded-xl bg-[#0b0e0d] p-2.5">
              <span className="text-zinc-500 block">WebP Canvas Encode</span>
              <span className="text-zinc-200 font-medium">
                {caps.supportsWebpEncode ? 'Supported' : 'Fallback to JPEG/PNG'}
              </span>
            </div>
            <div className="rounded-xl bg-[#0b0e0d] p-2.5">
              <span className="text-zinc-500 block">Web Share Files</span>
              <span className="text-zinc-200 font-medium">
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
