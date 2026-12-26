'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  RotateCw,
  Crop,
  AlertTriangle,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { MediaDropzone } from '@/components/MediaDropzone';
import { ProgressPanel } from '@/components/ProgressPanel';
import { ExportActionsCard, type ExportOutputItem } from '@/components/ExportActionsCard';
import { inspectVideoMetadata, type VideoMetadata } from '@/lib/media/metadata';
import { formatBytes, formatDuration } from '@/lib/media/naming';
import {
  calculateAspectCropRect,
  ensureEvenDimension,
  getRotatedDimensions,
  type AspectRatioPreset,
  type CropRect,
  type RotationDegrees,
  type VideoOutputFormat,
} from '@/lib/media/presets';
import { processVideoEdit } from '@/lib/media/processor';
import { normalizeMediaError } from '@/lib/media/errors';
import { recordExport } from '@/lib/storage/db';

const ASPECT_OPTIONS: Array<{ id: AspectRatioPreset; label: string; sub: string }> = [
  { id: '9:16', label: '9:16', sub: 'Status Vertical' },
  { id: '1:1', label: '1:1', sub: 'Square' },
  { id: '16:9', label: '16:9', sub: 'Landscape' },
  { id: 'original', label: 'Original', sub: 'Native Ratio' },
];

export function VideoEditor() {
  const [file, setFile] = useState<File | null>(null);
  const [metadata, setMetadata] = useState<VideoMetadata | null>(null);
  const [inspecting, setInspecting] = useState(false);

  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);
  const [rotate, setRotate] = useState<RotationDegrees>(0);
  const [aspectRatio, setAspectRatio] = useState<AspectRatioPreset>('9:16');
  const [zoomPct, setZoomPct] = useState(100); // 100% to 200%
  const [panX, setPanX] = useState(0); // -100 to 100 (%)
  const [panY, setPanY] = useState(0); // -100 to 100 (%)
  const [maxLongEdge, setMaxLongEdge] = useState<'original' | '1920' | '1280'>('1920');
  const [preserveAudio, setPreserveAudio] = useState(true);
  const [outputFormat, setOutputFormat] = useState<VideoOutputFormat>('mp4');
  const [allowHdrToSdr, setAllowHdrToSdr] = useState(false);

  const [processing, setProcessing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState('');
  const [engineLabel, setEngineLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [outputItem, setOutputItem] = useState<ExportOutputItem | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const previewUrl = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const rotatedDims = useMemo(() => {
    if (!metadata) return null;
    return getRotatedDimensions(metadata.width, metadata.height, rotate);
  }, [metadata, rotate]);

  // Exact crop rectangle computed in post-rotation source coordinates (used for BOTH preview AND export!)
  const effectiveCrop: CropRect | null = useMemo(() => {
    if (!rotatedDims) return null;
    const base = calculateAspectCropRect(rotatedDims.width, rotatedDims.height, aspectRatio);
    const zoomFactor = Math.max(1, Math.min(2, zoomPct / 100));
    const zoomedW = ensureEvenDimension(base.width / zoomFactor);
    const zoomedH = ensureEvenDimension(base.height / zoomFactor);

    const maxShiftX = Math.max(0, rotatedDims.width - zoomedW);
    const maxShiftY = Math.max(0, rotatedDims.height - zoomedH);

    const normX = (panX + 100) / 200; // 0..1
    const normY = (panY + 100) / 200; // 0..1

    const x = Math.max(0, Math.min(maxShiftX, Math.round(maxShiftX * normX)));
    const y = Math.max(0, Math.min(maxShiftY, Math.round(maxShiftY * normY)));

    return { x, y, width: zoomedW, height: zoomedH };
  }, [rotatedDims, aspectRatio, zoomPct, panX, panY]);

  const handleSelectFiles = async (files: File[]) => {
    const selected = files[0];
    if (!selected) return;
    setError(null);
    setOutputItem(null);
    setFile(selected);
    setMetadata(null);
    setInspecting(true);
    setRotate(0);
    setZoomPct(100);
    setPanX(0);
    setPanY(0);
    setAllowHdrToSdr(false);

    try {
      const meta = await inspectVideoMetadata(selected);
      setMetadata(meta);
      setTrimStart(0);
      setTrimEnd(Number(meta.durationSec.toFixed(1)));
      setPreserveAudio(meta.hasAudio);
      // Default to original aspect if already vertical/square, else 9:16 for Status
      setAspectRatio(meta.height > meta.width ? 'original' : '9:16');
    } catch (err) {
      const norm = normalizeMediaError(err, 'CORRUPTED_MEDIA');
      setError(norm.userMessage);
    } finally {
      setInspecting(false);
    }
  };

  const handleRotate90 = () => {
    setRotate((r) => (((r + 90) % 360) as RotationDegrees));
    setPanX(0);
    setPanY(0);
  };

  const handleTrimStartChange = (val: number) => {
    setTrimStart(val);
    if (videoRef.current) {
      videoRef.current.currentTime = val;
    }
  };

  const handleExport = async () => {
    if (!file || !metadata || !effectiveCrop) return;
    setError(null);
    setOutputItem(null);
    setProcessing(true);
    setCancelling(false);
    setProgress(0.03);
    setStage('Rendering edited composition locally…');
    setEngineLabel('Detecting capabilities');

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await processVideoEdit({
        file,
        metadata,
        trimStartSec: trimStart,
        trimEndSec: trimEnd,
        rotate,
        aspectRatio,
        customCrop: effectiveCrop,
        maxLongEdge: maxLongEdge === 'original' ? null : Number(maxLongEdge),
        preserveAudio: metadata.hasAudio ? preserveAudio : false,
        outputFormat,
        allowHdrToSdrFallback: allowHdrToSdr,
        signal: controller.signal,
        onProgress: (p, st, eng) => {
          setProgress(p);
          setStage(st);
          setEngineLabel(eng);
        },
      });

      const noteText = res.notes.join(' ');
      await recordExport({
        tool: 'editor',
        originalName: file.name,
        outputName: res.filename,
        mimeType: res.mimeType,
        originalSize: res.originalSize,
        outputSize: res.outputSize,
        width: res.width,
        height: res.height,
        durationSec: res.durationSec,
        engineUsed: res.engineUsed,
        presetOrMode: `Edited ${aspectRatio} (${rotate}°)`,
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

  const handleReset = () => {
    abortRef.current?.abort();
    setFile(null);
    setMetadata(null);
    setOutputItem(null);
    setError(null);
  };

  // Compute CSS preview aspect ratio & transform matching exactCrop
  const previewAspectCss = useMemo(() => {
    if (!effectiveCrop) return '9 / 16';
    return `${effectiveCrop.width} / ${effectiveCrop.height}`;
  }, [effectiveCrop]);

  const previewTransformStyle = useMemo<React.CSSProperties>(() => {
    if (!rotatedDims || !effectiveCrop) return {};
    const scaleX = rotatedDims.width / effectiveCrop.width;
    const scaleY = rotatedDims.height / effectiveCrop.height;
    const scale = Math.max(scaleX, scaleY);
    // Center offset in percentage of rotated frame
    const cropCenterX = effectiveCrop.x + effectiveCrop.width / 2;
    const cropCenterY = effectiveCrop.y + effectiveCrop.height / 2;
    const shiftXPct = ((rotatedDims.width / 2 - cropCenterX) / rotatedDims.width) * 100;
    const shiftYPct = ((rotatedDims.height / 2 - cropCenterY) / rotatedDims.height) * 100;

    return {
      transform: `scale(${scale.toFixed(4)}) translate(${shiftXPct.toFixed(2)}%, ${shiftYPct.toFixed(2)}%) rotate(${rotate}deg)`,
      transformOrigin: 'center center',
    };
  }, [rotatedDims, effectiveCrop, rotate]);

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
          <h1 className="text-lg font-semibold tracking-tight text-white">Video Editor</h1>
          <p className="text-xs text-zinc-400">
            Trim, crop, rotate &amp; frame cleanly to 9:16, 1:1, or 16:9
          </p>
        </div>
      </div>

      {!file && (
        <MediaDropzone
          accept="video/*,.mp4,.mov,.m4v,.webm,.mkv"
          title="Select a video to edit"
          subtitle="Live framing preview matches your exported composition with orientation baked and no unintended black bars."
          buttonLabel="Pick Video"
          onFilesSelected={handleSelectFiles}
        />
      )}

      {inspecting && (
        <div className="rounded-2xl border border-white/[0.08] bg-[#131817] p-4 text-center text-xs text-zinc-300">
          Reading video dimensions, rotation, and duration…
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-red-400/25 bg-red-500/10 p-3.5 text-xs text-red-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <p className="leading-relaxed">{error}</p>
        </div>
      )}

      {file && metadata && previewUrl && (
        <section className="rounded-3xl border border-white/[0.08] bg-[#131817] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="truncate font-medium text-white">{file.name}</span>
            <button
              type="button"
              disabled={processing}
              onClick={handleReset}
              className="rounded-xl border border-white/10 px-2.5 py-1 text-[11px] font-medium text-zinc-300"
            >
              Change
            </button>
          </div>

          {/* Exact WYSIWYG Composition Viewport */}
          <div className="flex justify-center rounded-2xl bg-[#070909] p-3">
            <div
              className="relative max-h-[340px] w-full max-w-[260px] overflow-hidden rounded-xl bg-black ring-1 ring-emerald-400/35"
              style={{ aspectRatio: previewAspectCss }}
            >
              <video
                ref={videoRef}
                src={previewUrl}
                controls
                playsInline
                onTimeUpdate={(e) => {
                  const v = e.currentTarget;
                  if (v.currentTime < trimStart || v.currentTime > trimEnd) {
                    v.currentTime = trimStart;
                  }
                }}
                style={previewTransformStyle}
                className="h-full w-full object-contain"
              />
            </div>
          </div>

          {effectiveCrop && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
              <span>
                Export crop: <strong className="text-zinc-200">{effectiveCrop.width}×{effectiveCrop.height}</strong>
              </span>
              <span>
                Trimmed: <strong className="text-emerald-300">{formatDuration(Math.max(0, trimEnd - trimStart))}</strong>
              </span>
              <span>{formatBytes(metadata.size)}</span>
            </div>
          )}
        </section>
      )}

      {file && metadata && !processing && !outputItem && (
        <>
          <section className="rounded-3xl border border-white/[0.08] bg-[#131817] p-4 space-y-4 text-xs">
            {/* Aspect ratio */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                  <Crop className="h-4 w-4 text-emerald-400" />
                  Aspect Ratio
                </span>
                <button
                  type="button"
                  onClick={handleRotate90}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#0b0e0d] px-3 py-1.5 text-[11px] font-medium text-emerald-300 active:scale-95"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  Rotate ({rotate}°)
                </button>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {ASPECT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setAspectRatio(opt.id);
                      setPanX(0);
                      setPanY(0);
                    }}
                    className={`rounded-2xl border px-2 py-2.5 text-center ${
                      aspectRatio === opt.id
                        ? 'border-emerald-400/50 bg-emerald-500/12 text-white'
                        : 'border-white/[0.08] bg-[#0b0e0d] text-zinc-300'
                    }`}
                  >
                    <span className="block text-xs font-semibold">{opt.label}</span>
                    <span className="block text-[9px] text-zinc-400">{opt.sub}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Crop Zoom & Pan */}
            <div className="space-y-2.5 border-t border-white/[0.06] pt-3">
              <div className="space-y-1">
                <div className="flex justify-between">
                  <label className="font-medium text-zinc-300">Crop Zoom</label>
                  <span className="font-mono text-emerald-300">{zoomPct}%</span>
                </div>
                <input
                  type="range"
                  min={100}
                  max={200}
                  step={2}
                  value={zoomPct}
                  onChange={(e) => setZoomPct(Number(e.target.value))}
                  className="w-full"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-zinc-400">Horizontal Pan</span>
                    <span className="font-mono text-zinc-200">{panX}%</span>
                  </div>
                  <input
                    type="range"
                    min={-100}
                    max={100}
                    value={panX}
                    onChange={(e) => setPanX(Number(e.target.value))}
                    className="w-full"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-zinc-400">Vertical Pan</span>
                    <span className="font-mono text-zinc-200">{panY}%</span>
                  </div>
                  <input
                    type="range"
                    min={-100}
                    max={100}
                    value={panY}
                    onChange={(e) => setPanY(Number(e.target.value))}
                    className="w-full"
                  />
                </div>
              </div>
            </div>

            {/* Trim */}
            <div className="grid grid-cols-2 gap-3 border-t border-white/[0.06] pt-3">
              <div className="space-y-1">
                <div className="flex justify-between">
                  <label className="font-medium text-zinc-300">Trim Start</label>
                  <span className="font-mono text-emerald-300">{trimStart.toFixed(1)}s</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0.2, trimEnd - 0.2)}
                  step={0.1}
                  value={trimStart}
                  onChange={(e) => handleTrimStartChange(Number(e.target.value))}
                  className="w-full"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between">
                  <label className="font-medium text-zinc-300">Trim End</label>
                  <span className="font-mono text-emerald-300">{trimEnd.toFixed(1)}s</span>
                </div>
                <input
                  type="range"
                  min={Math.min(metadata.durationSec, trimStart + 0.2)}
                  max={metadata.durationSec}
                  step={0.1}
                  value={trimEnd}
                  onChange={(e) => setTrimEnd(Number(e.target.value))}
                  className="w-full"
                />
              </div>
            </div>

            {/* Export Resolution & Audio */}
            <div className="grid grid-cols-3 gap-2 border-t border-white/[0.06] pt-3">
              <select
                value={maxLongEdge}
                onChange={(e) =>
                  setMaxLongEdge(e.target.value as 'original' | '1920' | '1280')
                }
                aria-label="Export resolution cap"
                className="min-h-[42px] rounded-xl border border-white/10 bg-[#0b0e0d] px-2.5 text-xs text-white"
              >
                <option value="1920">Up to 1080p</option>
                <option value="original">Native Res</option>
                <option value="1280">Up to 720p</option>
              </select>

              <select
                value={outputFormat}
                onChange={(e) => setOutputFormat(e.target.value as VideoOutputFormat)}
                aria-label="Output format"
                className="min-h-[42px] rounded-xl border border-white/10 bg-[#0b0e0d] px-2.5 text-xs text-white"
              >
                <option value="mp4">MP4</option>
                <option value="mov">MOV</option>
              </select>

              {metadata.hasAudio ? (
                <button
                  type="button"
                  onClick={() => setPreserveAudio((v) => !v)}
                  className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-[#0b0e0d] px-2.5 text-xs font-medium text-zinc-200"
                >
                  {preserveAudio ? (
                    <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <VolumeX className="h-3.5 w-3.5 text-zinc-500" />
                  )}
                  {preserveAudio ? 'Audio' : 'Muted'}
                </button>
              ) : (
                <div className="flex min-h-[42px] items-center justify-center rounded-xl bg-white/[0.03] text-[11px] text-zinc-500">
                  Silent
                </div>
              )}
            </div>

            {metadata.isHdr && (
              <label className="flex items-start gap-2.5 rounded-2xl border border-amber-400/25 bg-amber-500/10 p-3 text-[11px] text-amber-100 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowHdrToSdr}
                  onChange={(e) => setAllowHdrToSdr(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-emerald-500"
                />
                <span>
                  HDR video detected. Editing requires re-encoding, which may convert HDR to SDR in
                  the browser. Check to acknowledge and proceed.
                </span>
              </label>
            )}
          </section>

          <button
            type="button"
            onClick={handleExport}
            className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500 px-5 py-3.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 active:scale-[0.98]"
          >
            <Sparkles className="h-4 w-4" />
            Export Edited Video
          </button>
        </>
      )}

      {processing && (
        <ProgressPanel
          progress={progress}
          stage={stage}
          engineLabel={engineLabel}
          onCancel={() => {
            setCancelling(true);
            abortRef.current?.abort();
          }}
          cancelling={cancelling}
        />
      )}

      {outputItem && (
        <ExportActionsCard
          outputs={[outputItem]}
          title="Edited Video Ready"
          onReset={handleReset}
        />
      )}
    </div>
  );
}
