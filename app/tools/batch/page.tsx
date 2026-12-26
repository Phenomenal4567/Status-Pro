'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Film,
  Image as ImageIcon,
  Check,
  XCircle,
  Loader2,
  Trash2,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
} from 'lucide-react';
import { MediaDropzone } from '@/components/MediaDropzone';
import { ProgressPanel } from '@/components/ProgressPanel';
import { ExportActionsCard, type ExportOutputItem } from '@/components/ExportActionsCard';
import { VIDEO_PRESETS, type VideoPresetId } from '@/lib/media/presets';
import { processVideoOptimize } from '@/lib/media/processor';
import { optimizePhoto, type PhotoOutputFormat } from '@/lib/media/engines/photoEngine';
import { formatBytes } from '@/lib/media/naming';
import { normalizeMediaError } from '@/lib/media/errors';
import { recordExport } from '@/lib/storage/db';

type BatchItemKind = 'video' | 'photo';

interface BatchQueueItem {
  id: string;
  file: File;
  kind: BatchItemKind;
  status: 'pending' | 'processing' | 'done' | 'error' | 'cancelled';
  message?: string;
}

function detectFileKind(file: File): BatchItemKind | null {
  if (file.type.startsWith('video/') || /\.(mp4|mov|m4v|webm|mkv)$/i.test(file.name)) {
    return 'video';
  }
  if (file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)) {
    return 'photo';
  }
  return null;
}

