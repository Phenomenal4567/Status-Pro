'use client';

import React, { useEffect, useState } from 'react';
import { Clock, Trash2, Film, Image as ImageIcon, Scissors, SlidersHorizontal, Layers } from 'lucide-react';
import {
  cleanupAbandonedJobs,
  clearAllExports,
  deleteExport,
  listExports,
  type ExportRecord,
  type MediaToolKind,
} from '@/lib/storage/db';
import { formatBytes, formatDuration } from '@/lib/media/naming';

function ToolIcon({ tool }: { tool: MediaToolKind }) {
  const cls = 'h-4 w-4 text-[#9ca3af]';
  if (tool === 'photo') return <ImageIcon className={cls} />;
  if (tool === 'splitter') return <Scissors className={cls} />;
  if (tool === 'editor') return <SlidersHorizontal className={cls} />;
  if (tool === 'batch') return <Layers className={cls} />;
  return <Film className={cls} />;
}

export default function HistoryPage() {
  const [records, setRecords] = useState<ExportRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    cleanupAbandonedJobs()
      .catch(() => {})
      .then(() => listExports())
      .then((list) => {
        if (active) setRecords(list);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleDeleteOne = async (id: string) => {
    await deleteExport(id);
    setRecords((prev) => prev.filter((r) => r.id !== id));
  };

  const handleClearAll = async () => {
    await clearAllExports();
    setRecords([]);
  };

  return (
    <div className="space-y-5">
      <header className="flex items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#f3f4f6]">History</h1>
          <p className="text-[13px] text-[#9ca3af]">Local export log on this device</p>
        </div>

        {records.length > 0 && (
          <button
            type="button"
            onClick={handleClearAll}
            className="text-[13px] font-medium text-[#e05252] hover:opacity-80"
          >
            Clear All
          </button>
        )}
      </header>

      {loading ? (
        <div className="rounded-2xl border border-white/[0.08] bg-[#141619] p-8 text-center text-[13px] text-[#9ca3af]">
          Loading history…
        </div>
      ) : records.length === 0 ? (
        <div className="rounded-2xl border border-white/[0.08] bg-[#141619] p-8 text-center space-y-2.5">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-[#1b1e22] text-[#9ca3af]">
            <Clock className="h-5 w-5 stroke-[1.75]" />
          </div>
          <p className="text-[15px] font-medium text-[#f3f4f6]">No exports logged</p>
          <p className="mx-auto max-w-xs text-[13px] leading-[1.45] text-[#9ca3af]">
            Completed optimizations, splits, and edits will appear here with size changes and
            engine info.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619] divide-y divide-white/[0.07]">
          {records.map((rec) => {
            const deltaPct =
              rec.originalSize > 0
                ? Math.round(((rec.outputSize - rec.originalSize) / rec.originalSize) * 100)
                : null;
            return (
              <article key={rec.id} className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#1b1e22]">
                      <ToolIcon tool={rec.tool} />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[14px] font-medium text-[#f3f4f6]">
                        {rec.outputName}
                      </p>
                      <p className="truncate text-[12px] text-[#737b86]">{rec.originalName}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteOne(rec.id)}
                    aria-label={`Delete history item ${rec.outputName}`}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#737b86] hover:bg-white/[0.05] hover:text-[#e05252]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <p className="text-[12px] text-[#9ca3af] tabular-nums">
                  {formatBytes(rec.originalSize)} → {formatBytes(rec.outputSize)}
                  {deltaPct !== null ? ` (${deltaPct <= 0 ? `${deltaPct}%` : `+${deltaPct}%`})` : ''}
                  {rec.width && rec.height ? ` · ${rec.width}×${rec.height}` : ''}
                  {rec.durationSec !== undefined ? ` · ${formatDuration(rec.durationSec)}` : ''}
                </p>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="rounded-md bg-[#159969]/15 px-2 py-0.5 font-medium text-[#2cc289]">
                    {rec.presetOrMode}
                  </span>
                  <span className="rounded-md bg-[#1b1e22] px-2 py-0.5 text-[#9ca3af]">
                    {rec.engineUsed}
                  </span>
                </div>

                {rec.notes && (
                  <p className="text-[12px] leading-[1.45] text-[#737b86]">{rec.notes}</p>
                )}

                <p className="text-[11px] text-[#737b86]">
                  {new Date(rec.createdAt).toLocaleString()}
                  {rec.hasStoredBlob ? ' · Saved in Gallery' : ' · Log only'}
                </p>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
