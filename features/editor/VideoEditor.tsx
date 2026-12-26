'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  RotateCw,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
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

const ASPECT_OPTIONS: Array<{ id: AspectRatioPreset; label: string }> = [
  { id: '9:16', label: '9:16' },
  { id: '1:1', label: '1:1' },
  { id: '16:9', label: '16:9' },
  { id: 'original', label: 'Original' },
];

export function VideoEditor() {
  const [file, setFile] = useState<File | null>(null);
  const [metadata, setMetadata] = useState<VideoMetadata | null>(null);
  const [inspecting, setInspecting] = useState(false);

  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);
  const [rotate, setRotate] = useState<RotationDegrees>(0);
  const [aspectRatio, setAspectRatio] = useState<AspectRatioPreset>('9:16');
  const [zoomPct, setZoomPct] = useState(100);
  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);
  const [maxLongEdge, setMaxLongEdge] = useState<'original' | '1920' | '1280'>('1920');
  const [preserveAudio, setPreserveAudio] = useState(true);
  const [outputFormat, setOutputFormat] = useState<VideoOutputFormat>('mp4');
  const [allowHdrToSdr, setAllowHdrToSdr] = useState(false);
  const [showFineControls, setShowFineControls] = useState(false);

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

  const effectiveCrop: CropRect | null = useMemo(() => {
    if (!rotatedDims) return null;
    const base = calculateAspectCropRect(rotatedDims.width, rotatedDims.height, aspectRatio);
    const zoomFactor = Math.max(1, Math.min(2, zoomPct / 100));
    const zoomedW = ensureEvenDimension(base.width / zoomFactor);
    const zoomedH = ensureEvenDimension(base.height / zoomFactor);

    const maxShiftX = Math.max(0, rotatedDims.width - zoomedW);
    const maxShiftY = Math.max(0, rotatedDims.height - zoomedH);

    const normX = (panX + 100) / 200;
    const normY = (panY + 100) / 200;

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
    setStage('Rendering edited composition…');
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

  const previewAspectCss = useMemo(() => {
    if (!effectiveCrop) return '9 / 16';
    return `${effectiveCrop.width} / ${effectiveCrop.height}`;
  }, [effectiveCrop]);

  const previewTransformStyle = useMemo<React.CSSProperties>(() => {
    if (!rotatedDims || !effectiveCrop) return {};
    const scaleX = rotatedDims.width / effectiveCrop.width;
    const scaleY = rotatedDims.height / effectiveCrop.height;
    const scale = Math.max(scaleX, scaleY);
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
    <div className="space-y-5">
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
            Video Editor
          </h1>
          <p className="text-[13px] text-[#9ca3af]">Trim, rotate, and frame for Status</p>
        </div>
      </div>

      {!file && (
        <MediaDropzone
          accept="video/*,.mp4,.mov,.m4v,.webm,.mkv"
          title="Select a video to edit"
          subtitle="Live framing preview matches your exported composition with clean orientation."
          buttonLabel="Choose Video"
          onFilesSelected={handleSelectFiles}
        />
      )}

      {inspecting && (
        <div className="rounded-2xl border border-white/[0.08] bg-[#141619] p-4 text-center text-[13px] text-[#9ca3af]">
          Inspecting video dimensions, orientation, and duration…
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

      {file && metadata && previewUrl && !processing && !outputItem && (
        <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619]">
          <div className="flex items-center justify-between gap-3 border-b border-white/[0.07] px-4 py-3">
            <span className="truncate text-[14px] font-medium text-[#f3f4f6]">{file.name}</span>
            <button
              type="button"
              onClick={handleReset}
              className="shrink-0 text-[13px] font-medium text-[#2cc289]"
            >
              Change
            </button>
          </div>

          <div className="flex justify-center bg-[#08090b] p-4">
            <div
              className="relative max-h-[320px] w-full max-w-[240px] overflow-hidden rounded-lg bg-black border border-white/[0.18]"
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
            <div className="flex items-center justify-between border-t border-white/[0.07] bg-[#101214] px-4 py-2 text-[12px] text-[#9ca3af] tabular-nums">
              <span>
                Frame: <strong className="font-medium text-[#f3f4f6]">{effectiveCrop.width}×{effectiveCrop.height}</strong>
              </span>
              <span>
                Clip: <strong className="font-medium text-[#f3f4f6]">{formatDuration(Math.max(0, trimEnd - trimStart))}</strong>
              </span>
              <span>{formatBytes(metadata.size)}</span>
            </div>
          )}
        </section>
      )}

      {file && metadata && !processing && !outputItem && (
        <>
          <section className="rounded-2xl border border-white/[0.08] bg-[#141619] p-4 space-y-4">
            {/* Aspect Ratio & Rotate */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-[#9ca3af]">Aspect Ratio</span>
                <button
                  type="button"
                  onClick={handleRotate90}
                  className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#1b1e22] px-2.5 text-[12px] font-medium text-[#f3f4f6] active:bg-white/[0.1]"
                >
                  <RotateCw className="h-3.5 w-3.5 text-[#2cc289]" />
                  Rotate ({rotate}°)
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1 rounded-xl border border-white/[0.07] bg-[#101214] p-1">
                {ASPECT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setAspectRatio(opt.id);
                      setPanX(0);
                      setPanY(0);
                    }}
                    className={`min-h-[36px] rounded-lg text-[13px] font-medium transition-colors ${
                      aspectRatio === opt.id
                        ? 'bg-[#1b1e22] text-[#f3f4f6] border border-white/[0.1]'
                        : 'text-[#9ca3af] hover:text-[#f3f4f6]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Trim */}
            <div className="grid grid-cols-2 gap-3 border-t border-white/[0.07] pt-3.5">
              <div className="space-y-1">
                <div className="flex justify-between text-[12px]">
                  <label className="text-[#9ca3af]">Trim Start</label>
                  <span className="font-medium text-[#f3f4f6] tabular-nums">
                    {trimStart.toFixed(1)}s
                  </span>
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
                <div className="flex justify-between text-[12px]">
                  <label className="text-[#9ca3af]">Trim End</label>
                  <span className="font-medium text-[#f3f4f6] tabular-nums">
                    {trimEnd.toFixed(1)}s
                  </span>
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

            {metadata.isHdr && (
              <label className="flex items-start gap-2.5 rounded-xl border border-[#d99b26]/30 bg-[#d99b26]/10 p-3 text-[12px] text-[#edd08a] cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowHdrToSdr}
                  onChange={(e) => setAllowHdrToSdr(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[#159969]"
                />
                <span>
                  HDR video detected. Editing re-encodes frames and may convert HDR to SDR. Check
                  to proceed.
                </span>
              </label>
            )}
          </section>

          {/* Progressive Disclosure: Crop Zoom/Pan & Export Settings */}
          <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619]">
            <button
              type="button"
              onClick={() => setShowFineControls((v) => !v)}
              className="flex min-h-[48px] w-full items-center justify-between px-4 py-3 text-[14px] font-medium text-[#d1d5db]"
            >
              <span className="inline-flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-[#9ca3af]" />
                Framing &amp; Export Settings
              </span>
              {showFineControls ? (
                <ChevronUp className="h-4 w-4 text-[#737b86]" />
              ) : (
                <ChevronDown className="h-4 w-4 text-[#737b86]" />
              )}
            </button>

            {showFineControls && (
              <div className="border-t border-white/[0.07] p-4 space-y-4 text-[13px]">
                <div className="space-y-1">
                  <div className="flex justify-between text-[12px]">
                    <label className="text-[#9ca3af]">Crop Zoom</label>
                    <span className="font-medium text-[#f3f4f6] tabular-nums">{zoomPct}%</span>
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
                    <div className="flex justify-between text-[12px]">
                      <span className="text-[#9ca3af]">Pan X</span>
                      <span className="font-medium text-[#f3f4f6] tabular-nums">{panX}%</span>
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
                    <div className="flex justify-between text-[12px]">
                      <span className="text-[#9ca3af]">Pan Y</span>
                      <span className="font-medium text-[#f3f4f6] tabular-nums">{panY}%</span>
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

                <div className="grid grid-cols-3 gap-2 border-t border-white/[0.07] pt-3.5">
                  <select
                    value={maxLongEdge}
                    onChange={(e) =>
                      setMaxLongEdge(e.target.value as 'original' | '1920' | '1280')
                    }
                    aria-label="Export resolution cap"
                    className="min-h-[42px] rounded-xl border border-white/[0.1] bg-[#101214] px-2.5 text-[13px] text-[#f3f4f6]"
                  >
                    <option value="1920">Up to 1080p</option>
                    <option value="original">Native</option>
                    <option value="1280">Up to 720p</option>
                  </select>

                  <select
                    value={outputFormat}
                    onChange={(e) => setOutputFormat(e.target.value as VideoOutputFormat)}
                    aria-label="Output format"
                    className="min-h-[42px] rounded-xl border border-white/[0.1] bg-[#101214] px-2.5 text-[13px] text-[#f3f4f6]"
                  >
                    <option value="mp4">MP4</option>
                    <option value="mov">MOV</option>
                  </select>

                  {metadata.hasAudio ? (
                    <button
                      type="button"
                      onClick={() => setPreserveAudio((v) => !v)}
                      className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-[#101214] px-2.5 text-[13px] text-[#f3f4f6]"
                    >
                      <span
                        className={`h-2 w-2 rounded-full ${
                          preserveAudio ? 'bg-[#2cc289]' : 'bg-[#737b86]'
                        }`}
                      />
                      {preserveAudio ? 'Audio' : 'Muted'}
                    </button>
                  ) : (
                    <div className="flex min-h-[42px] items-center justify-center rounded-xl bg-[#101214] text-[12px] text-[#737b86]">
                      Silent
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>

          <button
            type="button"
            onClick={handleExport}
            className="flex min-h-[50px] w-full items-center justify-center rounded-xl bg-[#159969] px-5 text-[15px] font-medium text-white transition-colors hover:bg-[#18ad77] active:bg-[#12855b]"
          >
            Export Edited Video
          </button>
        </>
      )}

      {processing && file && metadata && (
        <ProgressPanel
          progress={progress}
          stage={stage}
          engineLabel={engineLabel}
          summary={{
            filename: file.name,
            resolution: `${metadata.width}×${metadata.height}`,
            targetResolution: effectiveCrop
              ? `${effectiveCrop.width}×${effectiveCrop.height}`
              : undefined,
            durationSec: Math.max(0.1, trimEnd - trimStart),
            originalSize: metadata.size,
            presetLabel: `${aspectRatio} · ${rotate}°`,
          }}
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
