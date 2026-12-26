'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Share2,
  Download,
  CheckCircle2,
  Info,
  AlertCircle,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { formatBytes, formatDuration } from '@/lib/media/naming';
import {
  blobToFile,
  canShareFiles,
  downloadBlob,
  shareMediaFiles,
  WHATSAPP_SHARING_STEPS,
} from '@/lib/sharing/share';

export interface ExportOutputItem {
  blob: Blob;
  filename: string;
  mimeType: string;
  originalSize: number;
  width?: number;
  height?: number;
  durationSec?: number;
  engineUsed: string;
  notes?: string;
}

interface ExportActionsCardProps {
  outputs: ExportOutputItem[];
  title?: string;
  onReset?: () => void;
}

export function ExportActionsCard({
  outputs,
  title = 'Export Ready',
  onReset,
}: ExportActionsCardProps) {
  const [shareStatus, setShareStatus] = useState<{
    tone: 'neutral' | 'success' | 'warning';
    text: string;
  } | null>(null);
  const [showInstructions, setShowInstructions] = useState(false);

  const files = useMemo(
    () => outputs.map((o) => blobToFile(o.blob, o.filename)),
    [outputs],
  );

  const shareSupported = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return canShareFiles(files);
  }, [files]);

  const previewUrls = useMemo(() => {
    return outputs.map((o) => URL.createObjectURL(o.blob));
  }, [outputs]);

  useEffect(() => {
    return () => {
      for (const u of previewUrls) URL.revokeObjectURL(u);
    };
  }, [previewUrls]);

  const totalOutSize = outputs.reduce((acc, o) => acc + o.blob.size, 0);
  const totalOrigSize = outputs[0]?.originalSize ?? 0;
  const deltaPct =
    totalOrigSize > 0
      ? Math.round(((totalOutSize - totalOrigSize) / totalOrigSize) * 100)
      : null;

  const handleShareAll = async () => {
    setShareStatus(null);
    try {
      const result = await shareMediaFiles(files, {
        title: outputs.length === 1 ? outputs[0]?.filename : `StatusPro (${outputs.length} files)`,
      });
      if (result.status === 'sheet-completed') {
        setShareStatus({ tone: 'success', text: result.message });
      } else if (result.status === 'cancelled') {
        setShareStatus({ tone: 'neutral', text: result.message });
      } else {
        setShareStatus({ tone: 'warning', text: result.message });
      }
    } catch (err) {
      setShareStatus({
        tone: 'warning',
        text: err instanceof Error ? err.message : 'Unable to open share sheet. Use Save File instead.',
      });
    }
  };

  const handleShareSingle = async (idx: number) => {
    const file = files[idx];
    if (!file) return;
    setShareStatus(null);
    try {
      const result = await shareMediaFiles([file], { title: file.name });
      setShareStatus({
        tone: result.status === 'sheet-completed' ? 'success' : 'neutral',
        text: result.message,
      });
    } catch (err) {
      setShareStatus({
        tone: 'warning',
        text: err instanceof Error ? err.message : 'Unable to share this file.',
      });
    }
  };

  const handleDownloadAll = () => {
    outputs.forEach((out, i) => {
      setTimeout(() => {
        downloadBlob(out.blob, out.filename);
      }, i * 250);
    });
    setShareStatus({
      tone: 'neutral',
      text:
        outputs.length === 1
          ? `Saved "${outputs[0]?.filename}". Attach it inside WhatsApp Status to post.`
          : `Triggered downloads for ${outputs.length} files. Attach them inside WhatsApp Status in order.`,
    });
  };

  return (
    <section className="rounded-3xl border border-emerald-500/25 bg-[#121816] p-4 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
            <CheckCircle2 className="h-5 w-5" />
          </span>
          <div>
            <h3 className="text-base font-semibold text-white">{title}</h3>
            <p className="text-xs text-zinc-400">
              {outputs.length === 1
                ? `${formatBytes(totalOutSize)}${
                    deltaPct !== null
                      ? ` (${deltaPct <= 0 ? `${deltaPct}%` : `+${deltaPct}%`} vs original)`
                      : ''
                  }`
                : `${outputs.length} files • ${formatBytes(totalOutSize)} total`}
            </p>
          </div>
        </div>
        {onReset && (
          <button
            type="button"
            onClick={onReset}
            className="rounded-xl border border-white/10 px-3 py-1.5 text-xs font-medium text-zinc-300 active:bg-white/5"
          >
            New File
          </button>
        )}
      </div>

      {/* Output previews */}
      <div className="space-y-3">
        {outputs.map((item, idx) => {
          const isVideo = item.mimeType.startsWith('video/');
          const previewUrl = previewUrls[idx];
          return (
            <div
              key={`${item.filename}-${idx}`}
              className="rounded-2xl border border-white/[0.07] bg-[#0b0e0d] p-3 space-y-2.5"
            >
              {previewUrl && isVideo && (
                <video
                  src={previewUrl}
                  controls
                  playsInline
                  className="max-h-72 w-full rounded-xl bg-black object-contain"
                />
              )}
              {previewUrl && !isVideo && (
                <img
                  src={previewUrl}
                  alt={item.filename}
                  className="max-h-72 w-full rounded-xl bg-black/50 object-contain"
                />
              )}

              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <p className="truncate font-medium text-zinc-100">{item.filename}</p>
                  <p className="text-[11px] text-zinc-400">
                    {formatBytes(item.blob.size)}
                    {item.width && item.height ? ` • ${item.width}×${item.height}` : ''}
                    {item.durationSec !== undefined ? ` • ${formatDuration(item.durationSec)}` : ''}
                    {` • ${item.engineUsed}`}
                  </p>
                </div>

                {outputs.length > 1 && (
                  <div className="flex shrink-0 items-center gap-1.5">
                    {shareSupported && (
                      <button
                        type="button"
                        onClick={() => handleShareSingle(idx)}
                        className="rounded-xl bg-emerald-500/15 px-2.5 py-2 text-xs font-medium text-emerald-300"
                        aria-label={`Share ${item.filename}`}
                      >
                        <Share2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => downloadBlob(item.blob, item.filename)}
                      className="rounded-xl bg-white/[0.07] px-2.5 py-2 text-xs font-medium text-zinc-200"
                      aria-label={`Download ${item.filename}`}
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {item.notes && (
                <p className="rounded-xl bg-white/[0.03] px-2.5 py-2 text-[11px] text-zinc-300 leading-relaxed">
                  {item.notes}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {/* Primary actions */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <button
          type="button"
          onClick={handleShareAll}
          disabled={!shareSupported}
          className={`flex min-h-[48px] items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-semibold transition-transform active:scale-[0.98] ${
            shareSupported
              ? 'bg-emerald-500 text-zinc-950 hover:bg-emerald-400'
              : 'bg-white/[0.05] text-zinc-500 cursor-not-allowed'
          }`}
        >
          <Share2 className="h-4 w-4" />
          {outputs.length > 1 ? `Share All (${outputs.length})` : 'Share via iOS Sheet'}
        </button>

        <button
          type="button"
          onClick={handleDownloadAll}
          className="flex min-h-[48px] items-center justify-center gap-2 rounded-2xl border border-white/[0.12] bg-white/[0.04] px-4 py-3 text-sm font-semibold text-white hover:bg-white/[0.08] active:scale-[0.98]"
        >
          <Download className="h-4 w-4" />
          {outputs.length > 1 ? `Save All (${outputs.length})` : 'Save File'}
        </button>
      </div>

      {!shareSupported && (
        <p className="flex items-start gap-2 rounded-xl bg-white/[0.03] px-3 py-2 text-[11px] text-zinc-400">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-400" />
          <span>
            This browser does not support native multi-file Web Share for this payload. Use{' '}
            <strong>Save File</strong> and attach the saved output inside WhatsApp.
          </span>
        </p>
      )}

      {shareStatus && (
        <div
          className={`flex items-start gap-2 rounded-xl px-3 py-2.5 text-xs ${
            shareStatus.tone === 'success'
              ? 'bg-emerald-500/12 text-emerald-200 ring-1 ring-emerald-500/25'
              : shareStatus.tone === 'warning'
                ? 'bg-amber-500/12 text-amber-200 ring-1 ring-amber-500/25'
                : 'bg-white/[0.04] text-zinc-300'
          }`}
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{shareStatus.text}</span>
        </div>
      )}

      {/* WhatsApp posting instructions */}
      <div className="rounded-2xl border border-white/[0.06] bg-white/[0.02]">
        <button
          type="button"
          onClick={() => setShowInstructions((v) => !v)}
          className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-medium text-zinc-300"
        >
          <span>How to post to WhatsApp Status</span>
          {showInstructions ? (
            <ChevronUp className="h-4 w-4 text-zinc-400" />
          ) : (
            <ChevronDown className="h-4 w-4 text-zinc-400" />
          )}
        </button>
        {showInstructions && (
          <ol className="space-y-2 border-t border-white/[0.06] px-3.5 py-3 text-[11px] text-zinc-400">
            {WHATSAPP_SHARING_STEPS.map((step, i) => (
              <li key={step} className="flex gap-2">
                <span className="font-semibold text-emerald-400">{i + 1}.</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
