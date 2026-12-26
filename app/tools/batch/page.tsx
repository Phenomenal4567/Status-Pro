'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Layers,
  Film,
  Image as ImageIcon,
  CheckCircle2,
  XCircle,
  Loader2,
  Trash2,
  AlertTriangle,
  Sparkles,
} from 'lucide-react';
import { MediaDropzone } from '@/components/MediaDropzone';
import { ProgressPanel } from '@/components/ProgressPanel';
import { ExportActionsCard, type ExportOutputItem } from '@/components/ExportActionsCard';
import {
  VIDEO_PRESETS,
  type VideoPresetId,
} from '@/lib/media/presets';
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
      setStage(`Item ${i + 1}/${queue.length}: ${item.file.name}`);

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
              setStage(`Item ${i + 1}/${queue.length}: ${st}`);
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
            presetOrMode: `Batch • ${VIDEO_PRESETS[videoPreset].label}`,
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
            message: `${formatBytes(res.outputSize)} (${res.engineUsed})`,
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
            presetOrMode: `Batch Photo • ${res.mimeType.replace('image/', '').toUpperCase()}`,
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
            message: `${formatBytes(res.outputSize)} (${res.width}×${res.height})`,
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
          <h1 className="text-lg font-semibold tracking-tight text-white">Batch Processing</h1>
          <p className="text-xs text-zinc-400">
            Memory-safe local queue for multiple photos &amp; videos
          </p>
        </div>
      </div>

      <MediaDropzone
        accept="video/*,image/*,.mp4,.mov,.m4v,.webm,.mkv,.jpg,.jpeg,.png,.webp,.heic,.heif"
        multiple
        title="Add videos and photos to the batch queue"
        subtitle="Files run sequentially on-device to protect iPhone browser memory and prevent crashes."
        buttonLabel="Add Media Files"
        onFilesSelected={handleAddFiles}
        disabled={processing}
      />

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-amber-400/25 bg-amber-500/10 p-3.5 text-xs text-amber-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <p>{error}</p>
        </div>
      )}

      {queue.length > 0 && (
        <section className="rounded-3xl border border-white/[0.08] bg-[#131817] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-2 text-sm font-semibold text-white">
              <Layers className="h-4 w-4 text-emerald-400" />
              Queue ({queue.length} file{queue.length === 1 ? '' : 's'})
            </span>
            <button
              type="button"
              disabled={processing}
              onClick={handleClear}
              className="text-xs font-medium text-zinc-400 hover:text-zinc-200 disabled:opacity-50"
            >
              Clear Queue
            </button>
          </div>

          <div className="space-y-2">
            {queue.map((item) => (
              <div
                key={item.id}
                className="flex items-center gap-3 rounded-2xl border border-white/[0.06] bg-[#0b0e0d] p-3 text-xs"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] text-emerald-400">
                  {item.kind === 'video' ? (
                    <Film className="h-4 w-4" />
                  ) : (
                    <ImageIcon className="h-4 w-4" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-white">{item.file.name}</p>
                  <p className="text-[11px] text-zinc-400">
                    {formatBytes(item.file.size)} • {item.kind.toUpperCase()}
                    {item.message ? ` • ${item.message}` : ''}
                  </p>
                </div>

                {item.status === 'processing' && (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-emerald-400" />
                )}
                {item.status === 'done' && (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                )}
                {(item.status === 'error' || item.status === 'cancelled') && (
                  <XCircle className="h-4 w-4 shrink-0 text-red-400" />
                )}
                {item.status === 'pending' && !processing && (
                  <button
                    type="button"
                    onClick={() => handleRemoveItem(item.id)}
                    aria-label={`Remove ${item.file.name}`}
                    className="flex h-8 w-8 items-center justify-center rounded-xl text-zinc-400 hover:text-red-300"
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
        <section className="rounded-3xl border border-white/[0.08] bg-[#131817] p-4 space-y-3.5 text-xs">
          <h2 className="text-sm font-semibold text-white">Batch Settings</h2>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="block font-medium text-zinc-300">Video Preset</label>
              <select
                value={videoPreset}
                onChange={(e) => setVideoPreset(e.target.value as VideoPresetId)}
                className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0b0e0d] px-3 text-xs text-white"
              >
                {Object.values(VIDEO_PRESETS).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block font-medium text-zinc-300">Photo Format</label>
              <select
                value={photoFormat}
                onChange={(e) => setPhotoFormat(e.target.value as PhotoOutputFormat)}
                className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0b0e0d] px-3 text-xs text-white"
              >
                <option value="image/jpeg">JPEG ({photoQuality}%)</option>
                <option value="image/webp">WebP ({photoQuality}%)</option>
                <option value="image/png">PNG (Lossless)</option>
              </select>
            </div>
          </div>

          {photoFormat !== 'image/png' && (
            <div className="space-y-1">
              <div className="flex justify-between">
                <label className="text-zinc-300">Photo Quality</label>
                <span className="font-mono text-emerald-300">{photoQuality}%</span>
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

          <div className="space-y-2 pt-1 text-[11px] text-zinc-300">
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={allowHdrToSdr}
                onChange={(e) => setAllowHdrToSdr(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-emerald-500"
              />
              <span>Allow explicit SDR conversion if HDR videos are encountered during transcoding</span>
            </label>
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={allowFlattenAlpha}
                onChange={(e) => setAllowFlattenAlpha(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-emerald-500"
              />
              <span>Allow flattening transparent PNG/WebP images onto dark matte if JPEG is selected</span>
            </label>
          </div>

          <button
            type="button"
            onClick={handleRunBatch}
            className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500 px-5 py-3.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 active:scale-[0.98]"
          >
            <Sparkles className="h-4 w-4" />
            Process {queue.length} Queued File{queue.length === 1 ? '' : 's'}
          </button>
        </section>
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
