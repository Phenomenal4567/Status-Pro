'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  AlertTriangle,
  Trash2,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
} from 'lucide-react';
import { MediaDropzone } from '@/components/MediaDropzone';
import { ProgressPanel } from '@/components/ProgressPanel';
import { ExportActionsCard, type ExportOutputItem } from '@/components/ExportActionsCard';
import {
  inspectPhotoMetadata,
  optimizePhoto,
  type PhotoMetadata,
  type PhotoOutputFormat,
} from '@/lib/media/engines/photoEngine';
import { detectBrowserCapabilities } from '@/lib/media/capabilities/detect';
import { formatBytes } from '@/lib/media/naming';
import { normalizeMediaError } from '@/lib/media/errors';
import { getUserSettings, recordExport } from '@/lib/storage/db';

interface LoadedPhoto {
  id: string;
  file: File;
  metadata: PhotoMetadata;
  previewUrl: string;
}

export function PhotoOptimizer() {
  const [photos, setPhotos] = useState<LoadedPhoto[]>([]);
  const [inspecting, setInspecting] = useState(false);
  const [webpSupported, setWebpSupported] = useState(true);

  const [outputFormat, setOutputFormat] = useState<PhotoOutputFormat>('image/jpeg');
  const [quality, setQuality] = useState<number>(92);
  const [maxLongEdge, setMaxLongEdge] = useState<'original' | '2048' | '1920' | '1600' | '1080'>('original');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [allowFlatten, setAllowFlatten] = useState(false);
  const [matteColor, setMatteColor] = useState('#0b0c0e');

  const [comparePosition, setComparePosition] = useState(50);

  const [processing, setProcessing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [outputs, setOutputs] = useState<ExportOutputItem[]>([]);

  const abortRef = useRef<AbortController | null>(null);
  const photosRef = useRef<LoadedPhoto[]>([]);

  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);

  useEffect(() => {
    detectBrowserCapabilities()
      .then((caps) => setWebpSupported(caps.supportsWebpEncode))
      .catch(() => {});
    getUserSettings()
      .then((s) => {
        setOutputFormat(s.defaultPhotoFormat);
        setQuality(Math.round(s.defaultPhotoQuality * 100));
      })
      .catch(() => {});
    return () => {
      for (const p of photosRef.current) {
        URL.revokeObjectURL(p.previewUrl);
      }
    };
  }, []);

  const anyTransparent = useMemo(
    () => photos.some((p) => p.metadata.hasTransparency),
    [photos],
  );

  const firstOutputUrl = useMemo(() => {
    const first = outputs[0];
    return first ? URL.createObjectURL(first.blob) : null;
  }, [outputs]);

  useEffect(() => {
    return () => {
      if (firstOutputUrl) URL.revokeObjectURL(firstOutputUrl);
    };
  }, [firstOutputUrl]);

  const handleSelectFiles = async (selectedFiles: File[]) => {
    setError(null);
    setOutputs([]);
    setInspecting(true);
    const loaded: LoadedPhoto[] = [];
    const errors: string[] = [];

    for (const file of selectedFiles) {
      try {
        const meta = await inspectPhotoMetadata(file);
        loaded.push({
          id: crypto.randomUUID(),
          file,
          metadata: meta,
          previewUrl: URL.createObjectURL(file),
        });
      } catch (err) {
        const norm = normalizeMediaError(err, 'UNSUPPORTED_FORMAT');
        errors.push(`${file.name}: ${norm.userMessage}`);
      }
    }

    setPhotos((prev) => [...prev, ...loaded]);
    if (errors.length > 0) {
      setError(errors.join(' '));
    }
    setInspecting(false);
  };

  const handleRemovePhoto = (id: string) => {
    setPhotos((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
    setOutputs([]);
  };

  const handleReset = () => {
    abortRef.current?.abort();
    for (const p of photos) URL.revokeObjectURL(p.previewUrl);
    setPhotos([]);
    setOutputs([]);
    setError(null);
    setProgress(0);
    setAllowFlatten(false);
  };

  const handleOptimize = async () => {
    if (photos.length === 0) return;

    if (anyTransparent && outputFormat === 'image/jpeg' && !allowFlatten) {
      setError(
        'One or more photos contain transparency. Switch to WebP or PNG to preserve transparency, or confirm flattening onto a background color below.',
      );
      return;
    }

    setError(null);
    setOutputs([]);
    setProcessing(true);
    setCancelling(false);
    setProgress(0.05);
    setStage(`Optimizing ${photos.length} photo${photos.length > 1 ? 's' : ''}…`);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const results: ExportOutputItem[] = [];
      const edgeCap = maxLongEdge === 'original' ? null : Number(maxLongEdge);

      for (let i = 0; i < photos.length; i++) {
        const item = photos[i]!;
        if (controller.signal.aborted) break;

        setStage(`Processing ${i + 1} of ${photos.length}: ${item.file.name}`);
        setProgress((i + 0.2) / photos.length);

        const res = await optimizePhoto(item.file, {
          outputFormat,
          quality: quality / 100,
          maxLongEdge: edgeCap,
          allowFlattenTransparency: allowFlatten,
          transparencyMatteColor: matteColor,
          signal: controller.signal,
        });

        const noteText = res.notes.join(' ');
        await recordExport({
          tool: 'photo',
          originalName: item.file.name,
          outputName: res.filename,
          mimeType: res.mimeType,
          originalSize: res.originalSize,
          outputSize: res.outputSize,
          width: res.width,
          height: res.height,
          engineUsed: res.engineUsed,
          presetOrMode: `${res.mimeType.replace('image/', '').toUpperCase()} Q${quality}`,
          notes: noteText,
          blob: res.blob,
        }).catch(() => {});

        results.push({
          blob: res.blob,
          filename: res.filename,
          mimeType: res.mimeType,
          originalSize: res.originalSize,
          width: res.width,
          height: res.height,
          engineUsed: 'Canvas 2D',
          notes: noteText,
        });

        setProgress((i + 1) / photos.length);
      }

      if (controller.signal.aborted) {
        setError('Photo optimization was cancelled.');
      } else {
        setOutputs(results);
      }
    } catch (err) {
      const norm = normalizeMediaError(err, 'EXPORT_FAILED');
      setError(norm.userMessage);
    } finally {
      abortRef.current = null;
      setProcessing(false);
      setCancelling(false);
    }
  };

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
            Photo Optimizer
          </h1>
          <p className="text-[13px] text-[#9ca3af]">JPEG, PNG, WebP &amp; HEIC optimization</p>
        </div>
      </div>

      <MediaDropzone
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif"
        multiple
        title={photos.length === 0 ? 'Select photos' : 'Add more photos'}
        subtitle="Preserves EXIF orientation, protects transparency, and keeps native resolution by default."
        buttonLabel={photos.length === 0 ? 'Choose Photos' : 'Add Photos'}
        onFilesSelected={handleSelectFiles}
        disabled={processing}
      />

      {inspecting && (
        <div className="rounded-2xl border border-white/[0.08] bg-[#141619] p-4 text-center text-[13px] text-[#9ca3af]">
          Inspecting resolution, EXIF orientation, and transparency…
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

      {photos.length > 0 && !processing && (
        <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619]">
          <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3">
            <h2 className="text-[13px] font-medium text-[#f3f4f6]">
              Selected ({photos.length})
            </h2>
            <button
              type="button"
              onClick={handleReset}
              className="text-[13px] font-medium text-[#9ca3af] hover:text-[#f3f4f6]"
            >
              Clear All
            </button>
          </div>

          <div className="divide-y divide-white/[0.07]">
            {photos.map((p) => (
              <div key={p.id} className="flex items-center gap-3 px-4 py-3">
                <img
                  src={p.previewUrl}
                  alt={p.file.name}
                  className="h-12 w-12 shrink-0 rounded-lg bg-[#101214] object-cover"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-medium text-[#f3f4f6]">{p.file.name}</p>
                  <p className="mt-0.5 text-[12px] text-[#9ca3af] tabular-nums">
                    {p.metadata.width}×{p.metadata.height} · {formatBytes(p.metadata.size)}
                    {p.metadata.hasTransparency ? ' · Alpha' : ''}
                    {p.metadata.isHeic ? ' · HEIC' : ''}
                    {p.metadata.exifOrientation !== 1 ? ` · EXIF #${p.metadata.exifOrientation}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleRemovePhoto(p.id)}
                  aria-label={`Remove ${p.file.name}`}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#737b86] hover:bg-white/[0.06] hover:text-[#e05252]"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {photos.length > 0 && !processing && (
        <div className="space-y-4">
          <section className="rounded-2xl border border-white/[0.08] bg-[#141619] p-4 space-y-4">
            {/* Segmented Format Control */}
            <div className="space-y-2">
              <label className="block text-[12px] font-medium text-[#9ca3af]">Format</label>
              <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#101214] p-1 border border-white/[0.07]">
                {(
                  [
                    { id: 'image/jpeg', label: 'JPEG' },
                    { id: 'image/webp', label: webpSupported ? 'WebP' : 'WebP (N/A)' },
                    { id: 'image/png', label: 'PNG' },
                  ] as const
                ).map((fmt) => {
                  const disabled = fmt.id === 'image/webp' && !webpSupported;
                  const active = outputFormat === fmt.id;
                  return (
                    <button
                      key={fmt.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => setOutputFormat(fmt.id)}
                      className={`min-h-[38px] rounded-lg text-[13px] font-medium transition-colors ${
                        active
                          ? 'bg-[#1b1e22] text-[#f3f4f6] border border-white/[0.1]'
                          : 'text-[#9ca3af] hover:text-[#f3f4f6]'
                      } disabled:opacity-35`}
                    >
                      {fmt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {anyTransparent && outputFormat === 'image/jpeg' && (
              <div className="rounded-xl border border-[#d99b26]/30 bg-[#d99b26]/10 p-3.5 space-y-2.5 text-[12px] text-[#edd08a]">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#e5b34c]" />
                  <p className="leading-[1.45]">
                    JPEG does not support transparency. Switch to{' '}
                    <strong className="font-medium text-[#f3f4f6]">
                      {webpSupported ? 'WebP or PNG' : 'PNG'}
                    </strong>
                    , or confirm flattening onto a background color.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 pt-0.5">
                  <button
                    type="button"
                    onClick={() => setOutputFormat(webpSupported ? 'image/webp' : 'image/png')}
                    className="rounded-lg bg-[#d99b26]/20 px-3 py-1.5 text-[12px] font-medium text-[#f3f4f6]"
                  >
                    Keep Transparency
                  </button>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowFlatten}
                      onChange={(e) => setAllowFlatten(e.target.checked)}
                      className="h-4 w-4 accent-[#159969]"
                    />
                    <span>Flatten matte:</span>
                    <input
                      type="color"
                      value={matteColor}
                      onChange={(e) => setMatteColor(e.target.value)}
                      className="h-6 w-7 rounded border border-white/20 bg-transparent"
                    />
                  </label>
                </div>
              </div>
            )}

            {outputFormat !== 'image/png' && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-[13px]">
                  <label className="text-[#9ca3af]">Quality</label>
                  <span className="font-medium text-[#f3f4f6] tabular-nums">{quality}%</span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={100}
                  step={1}
                  value={quality}
                  onChange={(e) => setQuality(Number(e.target.value))}
                  className="w-full"
                />
                <p className="text-[12px] text-[#737b86]">
                  90–95% balances photographic clarity with lean Status file sizes.
                </p>
              </div>
            )}
          </section>

          {/* Progressive Disclosure: Resize Options */}
          <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619]">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="flex min-h-[48px] w-full items-center justify-between px-4 py-3 text-[14px] font-medium text-[#d1d5db]"
            >
              <span className="inline-flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-[#9ca3af]" />
                Resolution Limit
                <span className="text-[12px] font-normal text-[#737b86]">
                  ({maxLongEdge === 'original' ? 'Original' : `${maxLongEdge}px`})
                </span>
              </span>
              {showAdvanced ? (
                <ChevronUp className="h-4 w-4 text-[#737b86]" />
              ) : (
                <ChevronDown className="h-4 w-4 text-[#737b86]" />
              )}
            </button>
            {showAdvanced && (
              <div className="border-t border-white/[0.07] p-4 space-y-1.5">
                <label className="block text-[12px] font-medium text-[#9ca3af]">
                  Max Long Edge (never upscales)
                </label>
                <select
                  value={maxLongEdge}
                  onChange={(e) =>
                    setMaxLongEdge(
                      e.target.value as 'original' | '2048' | '1920' | '1600' | '1080',
                    )
                  }
                  className="min-h-[44px] w-full rounded-xl border border-white/[0.1] bg-[#101214] px-3 text-[14px] text-[#f3f4f6]"
                >
                  <option value="original">Keep Original Resolution</option>
                  <option value="2048">Cap at 2048px (High-Res)</option>
                  <option value="1920">Cap at 1920px (Full HD)</option>
                  <option value="1600">Cap at 1600px (Standard)</option>
                  <option value="1080">Cap at 1080px (Compact)</option>
                </select>
              </div>
            )}
          </section>

          <button
            type="button"
            onClick={handleOptimize}
            className="flex min-h-[50px] w-full items-center justify-center rounded-xl bg-[#159969] px-5 text-[15px] font-medium text-white transition-colors hover:bg-[#18ad77] active:bg-[#12855b]"
          >
            Optimize {photos.length === 1 ? 'Photo' : `${photos.length} Photos`}
          </button>
        </div>
      )}

      {processing && (
        <ProgressPanel
          progress={progress}
          stage={stage}
          engineLabel="Canvas 2D"
          onCancel={() => {
            setCancelling(true);
            abortRef.current?.abort();
          }}
          cancelling={cancelling}
        />
      )}

      {outputs.length > 0 && photos[0] && firstOutputUrl && (
        <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619] p-4 space-y-3">
          <div className="flex items-center justify-between text-[13px]">
            <span className="font-medium text-[#f3f4f6]">Before / After</span>
            <span className="text-[12px] text-[#9ca3af] tabular-nums">
              {formatBytes(photos[0].metadata.size)} → {formatBytes(outputs[0]!.blob.size)}
            </span>
          </div>

          <div className="relative aspect-[4/5] max-h-80 w-full overflow-hidden rounded-xl bg-black">
            <img
              src={firstOutputUrl}
              alt="Optimized photo"
              className="absolute inset-0 h-full w-full object-contain"
            />
            <div
              className="absolute inset-0 overflow-hidden"
              style={{ clipPath: `inset(0 ${100 - comparePosition}% 0 0)` }}
            >
              <img
                src={photos[0].previewUrl}
                alt="Original photo"
                className="h-full w-full object-contain"
              />
            </div>
            <div
              className="pointer-events-none absolute inset-y-0 w-px bg-white/80"
              style={{ left: `${comparePosition}%` }}
            />
            <span className="pointer-events-none absolute left-2.5 top-2.5 rounded-md bg-black/70 px-2 py-0.5 text-[11px] font-medium text-[#f3f4f6]">
              Original
            </span>
            <span className="pointer-events-none absolute right-2.5 top-2.5 rounded-md bg-[#159969] px-2 py-0.5 text-[11px] font-medium text-white">
              Optimized
            </span>
          </div>

          <input
            type="range"
            min={0}
            max={100}
            value={comparePosition}
            onChange={(e) => setComparePosition(Number(e.target.value))}
            aria-label="Before and after comparison position"
            className="w-full"
          />
        </section>
      )}

      {outputs.length > 0 && (
        <ExportActionsCard
          outputs={outputs}
          title={outputs.length === 1 ? 'Photo Ready' : `${outputs.length} Photos Ready`}
          onReset={handleReset}
        />
      )}
    </div>
  );
}
