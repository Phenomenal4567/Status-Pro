'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
  Check,
} from 'lucide-react';
import { MediaDropzone } from '@/components/MediaDropzone';
import { ProgressPanel } from '@/components/ProgressPanel';
import { ExportActionsCard, type ExportOutputItem } from '@/components/ExportActionsCard';
import { inspectVideoMetadata, type VideoMetadata } from '@/lib/media/metadata';
import { formatBytes, formatDuration } from '@/lib/media/naming';
import {
  planVideoOptimization,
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

  const activePlan = useMemo(() => {
    if (!metadata) return null;
    const maxLongEdge =
      resolutionCap === 'preset'
        ? undefined
        : resolutionCap === 'original'
          ? null
          : Number(resolutionCap);
    const targetFps = fpsMode === 'original' ? null : Number(fpsMode);
    return planVideoOptimization({
      width: metadata.width,
      height: metadata.height,
      fps: metadata.fps,
      durationSec: metadata.durationSec,
      fileSizeBytes: metadata.size,
      bitrateBps: metadata.bitrateBps,
      videoCodec: metadata.videoCodec,
      audioCodec: metadata.audioCodec,
      hasAudio: metadata.hasAudio,
      isHdr: metadata.isHdr,
      preset,
      maxLongEdge,
      customBitrateMbps: customBitrateMode === 'custom' ? customBitrateMbps : null,
      targetFps,
      preserveAudio: metadata.hasAudio ? preserveAudio : false,
      outputFormat,
    });
  }, [
    metadata,
    preset,
    resolutionCap,
    customBitrateMode,
    customBitrateMbps,
    fpsMode,
    preserveAudio,
    outputFormat,
  ]);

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
    setStage('Inspecting device capabilities…');
    setEngineLabel('Preparing pipeline');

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
    <div className="space-y-5">
      {/* Tool Header */}
      <div className="flex items-center gap-3">
        <Link
          href="/"
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/[0.09] bg-[#141619] text-[#d1d5db] transition-colors active:bg-[#1b1e22]"
          aria-label="Back to Home"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="text-[18px] font-semibold tracking-[-0.015em] text-[#f3f4f6]">
            Video Optimizer
          </h1>
          <p className="text-[13px] text-[#9ca3af]">Prepare video for WhatsApp Status</p>
        </div>
      </div>

      {!file && (
        <MediaDropzone
          accept="video/*,.mp4,.mov,.m4v,.webm,.mkv"
          title="Select a video"
          subtitle="MP4, MOV (iPhone Camera), M4V, WebM, or MKV. Inspected and processed locally."
          buttonLabel="Choose Video"
          onFilesSelected={handleSelectFiles}
        />
      )}

      {inspecting && (
        <div className="rounded-2xl border border-white/[0.08] bg-[#141619] p-5 text-center text-[13px] text-[#9ca3af]">
          Inspecting video streams, codec, frame rate, and color space…
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-[#e05252]/30 bg-[#e05252]/10 p-3.5 text-[13px] text-[#f5b4b4]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#e05252]" />
          <p className="leading-[1.45]">{error}</p>
        </div>
      )}

      {/* Selected Video Summary (Hidden while dedicated processing view is active to keep screen focused) */}
      {file && previewUrl && !processing && !outputItem && (
        <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619]">
          <div className="flex items-center justify-between gap-3 border-b border-white/[0.07] px-4 py-3">
            <p className="truncate text-[14px] font-medium text-[#f3f4f6]">{file.name}</p>
            <button
              type="button"
              onClick={handleReset}
              className="shrink-0 text-[13px] font-medium text-[#2cc289] active:opacity-75"
            >
              Change
            </button>
          </div>

          <div className="bg-black">
            <video
              src={previewUrl}
              controls
              playsInline
              className="max-h-60 w-full object-contain"
            />
          </div>

          {metadata && (
            <div className="grid grid-cols-3 divide-x divide-white/[0.07] border-t border-white/[0.07] text-[12px]">
              <div className="px-3.5 py-2.5">
                <span className="block text-[11px] text-[#737b86]">Resolution</span>
                <span className="font-medium text-[#f3f4f6] tabular-nums">
                  {metadata.width}×{metadata.height}
                </span>
              </div>
              <div className="px-3.5 py-2.5">
                <span className="block text-[11px] text-[#737b86]">Duration</span>
                <span className="font-medium text-[#f3f4f6] tabular-nums">
                  {formatDuration(metadata.durationSec)} · {Math.round(metadata.fps)}fps
                </span>
              </div>
              <div className="px-3.5 py-2.5">
                <span className="block text-[11px] text-[#737b86]">Original Size</span>
                <span className="font-medium text-[#f3f4f6] tabular-nums">
                  {formatBytes(metadata.size)}
                </span>
              </div>
            </div>
          )}

          {metadata && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-white/[0.07] bg-[#101214] px-4 py-2 text-[11px] text-[#737b86]">
              <span>Video: {(metadata.videoCodec ?? 'Unknown').toUpperCase()}</span>
              <span>
                Audio:{' '}
                {metadata.hasAudio
                  ? `${(metadata.audioCodec ?? 'Audio').toUpperCase()}${metadata.audioChannels ? ` ${metadata.audioChannels}ch` : ''}`
                  : 'Silent'}
              </span>
              {metadata.bitrateBps ? (
                <span className="tabular-nums">
                  {(metadata.bitrateBps / 1_000_000).toFixed(1)} Mbps
                </span>
              ) : null}
            </div>
          )}

          {metadata?.isHdr && (
            <div className="border-t border-[#d99b26]/25 bg-[#d99b26]/10 p-3.5 space-y-2 text-[12px] text-[#edd08a]">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#e5b34c]" />
                <p className="leading-[1.45]">
                  <strong className="font-medium text-[#f3f4f6]">HDR video detected.</strong>{' '}
                  Browser re-encoding may convert HDR to SDR. Use{' '}
                  <strong className="font-medium text-[#f3f4f6]">Original Quality</strong> to keep
                  HDR untouched, or opt in to SDR conversion below.
                </p>
              </div>
              {preset !== 'original-quality' && (
                <label className="flex items-center gap-2.5 pt-1 text-[12px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowHdrToSdr}
                    onChange={(e) => setAllowHdrToSdr(e.target.checked)}
                    className="h-4 w-4 accent-[#159969]"
                  />
                  <span>Allow SDR conversion during re-encoding</span>
                </label>
              )}
            </div>
          )}
        </section>
      )}

      {/* Preset Selection + Progressive Disclosure Advanced Controls */}
      {file && metadata && !processing && !outputItem && (
        <>
          <section className="space-y-2">
            <h2 className="px-1 text-[12px] font-medium uppercase tracking-[0.06em] text-[#737b86]">
              Quality Preset
            </h2>
            <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619] divide-y divide-white/[0.07]">
              {PRESET_ORDER.map((id) => {
                const def = VIDEO_PRESETS[id];
                const selected = preset === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handlePresetChange(id)}
                    className={`flex w-full items-start justify-between gap-3 px-4 py-3.5 text-left transition-colors ${
                      selected ? 'bg-[#159969]/[0.09]' : 'hover:bg-[#181b1f] active:bg-[#1b1e22]'
                    }`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="text-[14px] font-medium text-[#f3f4f6]">{def.label}</span>
                        {id === 'whatsapp-optimized' && (
                          <span className="rounded-md bg-[#159969]/18 px-1.5 py-0.5 text-[10px] font-medium text-[#2cc289]">
                            Recommended
                          </span>
                        )}
                      </div>
                      <p className="text-[12px] text-[#9ca3af]">{def.tagline}</p>
                      {selected && (
                        <p className="pt-1 text-[11px] leading-[1.45] text-[#737b86]">
                          {def.tradeoffNote}
                        </p>
                      )}
                    </div>
                    <span
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                        selected
                          ? 'border-[#159969] bg-[#159969] text-white'
                          : 'border-white/[0.2] bg-transparent'
                      }`}
                    >
                      {selected && <Check className="h-3 w-3 stroke-[2.75]" />}
                    </span>
                  </button>
                );
              })}
            </div>

            {preset === 'original-quality' && (
              <label className="flex items-start gap-2.5 rounded-xl border border-white/[0.08] bg-[#141619] px-3.5 py-3 text-[12px] text-[#9ca3af] cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowOriginalFallback}
                  onChange={(e) => setAllowOriginalFallback(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[#159969]"
                />
                <span>
                  Allow high-quality re-encoding only if direct stream-copy is incompatible with the
                  container.
                </span>
              </label>
            )}
          </section>

          {/* Output Estimate & Route Summary */}
          {activePlan && (
            <section className="rounded-2xl border border-white/[0.08] bg-[#141619] px-4 py-3 space-y-1">
              <div className="flex items-center justify-between text-[13px]">
                <span className="text-[#9ca3af]">Estimated Output</span>
                <span className="font-medium text-[#f3f4f6] tabular-nums">
                  {activePlan.targetWidth}×{activePlan.targetHeight}
                  {activePlan.estimatedOutputBytes
                    ? ` · ~${formatBytes(activePlan.estimatedOutputBytes)}`
                    : ''}
                </span>
              </div>
              <p className="text-[12px] text-[#737b86]">{activePlan.routeSummary}</p>
            </section>
          )}

          {/* Progressive Disclosure: Advanced Settings */}
          <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619]">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="flex min-h-[48px] w-full items-center justify-between px-4 py-3 text-[14px] font-medium text-[#d1d5db] active:bg-white/[0.03]"
            >
              <span className="inline-flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-[#9ca3af]" />
                Advanced Settings
              </span>
              {showAdvanced ? (
                <ChevronUp className="h-4 w-4 text-[#737b86]" />
              ) : (
                <ChevronDown className="h-4 w-4 text-[#737b86]" />
              )}
            </button>

            {showAdvanced && (
              <div className="border-t border-white/[0.07] p-4 space-y-4 text-[13px]">
                <div className="space-y-1.5">
                  <label className="block text-[12px] font-medium text-[#9ca3af]">
                    Resolution Cap (never upscales)
                  </label>
                  <select
                    value={resolutionCap}
                    onChange={(e) =>
                      setResolutionCap(
                        e.target.value as 'preset' | 'original' | '2160' | '1080' | '720',
                      )
                    }
                    className="min-h-[44px] w-full rounded-xl border border-white/[0.1] bg-[#101214] px-3 text-[14px] text-[#f3f4f6]"
                  >
                    <option value="preset">
                      Preset default (
                      {activePresetDef.maxLongEdge ? `Up to ${activePresetDef.maxLongEdge}px` : 'Original'})
                    </option>
                    <option value="original">
                      Keep Original ({metadata.width}×{metadata.height})
                    </option>
                    <option value="2160">Up to 4K (2160p)</option>
                    <option value="1080">Up to 1080p</option>
                    <option value="720">Up to 720p</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[12px] font-medium text-[#9ca3af]">Frame Rate</label>
                  <select
                    value={fpsMode}
                    onChange={(e) =>
                      setFpsMode(e.target.value as 'original' | '60' | '30' | '24')
                    }
                    className="min-h-[44px] w-full rounded-xl border border-white/[0.1] bg-[#101214] px-3 text-[14px] text-[#f3f4f6]"
                  >
                    <option value="original">Preserve Original ({metadata.fps} fps)</option>
                    <option value="60">60 fps</option>
                    <option value="30">30 fps</option>
                    <option value="24">24 fps</option>
                  </select>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-medium text-[#9ca3af]">Video Bitrate</span>
                    <button
                      type="button"
                      onClick={() =>
                        setCustomBitrateMode((m) => (m === 'auto' ? 'custom' : 'auto'))
                      }
                      className="text-[12px] font-medium text-[#2cc289]"
                    >
                      {customBitrateMode === 'auto' ? 'Set Custom' : 'Use Auto'}
                    </button>
                  </div>
                  {customBitrateMode === 'custom' ? (
                    <div className="space-y-1">
                      <div className="flex justify-between text-[12px] text-[#9ca3af]">
                        <span>Target</span>
                        <span className="font-medium text-[#f3f4f6] tabular-nums">
                          {customBitrateMbps} Mbps
                        </span>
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
                    <p className="text-[12px] text-[#737b86]">
                      Scaled automatically to target resolution and frame rate.
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-[12px] font-medium text-[#9ca3af]">Format</label>
                    <select
                      value={outputFormat}
                      onChange={(e) => setOutputFormat(e.target.value as VideoOutputFormat)}
                      className="min-h-[44px] w-full rounded-xl border border-white/[0.1] bg-[#101214] px-3 text-[14px] text-[#f3f4f6]"
                    >
                      <option value="mp4">MP4</option>
                      <option value="mov">MOV</option>
                      <option value="webm">WebM</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[12px] font-medium text-[#9ca3af]">Quality</label>
                    <select
                      value={encodingQuality}
                      onChange={(e) =>
                        setEncodingQuality(e.target.value as EncodingQualityLevel)
                      }
                      className="min-h-[44px] w-full rounded-xl border border-white/[0.1] bg-[#101214] px-3 text-[14px] text-[#f3f4f6]"
                    >
                      <option value="high">High</option>
                      <option value="balanced">Balanced</option>
                      <option value="compact">Compact</option>
                    </select>
                  </div>
                </div>

                {metadata.hasAudio && (
                  <div className="flex items-center justify-between border-t border-white/[0.07] pt-3">
                    <div>
                      <span className="block text-[13px] font-medium text-[#f3f4f6]">
                        Preserve Audio
                      </span>
                      <span className="text-[11px] text-[#737b86]">
                        Stream-copied without re-encoding when compatible
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={preserveAudio}
                      onClick={() => setPreserveAudio((v) => !v)}
                      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                        preserveAudio ? 'bg-[#159969]' : 'bg-[#2a2e35]'
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${
                          preserveAudio ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>

          <button
            type="button"
            onClick={handleStartOptimize}
            className="flex min-h-[50px] w-full items-center justify-center rounded-xl bg-[#159969] px-5 text-[15px] font-medium text-white transition-colors hover:bg-[#18ad77] active:bg-[#12855b]"
          >
            {activePlan?.preferStreamCopy
              ? `Remux Video (${activePresetDef.label})`
              : `Optimize Video (${activePresetDef.label})`}
          </button>
        </>
      )}

      {/* Focused, Reassuring Processing View */}
      {processing && file && metadata && (
        <ProgressPanel
          progress={progress}
          stage={stage}
          engineLabel={engineLabel}
          summary={{
            filename: file.name,
            resolution: `${metadata.width}×${metadata.height}`,
            targetResolution: activePlan
              ? `${activePlan.targetWidth}×${activePlan.targetHeight}`
              : undefined,
            durationSec: metadata.durationSec,
            originalSize: metadata.size,
            presetLabel: activePresetDef.label,
            estimatedOutputBytes: activePlan?.estimatedOutputBytes ?? null,
          }}
          detail="Keep StatusPro open on screen while your device finishes processing."
          onCancel={handleCancel}
          cancelling={cancelling}
        />
      )}

      {outputItem && (
        <ExportActionsCard
          outputs={[outputItem]}
          title="Video Ready"
          onReset={handleReset}
        />
      )}
    </div>
  );
}
