'use client';

import React from 'react';
import { Loader2, XCircle } from 'lucide-react';

interface ProgressPanelProps {
  progress: number; // 0 to 1
  stage: string;
  engineLabel?: string;
  detail?: string;
  onCancel?: () => void;
  cancelling?: boolean;
}

export function ProgressPanel({
  progress,
  stage,
  engineLabel,
  detail,
  onCancel,
  cancelling = false,
}: ProgressPanelProps) {
  const pct = Math.max(0, Math.min(100, Math.round(progress * 100)));

  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-3xl border border-emerald-500/25 bg-[#121816] p-4 space-y-3"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Loader2 className="h-5 w-5 shrink-0 animate-spin text-emerald-400" />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-white">{stage}</p>
            {engineLabel && (
              <p className="text-[11px] text-emerald-300/80">Engine: {engineLabel}</p>
            )}
          </div>
        </div>
        <span className="shrink-0 font-mono text-sm font-semibold text-emerald-300">{pct}%</span>
      </div>

      <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.08]">
        <div
          className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-emerald-300 transition-[width] duration-200"
          style={{ width: `${pct}%` }}
        />
      </div>

      {detail && <p className="text-xs text-zinc-400">{detail}</p>}

      {onCancel && (
        <button
          type="button"
          onClick={onCancel}
          disabled={cancelling}
          className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl border border-red-400/25 bg-red-500/10 px-4 py-2.5 text-xs font-semibold text-red-300 active:scale-[0.99] disabled:opacity-60"
        >
          <XCircle className="h-4 w-4" />
          {cancelling ? 'Cancelling…' : 'Cancel Processing'}
        </button>
      )}
    </div>
  );
}
