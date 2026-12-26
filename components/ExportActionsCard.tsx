'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Share2,
  Download,
  Check,
  ChevronDown,
  ChevronUp,
  RotateCcw,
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
    <section className="rounded-2xl border border-white/[0.1] bg-[#141619] overflow-hidden">
      {/* Studio header */}
      <div className="flex items-center justify-between gap-3 border-b border-white/[0.07] px-4 py-3.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#159969]/18 text-[#2cc289]">
            <Check className="h-4 w-4 stroke-[2.25]" />
          </span>
          <div className="min-w-0">
            <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-[#f3f4f6]">{title}</h3>
            <p className="text-[12px] text-[#9ca3af] tabular-nums">
              {outputs.length === 1
                ? `${formatBytes(totalOutSize)}${
                    deltaPct !== null
                      ? ` (${deltaPct <= 0 ? `${deltaPct}%` : `+${deltaPct}%`} vs original)`
                      : ''
                  }`
                : `${outputs.length} files · ${formatBytes(totalOutSize)} total`}
            </p>
          </div>
        </div>
        {onReset && (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#1b1e22] px-2.5 text-[12px] font-medium text-[#d1d5db] active:bg-white/[0.08]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            New
          </button>
        )}
      </div>

      {/* Output previews */}
      <div className="divide-y divide-white/[0.07]">
        {outputs.map((item, idx) => {
          const isVideo = item.mimeType.startsWith('video/');
          const previewUrl = previewUrls[idx];
          return (
            <div key={`${item.filename}-${idx}`} className="p-4 space-y-3">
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
                  className="max-h-72 w-full rounded-xl bg-[#0b0c0e] object-contain"
                />
              )}

              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-medium text-[#f3f4f6]">{item.filename}</p>
                  <p className="mt-0.5 text-[12px] text-[#9ca3af] tabular-nums">
                    {formatBytes(item.blob.size)}
                    {item.width && item.height ? ` · ${item.width}×${item.height}` : ''}
                    {item.durationSec !== undefined ? ` · ${formatDuration(item.durationSec)}` : ''}
                    {` · ${item.engineUsed}`}
                  </p>
                </div>

                {outputs.length > 1 && (
                  <div className="flex shrink-0 items-center gap-1.5">
                    {shareSupported && (
                      <button
                        type="button"
                        onClick={() => handleShareSingle(idx)}
                        className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#159969]/18 text-[#2cc289] active:bg-[#159969]/28"
                        aria-label={`Share ${item.filename}`}
                      >
                        <Share2 className="h-4 w-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => downloadBlob(item.blob, item.filename)}
                      className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#1b1e22] text-[#d1d5db] border border-white/[0.08]"
                      aria-label={`Download ${item.filename}`}
                    >
                      <Download className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>

              {item.notes && (
                <p className="text-[12px] leading-[1.45] text-[#9ca3af]">{item.notes}</p>
              )}
            </div>
          );
        })}
      </div>

      {/* Primary export actions */}
      <div className="border-t border-white/[0.07] p-4 space-y-3">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={handleShareAll}
            disabled={!shareSupported}
            className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-4 text-[15px] font-medium transition-colors ${
              shareSupported
                ? 'bg-[#159969] text-white hover:bg-[#18ad77] active:bg-[#12855b]'
                : 'bg-[#1b1e22] text-[#737b86] cursor-not-allowed'
            }`}
          >
            <Share2 className="h-4 w-4" />
            {outputs.length > 1 ? `Share All (${outputs.length})` : 'Share to WhatsApp'}
          </button>

          <button
            type="button"
            onClick={handleDownloadAll}
            className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-white/[0.11] bg-[#1b1e22] px-4 text-[15px] font-medium text-[#f3f4f6] transition-colors hover:bg-[#23272c] active:bg-[#2a2f35]"
          >
            <Download className="h-4 w-4" />
            {outputs.length > 1 ? `Save All (${outputs.length})` : 'Save File'}
          </button>
        </div>

        {!shareSupported && (
          <p className="text-[12px] leading-[1.45] text-[#737b86]">
            Direct OS file sharing is unavailable in this browser. Save the file and attach it
            inside WhatsApp Status.
          </p>
        )}

        {shareStatus && (
          <div
            className={`rounded-xl border px-3 py-2.5 text-[12px] leading-[1.45] ${
              shareStatus.tone === 'success'
                ? 'border-[#159969]/30 bg-[#159969]/10 text-[#9ae6c5]'
                : shareStatus.tone === 'warning'
                  ? 'border-[#d99b26]/30 bg-[#d99b26]/10 text-[#e8be66]'
                  : 'border-white/[0.08] bg-[#101214] text-[#d1d5db]'
            }`}
          >
            {shareStatus.text}
          </div>
        )}

        {/* Collapsible WhatsApp instructions */}
        <div className="border-t border-white/[0.07] pt-2.5">
          <button
            type="button"
            onClick={() => setShowInstructions((v) => !v)}
            className="flex w-full items-center justify-between py-1 text-[13px] font-medium text-[#9ca3af] hover:text-[#f3f4f6]"
          >
            <span>How to post to WhatsApp Status</span>
            {showInstructions ? (
              <ChevronUp className="h-4 w-4 text-[#737b86]" />
            ) : (
              <ChevronDown className="h-4 w-4 text-[#737b86]" />
            )}
          </button>
          {showInstructions && (
            <ol className="mt-2 space-y-2 text-[12px] leading-[1.45] text-[#9ca3af]">
              {WHATSAPP_SHARING_STEPS.map((step, i) => (
                <li key={step} className="flex gap-2">
                  <span className="font-medium text-[#737b86] tabular-nums">{i + 1}.</span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </section>
  );
}
