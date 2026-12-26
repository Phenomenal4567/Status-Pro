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
  if (tool === 'photo') return <ImageIcon className="h-4 w-4 text-emerald-400" />;
  if (tool === 'splitter') return <Scissors className="h-4 w-4 text-emerald-400" />;
  if (tool === 'editor') return <SlidersHorizontal className="h-4 w-4 text-emerald-400" />;
  if (tool === 'batch') return <Layers className="h-4 w-4 text-emerald-400" />;
  return <Film className="h-4 w-4 text-emerald-400" />;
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
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-white">Export History</h1>
          <p className="text-xs text-zinc-400">
            Local processing log stored strictly on this device
          </p>
        </div>

        {records.length > 0 && (
          <button
            type="button"
            onClick={handleClearAll}
            className="rounded-xl border border-red-400/25 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 active:scale-95"
          >
            Clear All
          </button>
        )}
      </div>

      {loading ? (
        <div className="rounded-3xl border border-white/[0.08] bg-[#131817] p-8 text-center text-xs text-zinc-400">
          Loading history…
        </div>
      ) : records.length === 0 ? (
        <div className="rounded-3xl border border-white/[0.08] bg-[#131817] p-8 text-center space-y-2">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-400">
            <Clock className="h-5 w-5" />
          </div>
          <p className="text-sm font-semibold text-white">No exports logged yet</p>
          <p className="text-xs text-zinc-400">
            Every completed optimization, split, or edit appears here with file-size deltas and
            engine details.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {records.map((rec) => {
            const deltaPct =
              rec.originalSize > 0
                ? Math.round(((rec.outputSize - rec.originalSize) / rec.originalSize) * 100)
                : null;
            return (
              <article
                key={rec.id}
                className="rounded-3xl border border-white/[0.08] bg-[#131817] p-4 space-y-2"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/12">
                      <ToolIcon tool={rec.tool} />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-white">{rec.outputName}</p>
                      <p className="truncate text-[11px] text-zinc-400">
                        Source: {rec.originalName}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteOne(rec.id)}
                    aria-label={`Delete history item ${rec.outputName}`}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-zinc-400 hover:bg-white/[0.06] hover:text-red-300"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  <span className="rounded-full bg-white/[0.05] px-2.5 py-0.5 text-zinc-200">
                    {formatBytes(rec.originalSize)} → {formatBytes(rec.outputSize)}
                    {deltaPct !== null ? ` (${deltaPct <= 0 ? `${deltaPct}%` : `+${deltaPct}%`})` : ''}
                  </span>
                  <span className="rounded-full bg-emerald-500/12 px-2.5 py-0.5 text-emerald-300">
                    {rec.presetOrMode}
                  </span>
                  <span className="rounded-full bg-white/[0.05] px-2.5 py-0.5 text-zinc-300">
                    {rec.engineUsed}
                  </span>
                  {rec.width && rec.height && (
                    <span className="rounded-full bg-white/[0.05] px-2.5 py-0.5 text-zinc-300">
                      {rec.width}×{rec.height}
                    </span>
                  )}
                  {rec.durationSec !== undefined && (
                    <span className="rounded-full bg-white/[0.05] px-2.5 py-0.5 text-zinc-300">
                      {formatDuration(rec.durationSec)}
                    </span>
                  )}
                </div>

                {rec.notes && (
                  <p className="text-[11px] leading-relaxed text-zinc-400">{rec.notes}</p>
                )}

                <p className="text-[10px] text-zinc-500">
                  {new Date(rec.createdAt).toLocaleString()}
                  {rec.hasStoredBlob ? ' • Saved in Local Gallery' : ' • Metadata only'}
                </p>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