export default function BatchProcessingPage() {
  const [queue, setQueue] = useState<BatchQueueItem[]>([]);
  const [videoPreset, setVideoPreset] = useState<VideoPresetId>('whatsapp-optimized');
  const [photoFormat, setPhotoFormat] = useState<PhotoOutputFormat>('image/jpeg');
  const [photoQuality, setPhotoQuality] = useState(92);
  const [allowHdrToSdr, setAllowHdrToSdr] = useState(false);
  const [allowFlattenAlpha, setAllowFlattenAlpha] = useState(false);
  const [showOptions, setShowOptions] = useState(false);

  const [processing, setProcessing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState('');
  const [engineLabel, setEngineLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [outputs, setOutputs] = useState<ExportOutputItem[]>([]);

  const abortRef = useRef<AbortController | null>(null);

  const handleAddFiles = (files: File[]) => {
    setError(null);
    const additions: BatchQueueItem[] = [];
    const rejected: string[] = [];

    for (const f of files) {
      const kind = detectFileKind(f);
      if (!kind) {
        rejected.push(f.name);
      } else {
        additions.push({
          id: crypto.randomUUID(),
          file: f,
          kind,
          status: 'pending',
        });
      }
    }

    setQueue((prev) => [...prev, ...additions]);
    if (rejected.length > 0) {
      setError(`Unsupported file type skipped: ${rejected.join(', ')}`);
    }
  };

  const handleRemoveItem = (id: string) => {
    setQueue((prev) => prev.filter((item) => item.id !== id));
  };

  const handleClear = () => {
    abortRef.current?.abort();
    setQueue([]);
    setOutputs([]);
    setError(null);
    setProgress(0);
  };

  const updateItem = (id: string, patch: Partial<BatchQueueItem>) => {
    setQueue((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const handleRunBatch = async () => {
    if (queue.length === 0) return;
    setError(null);
    setOutputs([]);
    setProcessing(true);
    setCancelling(false);
    setProgress(0.02);

    const controller = new AbortController();
    abortRef.current = controller;

    const doneOutputs: ExportOutputItem[] = [];

    // Memory-safe sequential execution protects iOS Safari from OOM crashes
    for (let i = 0; i < queue.length; i++) {
      const item = queue[i]!;
      if (controller.signal.aborted) {
        updateItem(item.id, { status: 'cancelled', message: 'Cancelled' });
        continue;
      }

      updateItem(item.id, { status: 'processing', message: 'Starting…' });
      setStage(`File ${i + 1} of ${queue.length}: ${item.file.name}`);

      try {
        if (item.kind === 'video') {
          const res = await processVideoOptimize({
            file: item.file,
            preset: videoPreset,
            preserveAudio: true,
            outputFormat: 'mp4',
            allowHdrToSdrFallback: allowHdrToSdr,
            allowFallbackFromOriginal: false,
            signal: controller.signal,
            onProgress: (p, st, eng) => {
              setProgress((i + p) / queue.length);
              setStage(`File ${i + 1} of ${queue.length}: ${st}`);
              setEngineLabel(eng);
            },
          });

          const noteText = res.notes.join(' ');
          await recordExport({
            tool: 'batch',
            originalName: item.file.name,
            outputName: res.filename,
            mimeType: res.mimeType,
            originalSize: res.originalSize,
            outputSize: res.outputSize,
            width: res.width,
            height: res.height,
            durationSec: res.durationSec,
            engineUsed: res.engineUsed,
            presetOrMode: `Batch · ${VIDEO_PRESETS[videoPreset].label}`,
            notes: noteText,
            blob: res.blob,
          }).catch(() => {});

          doneOutputs.push({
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

          updateItem(item.id, {
            status: 'done',
            message: `${formatBytes(res.outputSize)} · ${res.engineUsed}`,
          });
        } else {
          setEngineLabel('Canvas 2D');
          const res = await optimizePhoto(item.file, {
            outputFormat: photoFormat,
            quality: photoQuality / 100,
            maxLongEdge: null,
            allowFlattenTransparency: allowFlattenAlpha,
            signal: controller.signal,
          });

          const noteText = res.notes.join(' ');
          await recordExport({
            tool: 'batch',
            originalName: item.file.name,
            outputName: res.filename,
            mimeType: res.mimeType,
            originalSize: res.originalSize,
            outputSize: res.outputSize,
            width: res.width,
            height: res.height,
            engineUsed: res.engineUsed,
            presetOrMode: `Batch · ${res.mimeType.replace('image/', '').toUpperCase()}`,
            notes: noteText,
            blob: res.blob,
          }).catch(() => {});

          doneOutputs.push({
            blob: res.blob,
            filename: res.filename,
            mimeType: res.mimeType,
            originalSize: res.originalSize,
            width: res.width,
            height: res.height,
            engineUsed: 'Canvas 2D',
            notes: noteText,
          });

          updateItem(item.id, {
            status: 'done',
            message: `${formatBytes(res.outputSize)} · ${res.width}×${res.height}`,
          });
          setProgress((i + 1) / queue.length);
        }
      } catch (err) {
        const norm = normalizeMediaError(err, 'EXPORT_FAILED');
        updateItem(item.id, {
          status: norm.code === 'CANCELLED' ? 'cancelled' : 'error',
          message: norm.userMessage,
        });
      }
    }

    abortRef.current = null;
    setProcessing(false);
    setCancelling(false);
    if (doneOutputs.length > 0) {
      setOutputs(doneOutputs);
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
            Batch Processing
          </h1>
          <p className="text-[13px] text-[#9ca3af]">Sequential memory-safe local queue</p>
        </div>
      </div>

      <MediaDropzone
        accept="video/*,image/*,.mp4,.mov,.m4v,.webm,.mkv,.jpg,.jpeg,.png,.webp,.heic,.heif"
        multiple
        title="Add videos and photos"
        subtitle="Processed one at a time to protect iPhone browser memory."
        buttonLabel="Add Media Files"
        onFilesSelected={handleAddFiles}
        disabled={processing}
      />

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-[#d99b26]/30 bg-[#d99b26]/10 p-3.5 text-[13px] text-[#edd08a]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#e5b34c]" />
          <p>{error}</p>
        </div>
      )}

      {queue.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619]">
          <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3">
            <span className="text-[13px] font-medium text-[#f3f4f6]">
              Queue ({queue.length} file{queue.length === 1 ? '' : 's'})
            </span>
            <button
              type="button"
              disabled={processing}
              onClick={handleClear}
              className="text-[13px] font-medium text-[#9ca3af] hover:text-[#f3f4f6] disabled:opacity-45"
            >
              Clear
            </button>
          </div>

          <div className="divide-y divide-white/[0.07]">
            {queue.map((item) => (
              <div key={item.id} className="flex items-center gap-3 px-4 py-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#1b1e22] text-[#9ca3af]">
                  {item.kind === 'video' ? (
                    <Film className="h-4 w-4" />
                  ) : (
                    <ImageIcon className="h-4 w-4" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-medium text-[#f3f4f6]">
                    {item.file.name}
                  </p>
                  <p className="mt-0.5 text-[12px] text-[#9ca3af] tabular-nums">
                    {formatBytes(item.file.size)} · {item.kind.toUpperCase()}
                    {item.message ? ` · ${item.message}` : ''}
                  </p>
                </div>

                {item.status === 'processing' && (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#2cc289]" />
                )}
                {item.status === 'done' && (
                  <Check className="h-4 w-4 shrink-0 text-[#2cc289]" />
                )}
                {(item.status === 'error' || item.status === 'cancelled') && (
                  <XCircle className="h-4 w-4 shrink-0 text-[#e05252]" />
                )}
                {item.status === 'pending' && !processing && (
                  <button
                    type="button"
                    onClick={() => handleRemoveItem(item.id)}
                    aria-label={`Remove ${item.file.name}`}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-[#737b86] hover:text-[#e05252]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {queue.length > 0 && !processing && (
        <div className="space-y-4">
          <section className="rounded-2xl border border-white/[0.08] bg-[#141619] p-4 space-y-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="block text-[12px] font-medium text-[#9ca3af]">Video Preset</label>
                <select
                  value={videoPreset}
                  onChange={(e) => setVideoPreset(e.target.value as VideoPresetId)}
                  className="min-h-[44px] w-full rounded-xl border border-white/[0.1] bg-[#101214] px-3 text-[13px] text-[#f3f4f6]"
                >
                  {Object.values(VIDEO_PRESETS).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[12px] font-medium text-[#9ca3af]">Photo Format</label>
                <select
                  value={photoFormat}
                  onChange={(e) => setPhotoFormat(e.target.value as PhotoOutputFormat)}
                  className="min-h-[44px] w-full rounded-xl border border-white/[0.1] bg-[#101214] px-3 text-[13px] text-[#f3f4f6]"
                >
                  <option value="image/jpeg">JPEG ({photoQuality}%)</option>
                  <option value="image/webp">WebP ({photoQuality}%)</option>
                  <option value="image/png">PNG (Lossless)</option>
                </select>
              </div>
            </div>

            {photoFormat !== 'image/png' && (
              <div className="space-y-1">
                <div className="flex justify-between text-[12px]">
                  <label className="text-[#9ca3af]">Photo Quality</label>
                  <span className="font-medium text-[#f3f4f6] tabular-nums">{photoQuality}%</span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={100}
                  value={photoQuality}
                  onChange={(e) => setPhotoQuality(Number(e.target.value))}
                  className="w-full"
                />
              </div>
            )}
          </section>

          <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619]">
            <button
              type="button"
              onClick={() => setShowOptions((v) => !v)}
              className="flex min-h-[48px] w-full items-center justify-between px-4 py-3 text-[14px] font-medium text-[#d1d5db]"
            >
              <span className="inline-flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-[#9ca3af]" />
                HDR &amp; Transparency Rules
              </span>
              {showOptions ? (
                <ChevronUp className="h-4 w-4 text-[#737b86]" />
              ) : (
                <ChevronDown className="h-4 w-4 text-[#737b86]" />
              )}
            </button>

            {showOptions && (
              <div className="border-t border-white/[0.07] p-4 space-y-3 text-[12px] text-[#9ca3af]">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowHdrToSdr}
                    onChange={(e) => setAllowHdrToSdr(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#159969]"
                  />
                  <span>Allow explicit SDR conversion if HDR videos are transcoded</span>
                </label>
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowFlattenAlpha}
                    onChange={(e) => setAllowFlattenAlpha(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#159969]"
                  />
                  <span>Flatten transparent PNG/WebP images onto dark background if JPEG is chosen</span>
                </label>
              </div>
            )}
          </section>

          <button
            type="button"
            onClick={handleRunBatch}
            className="flex min-h-[50px] w-full items-center justify-center rounded-xl bg-[#159969] px-5 text-[15px] font-medium text-white transition-colors hover:bg-[#18ad77] active:bg-[#12855b]"
          >
            {`Process ${queue.length} ${queue.length === 1 ? 'File' : 'Files'}`}
          </button>
        </div>
      )}

      {processing && (
        <ProgressPanel
          progress={progress}
          stage={stage}
          engineLabel={engineLabel}
          detail="Files run one at a time to keep memory usage steady."
          onCancel={() => {
            setCancelling(true);
            abortRef.current?.abort();
          }}
          cancelling={cancelling}
        />
      )}

      {outputs.length > 0 && (
        <ExportActionsCard
          outputs={outputs}
          title={`Batch Complete (${outputs.length} Ready)`}
          onReset={handleClear}
        />
      )}
    </div>
  );
}
