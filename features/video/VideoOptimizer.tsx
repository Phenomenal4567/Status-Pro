'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Film,
  Sliders,
  AlertTriangle,
  Volume2,
  VolumeX,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Info,
} from 'lucide-react';
import { MediaDropzone } from '@/components/MediaDropzone';
import { ProgressPanel } from '@/components/ProgressPanel';
import { ExportActionsCard, type ExportOutputItem } from '@/components/ExportActionsCard';
import { inspectVideoMetadata, type VideoMetadata } from '@/lib/media/metadata';
import { formatBytes, formatDuration } from '@/lib/media/naming';
import {
  VIDEO_PRESETS,
  type EncodingQualityLevel,
  type VideoOutputFormat,
  type VideoPresetId,
} from '@/lib/media/presets';
import { processVideoOptimize } from '@/lib/media/processor';
import { normalizeMediaError } from '@/lib/media/errors';
import { getUserSettings, recordExport } from '@/lib/storage/db';

const PRESET_ORDER: VideoPresetId[] = [
  'whatsapp-optimized',
  'maximum-quality',
  'original-quality',
  'smallest-file',
];

export function VideoOptimizer() {
  const [file, setFile] = useState<File | null>(null);
  const [metadata, setMetadata] = useState<VideoMetadata | null>(null);
  const [inspecting, setInspecting] = useState(false);

  const [preset, setPreset] = useState<VideoPresetId>('whatsapp-optimized');
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Advanced overrides
  const [resolutionCap, setResolutionCap] = useState<'preset' | 'original' | '2160' | '1080' | '720'>('preset');
  const [customBitrateMode, setCustomBitrateMode] = useState<'auto' | 'custom'>('auto');
  const [customBitrateMbps, setCustomBitrateMbps] = useState<number>(8);
  const [fpsMode, setFpsMode] = useState<'original' | '60' | '30' | '24'>('original');
  const [preserveAudio, setPreserveAudio] = useState(true);
  const [outputFormat, setOutputFormat] = useState<VideoOutputFormat>('mp4');
  const [encodingQuality, setEncodingQuality] = useState<EncodingQualityLevel>('balanced');
  const [allowHdrToSdr, setAllowHdrToSdr] = useState(false);
  const [allowOriginalFallback, setAllowOriginalFallback] = useState(false);

  // Processing state
  const [processing, setProcessing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState('');
  const [engineLabel, setEngineLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [outputItem, setOutputItem] = useState<ExportOutputItem | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    getUserSettings()
      .then((s) => {
        setPreset(s.defaultVideoPreset);
        setEncodingQuality(VIDEO_PRESETS[s.defaultVideoPreset].encodingQuality);
      })
      .catch(() => {});
  }, []);

  const previewUrl = useMemo(() => {
    if (!file) return null;
    return URL.createObjectURL(file);
  }, [file]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleSelectFiles = async (files: File[]) => {
    const selected = files[0];
    if (!selected) return;
    setError(null);
    setOutputItem(null);
    setFile(selected);
    setMetadata(null);
    setInspecting(true);
    setAllowHdrToSdr(false);

    try {
      const meta = await inspectVideoMetadata(selected);
      setMetadata(meta);
      setPreserveAudio(meta.hasAudio);
    } catch (err) {
      const norm = normalizeMediaError(err, 'CORRUPTED_MEDIA');
      setError(norm.userMessage);
    } finally {
      setInspecting(false);
    }
  };

  const handlePresetChange = (next: VideoPresetId) => {
    setPreset(next);
    setEncodingQuality(VIDEO_PRESETS[next].encodingQuality);
    setResolutionCap('preset');
    setCustomBitrateMode('auto');
  };

  const handleStartOptimize = async () => {
    if (!file || !metadata) return;
    setError(null);
    setOutputItem(null);
    setProcessing(true);
    setCancelling(false);
    setProgress(0.02);
    setStage('Preparing local video pipeline…');
    setEngineLabel('Detecting capabilities');

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const maxLongEdge =
        resolutionCap === 'preset'
          ? undefined
          : resolutionCap === 'original'
            ? null
            : Number(resolutionCap);

      const targetFps = fpsMode === 'original' ? null : Number(fpsMode);

      const res = await processVideoOptimize({
        file,
        metadata,
        preset,
        maxLongEdge,
        customBitrateMbps: customBitrateMode === 'custom' ? customBitrateMbps : null,
        targetFps,
        preserveAudio: metadata.hasAudio ? preserveAudio : false,
        outputFormat,
        encodingQuality,
        allowHdrToSdrFallback: allowHdrToSdr,
        allowFallbackFromOriginal: allowOriginalFallback,
        signal: controller.signal,
        onProgress: (p, st, eng) => {
          setProgress(p);
          setStage(st);
          setEngineLabel(eng);
        },
      });

      const noteText = res.notes.join(' ');
      await recordExport({
        tool: 'video',
        originalName: file.name,
        outputName: res.filename,
        mimeType: res.mimeType,
        originalSize: res.originalSize,
        outputSize: res.outputSize,
        width: res.width,
        height: res.height,
        durationSec: res.durationSec,
        engineUsed: res.engineUsed,
        presetOrMode: VIDEO_PRESETS[preset].label,
        notes: noteText,
        blob: res.blob,
      }).catch(() => {});

      setOutputItem({
        blob: res.blob,
        filename: res.filename,
        mimeType: res.mimeType,
        originalSize: res.originalSize,
        width: res.width,
        height: res.height,
        durationSec: res.durationSec,
        engineUsed: res.engineUsed,
        notes: noteText,
      });
    } catch (err) {
      const norm = normalizeMediaError(err, 'EXPORT_FAILED');
      setError(norm.userMessage);
    } finally {
      abortRef.current = null;
      setProcessing(false);
      setCancelling(false);
    }
  };

  const handleCancel = () => {
    setCancelling(true);
    abortRef.current?.abort();
  };

  const handleReset = () => {
    abortRef.current?.abort();
    setFile(null);
    setMetadata(null);
    setOutputItem(null);
    setError(null);
    setProgress(0);
  };

  const activePresetDef = VIDEO_PRESETS[preset];

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Link
          href="/"
          className="flex h-10 w-10 items-center justify-center rounded-2xl border border-white/[0.08] bg-[#131817] text-zinc-200 active:scale-95"
          aria-label="Back to Home"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-white">Video Optimizer</h1>
          <p className="text-xs text-zinc-400">
            High-clarity local video encoding for WhatsApp Status
          </p>
        </div>
      </div>

      {!file && (
        <MediaDropzone
          accept="video/*,.mp4,.mov,.m4v,.webm,.mkv"
          title="Select a video from Photos or Files"
          subtitle="Supports MP4, MOV (iPhone Camera), M4V, WebM, and MKV. Metadata is inspected locally with zero uploads."
          buttonLabel="Pick Video"
          onFilesSelected={handleSelectFiles}
        />
      )}

      {inspecting && (
        <div className="rounded-3xl border border-white/[0.08] bg-[#131817] p-5 text-center text-xs text-zinc-300">
          Inspecting container, codecs, resolution, frame rate, and color space…
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-red-400/25 bg-red-500/10 p-3.5 text-xs text-red-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <div className="space-y-1">
            <p className="font-medium text-red-100">Processing Notice</p>
            <p className="leading-relaxed text-red-200/90">{error}</p>
          </div>
        </div>
      )}

      {file && previewUrl && (
        <section className="rounded-3xl border border-white/[0.08] bg-[#131817] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Film className="h-4 w-4 shrink-0 text-emerald-400" />
              <p className="truncate text-sm font-medium text-white">{file.name}</p>
            </div>
            <button
              type="button"
              onClick={handleReset}
              disabled={processing}
              className="shrink-0 rounded-xl border border-white/10 px-2.5 py-1 text-[11px] font-medium text-zinc-300 disabled:opacity-50"
            >
              Change
            </button>
          </div>

          <video
            src={previewUrl}
            controls
            playsInline
            className="max-h-64 w-full rounded-2xl bg-black object-contain"
          />

          {metadata && (
            <div className="grid grid-cols-3 gap-2 text-[11px]">
              <div className="rounded-2xl bg-white/[0.03] p-2.5">
                <span className="block text-zinc-500">Resolution</span>
                <span className="font-semibold text-zinc-100">
                  {metadata.width}×{metadata.height}
                </span>
              </div>
              <div className="rounded-2xl bg-white/[0.03] p-2.5">
                <span className="block text-zinc-500">Duration</span>
                <span className="font-semibold text-zinc-100">
                  {formatDuration(metadata.durationSec)}
                </span>
              </div>
              <div className="rounded-2xl bg-white/[0.03] p-2.5">
                <span className="block text-zinc-500">File Size</span>
                <span className="font-semibold text-zinc-100">{formatBytes(metadata.size)}</span>
              </div>
              <div className="rounded-2xl bg-white/[0.03] p-2.5">
                <span className="block text-zinc-500">Frame Rate</span>
                <span className="font-semibold text-zinc-100">
                  {metadata.fps} fps{metadata.fpsIsConstant ? '' : ' (VFR)'}
                </span>
              </div>
              <div className="rounded-2xl bg-white/[0.03] p-2.5">
                <span className="block text-zinc-500">Video Codec</span>
                <span className="font-semibold uppercase text-zinc-100">
                  {metadata.videoCodec ?? 'Unknown'}
                </span>
              </div>
              <div className="rounded-2xl bg-white/[0.03] p-2.5">
                <span className="block text-zinc-500">Audio</span>
                <span className="font-semibold uppercase text-zinc-100">
                  {metadata.hasAudio
                    ? `${metadata.audioCodec ?? 'Audio'}${metadata.audioChannels ? ` (${metadata.audioChannels}ch)` : ''}`
                    : 'Silent'}
                </span>
              </div>
            </div>
          )}

          {metadata?.isHdr && (
            <div className="rounded-2xl border border-amber-400/25 bg-amber-500/10 p-3 space-y-2 text-xs text-amber-100">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                <p className="leading-relaxed">
                  <strong>HDR / Wide-Gamut Video Detected.</strong> Browser re-encoding may not
                  preserve Dolby Vision / HDR10 metadata. Use <strong>Original Quality</strong> to
                  remux without touching HDR, or explicitly opt in to SDR conversion below.
                </p>
              </div>
              {preset !== 'original-quality' && (
                <label className="flex items-center gap-2.5 pt-1 text-[11px] text-amber-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowHdrToSdr}
                    onChange={(e) => setAllowHdrToSdr(e.target.checked)}
                    className="h-4 w-4 accent-emerald-500"
                  />
                  <span>Allow explicit SDR conversion during re-encoding</span>
                </label>
              )}
            </div>
          )}
        </section>
      )}

      {file && metadata && !processing && !outputItem && (
        <>
          <section className="space-y-2.5">
            <h2 className="px-1 text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Quality Preset
            </h2>
            <div className="grid grid-cols-1 gap-2">
              {PRESET_ORDER.map((id) => {
                const def = VIDEO_PRESETS[id];
                const selected = preset === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handlePresetChange(id)}
                    className={`w-full rounded-2xl border p-3.5 text-left transition-colors active:scale-[0.99] ${
                      selected
                        ? 'border-emerald-400/50 bg-emerald-500/[0.09]'
                        : 'border-white/[0.08] bg-[#131817] hover:bg-[#171d1c]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-white">{def.label}</span>
                      {id === 'whatsapp-optimized' && (
                        <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                          Recommended
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-zinc-300">{def.tagline}</p>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">
                      {def.tradeoffNote}
                    </p>
                  </button>
                );
              })}
            </div>

            {preset === 'original-quality' && (
              <label className="flex items-start gap-2.5 rounded-2xl border border-white/[0.07] bg-[#131817] p-3 text-xs text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowOriginalFallback}
                  onChange={(e) => setAllowOriginalFallback(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-emerald-500"
                />
                <span>
                  Allow automatic high-quality re-encoding only if direct stream-copy is incompatible
                  with the target container (otherwise report incompatibility clearly).
                </span>
              </label>
            )}
          </section>

          <section className="rounded-3xl border border-white/[0.08] bg-[#131817] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="flex w-full items-center justify-between px-4 py-3.5 text-sm font-medium text-white"
            >
              <span className="inline-flex items-center gap-2">
                <Sliders className="h-4 w-4 text-emerald-400" />
                Advanced Encoding Settings
              </span>
              {showAdvanced ? (
                <ChevronUp className="h-4 w-4 text-zinc-400" />
              ) : (
                <ChevronDown className="h-4 w-4 text-zinc-400" />
              )}
            </button>

            {showAdvanced && (
              <div className="border-t border-white/[0.06] p-4 space-y-4 text-xs">
                <div className="space-y-1.5">
                  <label className="block font-medium text-zinc-300">
                    Resolution Cap (never upscales)
                  </label>
                  <select
                    value={resolutionCap}
                    onChange={(e) =>
                      setResolutionCap(
                        e.target.value as 'preset' | 'original' | '2160' | '1080' | '720',
                      )
                    }
                    className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0b0e0d] px-3 text-sm text-white"
                  >
                    <option value="preset">
                      Preset default ({activePresetDef.maxLongEdge ? `Up to ${activePresetDef.maxLongEdge}px` : 'Original'})
                    </option>
                    <option value="original">Keep Original ({metadata.width}×{metadata.height})</option>
                    <option value="2160">Up to 4K (2160p)</option>
                    <option value="1080">Up to 1080p</option>
                    <option value="720">Up to 720p</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block font-medium text-zinc-300">Frame Rate</label>
                  <select
                    value={fpsMode}
                    onChange={(e) =>
                      setFpsMode(e.target.value as 'original' | '60' | '30' | '24')
                    }
                    className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0b0e0d] px-3 text-sm text-white"
                  >
                    <option value="original">Preserve Original ({metadata.fps} fps)</option>
                    <option value="60">60 fps</option>
                    <option value="30">30 fps</option>
                    <option value="24">24 fps</option>
                  </select>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-zinc-300">Video Bitrate Target</span>
                    <button
                      type="button"
                      onClick={() =>
                        setCustomBitrateMode((m) => (m === 'auto' ? 'custom' : 'auto'))
                      }
                      className="text-[11px] font-medium text-emerald-400"
                    >
                      {customBitrateMode === 'auto' ? 'Switch to Custom' : 'Use Auto'}
                    </button>
                  </div>
                  {customBitrateMode === 'custom' ? (
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] text-zinc-400">
                        <span>Target Bitrate</span>
                        <span className="font-mono text-emerald-300">{customBitrateMbps} Mbps</span>
                      </div>
                      <input
                        type="range"
                        min={2}
                        max={25}
                        step={0.5}
                        value={customBitrateMbps}
                        onChange={(e) => setCustomBitrateMbps(Number(e.target.value))}
                        className="w-full"
                      />
                    </div>
                  ) : (
                    <p className="text-[11px] text-zinc-400">
                      Automatically scaled to your video resolution and frame rate.
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block font-medium text-zinc-300">Output Format</label>
                    <select
                      value={outputFormat}
                      onChange={(e) => setOutputFormat(e.target.value as VideoOutputFormat)}
                      className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0b0e0d] px-3 text-sm text-white"
                    >
                      <option value="mp4">MP4 (Recommended)</option>
                      <option value="mov">MOV (QuickTime)</option>
                      <option value="webm">WebM</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block font-medium text-zinc-300">Encoding Quality</label>
                    <select
                      value={encodingQuality}
                      onChange={(e) =>
                        setEncodingQuality(e.target.value as EncodingQualityLevel)
                      }
                      className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0b0e0d] px-3 text-sm text-white"
                    >
                      <option value="high">High</option>
                      <option value="balanced">Balanced</option>
                      <option value="compact">Compact</option>
                    </select>
                  </div>
                </div>

                {metadata.hasAudio && (
                  <button
                    type="button"
                    onClick={() => setPreserveAudio((v) => !v)}
                    className="flex min-h-[44px] w-full items-center justify-between rounded-xl border border-white/10 bg-[#0b0e0d] px-3.5 text-xs font-medium text-zinc-200"
                  >
                    <span className="inline-flex items-center gap-2">
                      {preserveAudio ? (
                        <Volume2 className="h-4 w-4 text-emerald-400" />
                      ) : (
                        <VolumeX className="h-4 w-4 text-zinc-500" />
                      )}
                      Preserve Audio Track
                    </span>
                    <span className={preserveAudio ? 'text-emerald-400' : 'text-zinc-500'}>
                      {preserveAudio ? 'On' : 'Muted'}
                    </span>
                  </button>
                )}

                <p className="flex items-start gap-2 rounded-xl bg-white/[0.03] p-2.5 text-[11px] text-zinc-400">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    StatusPro never silently lowers your resolution or drops audio. Any fallback
                    engine used will be shown clearly in the export summary.
                  </span>
                </p>
              </div>
            )}
          </section>

          <button
            type="button"
            onClick={handleStartOptimize}
            className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500 px-5 py-3.5 text-sm font-semibold text-zinc-950 transition-transform hover:bg-emerald-400 active:scale-[0.98]"
          >
            <Sparkles className="h-4 w-4" />
            Optimize Video ({activePresetDef.label})
          </button>
        </>
      )}

      {processing && (
        <ProgressPanel
          progress={progress}
          stage={stage}
          engineLabel={engineLabel}
          detail="Keep StatusPro open on screen while iOS processes your video locally."
          onCancel={handleCancel}
          cancelling={cancelling}
        />
      )}

      {outputItem && (
        <ExportActionsCard
          outputs={[outputItem]}
          title="Optimized Video Ready"
          onReset={handleReset}
        />
      )}
    </div>
  );
}
