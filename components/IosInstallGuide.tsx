'use client';

import React, { useState } from 'react';
import { Share, PlusSquare, Check, Smartphone, ChevronDown, ChevronUp } from 'lucide-react';
import { usePwa } from './PwaProvider';

export function IosInstallGuide({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const { isStandalone, isIosSafari } = usePwa();
  const [open, setOpen] = useState(defaultOpen);

  if (isStandalone) {
    return (
      <div className="flex items-center gap-2.5 rounded-2xl border border-white/[0.08] bg-[#141619] px-4 py-3 text-[13px] text-[#9ca3af]">
        <Check className="h-4 w-4 shrink-0 text-[#2cc289]" />
        <span>Installed as a Home Screen app. Ready for offline use.</span>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-[54px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors active:bg-white/[0.03]"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#1b1e22] text-[#9ca3af]">
            <Smartphone className="h-4 w-4 stroke-[1.75]" />
          </span>
          <div className="min-w-0">
            <p className="text-[14px] font-medium text-[#f3f4f6]">Add to iPhone Home Screen</p>
            <p className="truncate text-[12px] text-[#737b86]">
              {isIosSafari
                ? 'Safari detected — install for full-screen offline use'
                : 'Open in iPhone Safari to install'}
            </p>
          </div>
        </div>
        {open ? (
          <ChevronUp className="h-4 w-4 shrink-0 text-[#737b86]" />
        ) : (
          <ChevronDown className="h-4 w-4 shrink-0 text-[#737b86]" />
        )}
      </button>

      {open && (
        <div className="border-t border-white/[0.07] px-4 py-3.5 space-y-3 text-[13px] text-[#9ca3af]">
          <ol className="space-y-2.5">
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 w-4 shrink-0 text-[12px] font-medium text-[#737b86] tabular-nums">
                1.
              </span>
              <span>
                Open StatusPro in <strong className="font-medium text-[#f3f4f6]">Safari</strong> on
                your iPhone while online.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 w-4 shrink-0 text-[12px] font-medium text-[#737b86] tabular-nums">
                2.
              </span>
              <span className="inline-flex flex-wrap items-center gap-1">
                Tap <Share className="inline h-3.5 w-3.5 text-[#2cc289]" />{' '}
                <strong className="font-medium text-[#f3f4f6]">Share</strong> in Safari&apos;s toolbar.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 w-4 shrink-0 text-[12px] font-medium text-[#737b86] tabular-nums">
                3.
              </span>
              <span className="inline-flex flex-wrap items-center gap-1">
                Tap <PlusSquare className="inline h-3.5 w-3.5 text-[#2cc289]" />{' '}
                <strong className="font-medium text-[#f3f4f6]">Add to Home Screen</strong>, then{' '}
                <strong className="font-medium text-[#f3f4f6]">Add</strong>.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 w-4 shrink-0 text-[12px] font-medium text-[#737b86] tabular-nums">
                4.
              </span>
              <span>
                Open once while online (and optionally cache the fallback engine in{' '}
                <strong className="font-medium text-[#f3f4f6]">Settings</strong>) for offline use.
              </span>
            </li>
          </ol>
        </div>
      )}
    </div>
  );
}
