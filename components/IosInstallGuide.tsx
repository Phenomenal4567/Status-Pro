'use client';

import React, { useState } from 'react';
import { Share, PlusSquare, CheckCircle2, Smartphone, ChevronDown, ChevronUp } from 'lucide-react';
import { usePwa } from './PwaProvider';

export function IosInstallGuide({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const { isStandalone, isIosSafari } = usePwa();
  const [open, setOpen] = useState(defaultOpen);

  if (isStandalone) {
    return (
      <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/[0.06] p-3.5 text-xs text-emerald-200 flex items-center gap-2.5">
        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
        <span>
          Installed as a Home Screen app. StatusPro runs offline after initial asset caching.
        </span>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-[#131817] overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left active:bg-white/[0.03]"
      >
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-400">
            <Smartphone className="h-4 w-4" />
          </span>
          <div>
            <p className="text-sm font-medium text-white">Install on iPhone Home Screen</p>
            <p className="text-xs text-zinc-400">
              {isIosSafari
                ? 'Safari detected — install for full-screen offline use'
                : 'Open in iPhone Safari to install as a standalone PWA'}
            </p>
          </div>
        </div>
        {open ? (
          <ChevronUp className="h-4 w-4 shrink-0 text-zinc-400" />
        ) : (
          <ChevronDown className="h-4 w-4 shrink-0 text-zinc-400" />
        )}
      </button>

      {open && (
        <div className="border-t border-white/[0.06] px-4 py-3.5 space-y-3 text-xs text-zinc-300">
          <ol className="space-y-2.5">
            <li className="flex items-start gap-2.5">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-[11px] font-semibold text-emerald-300">
                1
              </span>
              <span>
                Open StatusPro in <strong>Safari</strong> on your iPhone while connected to the internet.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-[11px] font-semibold text-emerald-300">
                2
              </span>
              <span className="inline-flex flex-wrap items-center gap-1">
                Tap the Safari <Share className="inline h-3.5 w-3.5 text-emerald-400" />{' '}
                <strong>Share</strong> button in the bottom toolbar.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-[11px] font-semibold text-emerald-300">
                3
              </span>
              <span className="inline-flex flex-wrap items-center gap-1">
                Scroll down and tap <PlusSquare className="inline h-3.5 w-3.5 text-emerald-400" />{' '}
                <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-[11px] font-semibold text-emerald-300">
                4
              </span>
              <span>
                Launch StatusPro from your Home Screen once while online (and optionally pre-cache the fallback engine in <strong>Settings</strong>) so it works completely offline afterward.
              </span>
            </li>
          </ol>
          <p className="rounded-xl bg-white/[0.03] px-3 py-2 text-[11px] text-zinc-400">
            Note: First installation and initial asset caching require an internet connection. Once cached, your photos and videos are processed 100% locally on your iPhone.
          </p>
        </div>
      )}
    </div>
  );
}
