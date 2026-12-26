'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { formatBytes, formatDuration } from '@/lib/media/naming';

export interface ProcessingSummaryMeta {
  filename: string;
  resolution?: string;
  durationSec?: number;
  originalSize?: number;
  presetLabel?: string;
  estimatedOutputBytes?: number | null;
  targetResolution?: string;
}

interface ProgressPanelProps {
  progress: number; // 0 to 1
  stage: string;
  engineLabel?: string;
  detail?: string;
  summary?: ProcessingSummaryMeta;
  onCancel?: () => void;
  cancelling?: boolean;
}

function formatEta(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 1) return '< 1s left';
  if (seconds < 60) return `~${Math.ceil(seconds)}s left`;
  const mins = Math.floor(seconds / 60);
  const secs = Math.ceil(seconds % 60);
  if (secs === 60) return `~${mins + 1}m left`;
  return `~${mins}m ${secs}s left`;
}

export function ProgressPanel({
  progress,
  stage,
  engineLabel,
  detail,
  summary,
  onCancel,
  cancelling = false,
}: ProgressPanelProps) {
  const pct = Math.max(0, Math.min(100, Math.round(progress * 100)));

  // Track real monotonic progress velocity to compute an honest ETA only once reliable
  const startedAtRef = useRef<number>(0);
  const baseProgressRef = useRef<number | null>(null);
  const baseTimeRef = useRef<number | null>(null);
  const emaRateRef = useRef<number | null>(null);
  const prevProgressRef = useRef<number>(0);
  const prevTimeRef = useRef<number>(0);

  const [elapsedSec, setElapsedSec] = useState(0);
  const [etaSec, setEtaSec] = useState<number | null>(null);

  useEffect(() => {
    startedAtRef.current = performance.now();
    baseProgressRef.current = null;
    baseTimeRef.current = null;
    emaRateRef.current = null;
    prevProgressRef.current = 0;
    prevTimeRef.current = startedAtRef.current;

    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((performance.now() - startedAtRef.current) / 1000));
    }, 500);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const now = performance.now();
    if (progress <= 0.05 || progress >= 0.99) {
      return;
    }

    // Anchor ETA baseline after initialization stage (> 6% progress) so WASM/setup time doesn't skew ETA
    if (baseProgressRef.current === null && progress >= 0.06) {
      baseProgressRef.current = progress;
      baseTimeRef.current = now;
      prevProgressRef.current = progress;
      prevTimeRef.current = now;
      return;
    }

    const dtSec = (now - prevTimeRef.current) / 1000;
    const dp = progress - prevProgressRef.current;

    if (dp > 0.005 && dtSec >= 0.25) {
      const instantRate = dp / dtSec; // progress units per second
      emaRateRef.current =
        emaRateRef.current === null
          ? instantRate
          : emaRateRef.current * 0.72 + instantRate * 0.28;
      prevProgressRef.current = progress;
      prevTimeRef.current = now;
    }

    const totalEncodeElapsed =
      baseTimeRef.current !== null ? (now - baseTimeRef.current) / 1000 : 0;
    const totalEncodeProgress =
      baseProgressRef.current !== null ? progress - baseProgressRef.current : 0;

    // Only surface ETA when enough real progress & time have elapsed for a trustworthy estimate
    if (totalEncodeElapsed >= 2.0 && totalEncodeProgress >= 0.04 && emaRateRef.current && emaRateRef.current > 0.0005) {
      const remaining = (1 - progress) / emaRateRef.current;
      if (Number.isFinite(remaining) && remaining > 0 && remaining < 3600) {
        setEtaSec(remaining);
      }
    }
  }, [progress]);

  return (
    <section
      role="status"
      aria-live="polite"
      className="rounded-2xl border border-white/[0.09] bg-[#141619] overflow-hidden"
    >
      {/* Selected media summary header */}
      {summary && (
        <div className="border-b border-white/[0.07] px-4 py-3.5 space-y-2.5">
          <div className="flex items-baseline justify-between gap-3">
            <p className="truncate text-[14px] font-medium text-[#f3f4f6]">{summary.filename}</p>
            {summary.presetLabel && (
              <span className="shrink-0 rounded-md bg-[#1b1e22] px-2 py-0.5 text-[11px] font-medium text-[#d1d5db]">
                {summary.presetLabel}
              </span>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2 text-[12px]">
            {summary.resolution && (
              <div>
                <span className="block text-[11px] text-[#737b86]">Source</span>
                <span className="font-medium text-[#d1d5db] tabular-nums">
                  {summary.resolution}
                  {summary.targetResolution && summary.targetResolution !== summary.resolution
                    ? ` → ${summary.targetResolution}`
                    : ''}
                </span>
              </div>
            )}
            {summary.durationSec !== undefined && (
              <div>
                <span className="block text-[11px] text-[#737b86]">Duration</span>
                <span className="font-medium text-[#d1d5db] tabular-nums">
                  {formatDuration(summary.durationSec)}
                </span>
              </div>
            )}
            {summary.originalSize !== undefined && (
              <div>
                <span className="block text-[11px] text-[#737b86]">
                  {summary.estimatedOutputBytes ? 'Size / Est.' : 'Original Size'}
                </span>
                <span className="font-medium text-[#d1d5db] tabular-nums">
                  {formatBytes(summary.originalSize)}
                  {summary.estimatedOutputBytes
                    ? ` → ~${formatBytes(summary.estimatedOutputBytes)}`
                    : ''}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Active progress readout */}
      <div className="p-4 space-y-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-[#2cc289]" />
            <div className="min-w-0">
              <p className="truncate text-[14px] font-medium text-[#f3f4f6]">{stage}</p>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[#737b86]">
                {engineLabel && <span>{engineLabel}</span>}
                {elapsedSec > 0 && (
                  <span className="tabular-nums">• {formatDuration(elapsedSec)} elapsed</span>
                )}
              </div>
            </div>
          </div>

          <div className="shrink-0 text-right">
            <span className="block text-[15px] font-semibold text-[#f3f4f6] tabular-nums">
              {pct}%
            </span>
            {etaSec !== null && pct < 98 && (
              <span className="block text-[11px] text-[#9ca3af] tabular-nums">
                {formatEta(etaSec)}
              </span>
            )}
          </div>
        </div>

        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
          <div
            className="h-full rounded-full bg-[#159969] transition-[width] duration-150"
            style={{ width: `${pct}%` }}
          />
        </div>

        {detail && <p className="text-[12px] leading-[1.45] text-[#737b86]">{detail}</p>}

        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            disabled={cancelling}
            className="flex min-h-[44px] w-full items-center justify-center rounded-xl border border-white/[0.1] bg-[#1b1e22] px-4 text-[14px] font-medium text-[#e05252] transition-colors hover:bg-[#e05252]/10 active:bg-[#e05252]/15 disabled:opacity-50"
          >
            {cancelling ? 'Cancelling…' : 'Cancel'}
          </button>
        )}
      </div>
    </section>
  );
}
