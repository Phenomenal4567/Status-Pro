'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Image as ImageIcon,
  AlertTriangle,
  Sparkles,
  Trash2,
  Eye,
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
  const [allowFlatten, setAllowFlatten] = useState(false);
  const [matteColor, setMatteColor] = useState('#090b0b');

  // Interactive before/after comparison for first output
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
        'One or more photos contain transparency. Switch to WebP or PNG to preserve transparency, or confirm flattening transparency onto a background color below.',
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

        setStage(`Processing ${i + 1}/${photos.length}: ${item.file.name}`);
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
          <h1 className="text-lg font-semibold tracking-tight text-white">Photo Optimizer</h1>
          <p className="text-xs text-zinc-400">
            JPEG, PNG, WebP &amp; HEIC local optimization with batch mode
          </p>
        </div>
      </div>

      <MediaDropzone
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif"
        multiple
        title={photos.length === 0 ? 'Select photos from Photos or Files' : 'Add more photos to batch'}
        subtitle="Preserves EXIF orientation, protects transparency, and keeps native resolution by default."
        buttonLabel={photos.length === 0 ? 'Pick Photos' : 'Add More Photos'}
        onFilesSelected={handleSelectFiles}
        disabled={processing}
      />

      {inspecting && (
        <div className="rounded-2xl border border-white/[0.08] bg-[#131817] p-4 text-center text-xs text-zinc-300">
          Inspecting resolution, EXIF orientation, and alpha channel…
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

      {photos.length > 0 && (
        <section className="rounded-3xl border border-white/[0.08] bg-[#131817] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">
              Selected Photos ({photos.length})
            </h2>
            <button
              type="button"
              onClick={handleReset}
              disabled={processing}
              className="text-xs font-medium text-zinc-400 hover:text-zinc-200 disabled:opacity-50"
            >
              Clear All
            </button>
          </div>

          <div className="space-y-2">
            {photos.map((p) => (
              <div
                key={p.id}
                className="flex items-center gap-3 rounded-2xl border border-white/[0.06] bg-[#0b0e0d] p-2.5"
              >
                <img
                  src={p.previewUrl}
                  alt={p.file.name}
                  className="h-14 w-14 shrink-0 rounded-xl object-cover bg-zinc-900"
                />
                <div className="min-w-0 flex-1 text-xs">
                  <p className="truncate font-medium text-white">{p.file.name}</p>
                  <p className="text-[11px] text-zinc-400">
                    {p.metadata.width}×{p.metadata.height} • {formatBytes(p.metadata.size)}
                  </p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {p.metadata.hasTransparency && (
                      <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-300">
                        Transparent Alpha
                      </span>
                    )}
                    {p.metadata.isHeic && (
                      <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                        HEIC Native
                      </span>
                    )}
                    {p.metadata.exifOrientation !== 1 && (
                      <span className="rounded-full bg-white/[0.07] px-2 py-0.5 text-[10px] text-zinc-300">
                        EXIF #{p.metadata.exifOrientation}
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={processing}
                  onClick={() => handleRemovePhoto(p.id)}
                  aria-label={`Remove ${p.file.name}`}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-zinc-400 hover:bg-white/[0.06] hover:text-red-300"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {photos.length > 0 && !processing && (
        <section className="rounded-3xl border border-white/[0.08] bg-[#131817] p-4 space-y-4 text-xs">
          <div className="flex items-center gap-2">
            <ImageIcon className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-white">Output Settings</h2>
          </div>

          <div className="space-y-1.5">
            <label className="block font-medium text-zinc-300">Output Format</label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'image/jpeg', label: 'JPEG', note: 'Universal' },
                  {
                    id: 'image/webp',
                    label: 'WebP',
                    note: webpSupported ? 'Smaller + Alpha' : 'Unsupported',
                  },
                  { id: 'image/png', label: 'PNG', note: 'Lossless Alpha' },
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
                    className={`rounded-2xl border p-2.5 text-center transition-colors ${
                      active
                        ? 'border-emerald-400/50 bg-emerald-500/12 text-white'
                        : 'border-white/[0.08] bg-[#0b0e0d] text-zinc-300'
                    } disabled:opacity-40`}
                  >
                    <span className="block text-sm font-semibold">{fmt.label}</span>
                    <span className="block text-[10px] text-zinc-400">{fmt.note}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {anyTransparent && outputFormat === 'image/jpeg' && (
            <div className="rounded-2xl border border-amber-400/30 bg-amber-500/10 p-3 space-y-2.5 text-amber-100">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                <p className="leading-relaxed">
                  <strong>Transparency Detected:</strong> JPEG cannot store transparency. Either
                  switch to <strong>{webpSupported ? 'WebP or PNG' : 'PNG'}</strong>, or explicitly
                  confirm flattening transparent pixels onto a background color below.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setOutputFormat(webpSupported ? 'image/webp' : 'image/png')}
                  className="rounded-xl bg-amber-400/20 px-3 py-1.5 text-[11px] font-semibold text-amber-200"
                >
                  Switch to {webpSupported ? 'WebP' : 'PNG'} (Keep Alpha)
                </button>
                <label className="inline-flex items-center gap-2 text-[11px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowFlatten}
                    onChange={(e) => setAllowFlatten(e.target.checked)}
                    className="h-4 w-4 accent-emerald-500"
                  />
                  <span>Flatten onto matte color:</span>
                  <input
                    type="color"
                    value={matteColor}
                    onChange={(e) => setMatteColor(e.target.value)}
                    className="h-6 w-8 rounded border border-white/20 bg-transparent"
                  />
                </label>
              </div>
            </div>
          )}

          {outputFormat !== 'image/png' && (
            <div className="space-y-1.5">
              <div className="flex justify-between">
                <label className="font-medium text-zinc-300">Encoding Quality</label>
                <span className="font-mono font-semibold text-emerald-300">{quality}%</span>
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
              <p className="text-[11px] text-zinc-400">
                90–95% gives near-lossless photographic clarity while keeping Status file sizes lean.
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="block font-medium text-zinc-300">
              Max Resolution (never upscales)
            </label>
            <select
              value={maxLongEdge}
              onChange={(e) =>
                setMaxLongEdge(
                  e.target.value as 'original' | '2048' | '1920' | '1600' | '1080',
                )
              }
              className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0b0e0d] px-3 text-sm text-white"
            >
              <option value="original">Preserve Original Resolution (Recommended)</option>
              <option value="2048">Cap Long Edge at 2048px (High-Res Status)</option>
              <option value="1920">Cap Long Edge at 1920px (Full HD)</option>
              <option value="1600">Cap Long Edge at 1600px (WhatsApp Standard)</option>
              <option value="1080">Cap Long Edge at 1080px (Compact)</option>
            </select>
          </div>

          <button
            type="button"
            onClick={handleOptimize}
            className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500 px-5 py-3.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 active:scale-[0.98]"
          >
            <Sparkles className="h-4 w-4" />
            Optimize {photos.length === 1 ? 'Photo' : `${photos.length} Photos`}
          </button>
        </section>
      )}

      {processing && (
        <ProgressPanel
          progress={progress}
          stage={stage}
          engineLabel="Canvas 2D High-Quality"
          onCancel={() => {
            setCancelling(true);
            abortRef.current?.abort();
          }}
          cancelling={cancelling}
        />
      )}

      {/* Before / After visual comparison slider */}
      {outputs.length > 0 && photos[0] && firstOutputUrl && (
        <section className="rounded-3xl border border-white/[0.08] bg-[#131817] p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-white">
              <Eye className="h-4 w-4 text-emerald-400" />
              Before / After Preview
            </span>
            <span className="text-zinc-400">
              {formatBytes(photos[0].metadata.size)} → {formatBytes(outputs[0]!.blob.size)}
            </span>
          </div>

          <div className="relative aspect-[4/5] max-h-80 w-full overflow-hidden rounded-2xl bg-black">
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
              className="pointer-events-none absolute inset-y-0 w-0.5 bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]"
              style={{ left: `${comparePosition}%` }}
            />
            <span className="pointer-events-none absolute left-2.5 top-2.5 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-white">
              Original
            </span>
            <span className="pointer-events-none absolute right-2.5 top-2.5 rounded-full bg-emerald-500/80 px-2 py-0.5 text-[10px] font-semibold text-zinc-950">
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
          title={outputs.length === 1 ? 'Optimized Photo Ready' : `${outputs.length} Photos Ready`}
          onReset={handleReset}
        />
      )}
    </div>
  );
}
