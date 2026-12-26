'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Images, Share2, Download, Trash2, ShieldCheck, AlertCircle } from 'lucide-react';
import { deleteExport, listExports, type ExportRecord } from '@/lib/storage/db';
import { formatBytes, formatDuration } from '@/lib/media/naming';
import { blobToFile, canShareFiles, downloadBlob, shareMediaFiles } from '@/lib/sharing/share';

function GalleryItemCard({
  item,
  onDelete,
  onStatus,
}: {
  item: ExportRecord;
  onDelete: (id: string) => void;
  onStatus: (msg: string) => void;
}) {
  const url = useMemo(() => (item.blob ? URL.createObjectURL(item.blob) : null), [item.blob]);

  useEffect(() => {
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [url]);

  if (!item.blob || !url) return null;

  const isVideo = item.mimeType.startsWith('video/');
  const file = blobToFile(item.blob, item.outputName);
  const canShare = canShareFiles([file]);

  const handleShare = async () => {
    try {
      const res = await shareMediaFiles([file], { title: item.outputName });
      onStatus(res.message);
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Unable to share this file.');
    }
  };

  return (
    <article className="rounded-3xl border border-white/[0.08] bg-[#131817] p-3.5 space-y-3">
      {isVideo ? (
        <video
          src={url}
          controls
          playsInline
          className="max-h-60 w-full rounded-2xl bg-black object-contain"
        />
      ) : (
        <img
          src={url}
          alt={item.outputName}
          className="max-h-60 w-full rounded-2xl bg-black/50 object-contain"
        />
      )}

      <div className="space-y-0.5">
        <p className="truncate text-sm font-semibold text-white">{item.outputName}</p>
        <p className="text-[11px] text-zinc-400">
          {formatBytes(item.outputSize)}
          {item.width && item.height ? ` • ${item.width}×${item.height}` : ''}
          {item.durationSec !== undefined ? ` • ${formatDuration(item.durationSec)}` : ''}
          {` • ${item.presetOrMode}`}
        </p>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={!canShare}
          onClick={handleShare}
          className={`flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-2xl px-3 text-xs font-semibold ${
            canShare
              ? 'bg-emerald-500 text-zinc-950 active:scale-[0.98]'
              : 'bg-white/[0.05] text-zinc-500 cursor-not-allowed'
          }`}
        >
          <Share2 className="h-3.5 w-3.5" />
          Share
        </button>
        <button
          type="button"
          onClick={() => {
            downloadBlob(item.blob!, item.outputName);
            onStatus(`Saved "${item.outputName}".`);
          }}
          className="flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-2xl border border-white/10 bg-white/[0.04] px-3 text-xs font-semibold text-white active:scale-[0.98]"
        >
          <Download className="h-3.5 w-3.5" />
          Save
        </button>
        <button
          type="button"
          onClick={() => onDelete(item.id)}
          aria-label={`Delete ${item.outputName}`}
          className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-2xl border border-red-400/20 bg-red-500/10 text-red-300 active:scale-95"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </article>
  );
}

export default function GalleryPage() {
  const [items, setItems] = useState<ExportRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    listExports()
      .then((all) => {
        if (!active) return;
        setItems(all.filter((r) => r.hasStoredBlob && Boolean(r.blob)));
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleDelete = async (id: string) => {
    await deleteExport(id);
    setItems((prev) => prev.filter((x) => x.id !== id));
    setStatusMsg('Removed item from local gallery.');
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-white">Local Gallery</h1>
          <p className="text-xs text-zinc-400">
            Processed media kept privately in your browser&apos;s IndexedDB
          </p>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.05] px-2.5 py-1 text-[11px] text-zinc-300">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
          On-Device
        </span>
      </div>

      {statusMsg && (
        <div className="flex items-start gap-2 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-3 text-xs text-emerald-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {loading ? (
        <div className="rounded-3xl border border-white/[0.08] bg-[#131817] p-8 text-center text-xs text-zinc-400">
          Loading local exports…
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-3xl border border-white/[0.08] bg-[#131817] p-8 text-center space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-400">
            <Images className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-semibold text-white">No saved exports yet</p>
            <p className="mt-1 text-xs text-zinc-400">
              Optimize a video or photo and StatusPro will show ready-to-share outputs here (when
              local gallery saving is enabled in Settings).
            </p>
          </div>
          <div className="flex justify-center gap-2 pt-1">
            <Link
              href="/tools/video"
              className="rounded-2xl bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-zinc-950"
            >
              Optimize Video
            </Link>
            <Link
              href="/tools/photo"
              className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-xs font-semibold text-white"
            >
              Optimize Photo
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <GalleryItemCard
              key={item.id}
              item={item}
              onDelete={handleDelete}
              onStatus={setStatusMsg}
            />
          ))}
        </div>
      )}
    </div>
  );
}
