'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Images, Share2, Download, Trash2 } from 'lucide-react';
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
    <article className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619]">
      <div className="bg-black">
        {isVideo ? (
          <video
            src={url}
            controls
            playsInline
            className="max-h-60 w-full object-contain"
          />
        ) : (
          <img
            src={url}
            alt={item.outputName}
            className="max-h-60 w-full object-contain"
          />
        )}
      </div>

      <div className="p-4 space-y-3">
        <div className="min-w-0">
          <p className="truncate text-[14px] font-medium text-[#f3f4f6]">{item.outputName}</p>
          <p className="mt-0.5 text-[12px] text-[#9ca3af] tabular-nums">
            {formatBytes(item.outputSize)}
            {item.width && item.height ? ` · ${item.width}×${item.height}` : ''}
            {item.durationSec !== undefined ? ` · ${formatDuration(item.durationSec)}` : ''}
            {` · ${item.presetOrMode}`}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!canShare}
            onClick={handleShare}
            className={`flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-[13px] font-medium transition-colors ${
              canShare
                ? 'bg-[#159969] text-white hover:bg-[#18ad77]'
                : 'bg-[#1b1e22] text-[#737b86] cursor-not-allowed'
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
            className="flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-[#1b1e22] px-3 text-[13px] font-medium text-[#f3f4f6] hover:bg-[#23272c]"
          >
            <Download className="h-3.5 w-3.5" />
            Save
          </button>
          <button
            type="button"
            onClick={() => onDelete(item.id)}
            aria-label={`Delete ${item.outputName}`}
            className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl border border-white/[0.09] bg-[#1b1e22] text-[#9ca3af] hover:text-[#e05252]"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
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
    <div className="space-y-5">
      <header className="space-y-1">
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#f3f4f6]">
          Local Gallery
        </h1>
        <p className="text-[13px] text-[#9ca3af]">
          Processed media stored privately on this device
        </p>
      </header>

      {statusMsg && (
        <div className="rounded-xl border border-[#159969]/30 bg-[#159969]/10 px-3.5 py-2.5 text-[13px] text-[#9ae6c5]">
          {statusMsg}
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-white/[0.08] bg-[#141619] p-8 text-center text-[13px] text-[#9ca3af]">
          Loading local exports…
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-white/[0.08] bg-[#141619] p-8 text-center space-y-3.5">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-[#1b1e22] text-[#9ca3af]">
            <Images className="h-5 w-5 stroke-[1.75]" />
          </div>
          <div className="space-y-1">
            <p className="text-[15px] font-medium text-[#f3f4f6]">No saved exports yet</p>
            <p className="mx-auto max-w-xs text-[13px] leading-[1.45] text-[#9ca3af]">
              Processed videos and photos appear here for quick re-sharing when local gallery saving
              is enabled.
            </p>
          </div>
          <div className="flex justify-center gap-2.5 pt-1">
            <Link
              href="/tools/video"
              className="inline-flex min-h-[42px] items-center rounded-xl bg-[#159969] px-4 text-[13px] font-medium text-white"
            >
              Optimize Video
            </Link>
            <Link
              href="/tools/photo"
              className="inline-flex min-h-[42px] items-center rounded-xl border border-white/[0.1] bg-[#1b1e22] px-4 text-[13px] font-medium text-[#f3f4f6]"
            >
              Optimize Photo
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-3.5">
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
