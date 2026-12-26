'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Home, Images, Clock, Settings, ShieldCheck, WifiOff, RefreshCw } from 'lucide-react';
import { usePwa } from './PwaProvider';

const NAV_ITEMS = [
  { href: '/', label: 'Home', icon: Home },
  { href: '/gallery', label: 'Gallery', icon: Images },
  { href: '/history', label: 'History', icon: Clock },
  { href: '/settings', label: 'Settings', icon: Settings },
] as const;

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { isOnline, updateAvailable, applyUpdate } = usePwa();

  return (
    <div className="min-h-dvh flex flex-col bg-[#090b0b] text-[#f4f7f6]">
      <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-[#090b0b]/85 backdrop-blur-xl pt-safe">
        <div className="mx-auto flex h-13 max-w-lg items-center justify-between px-4">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/15 ring-1 ring-emerald-400/30">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
            </span>
            <div>
              <span className="block text-[15px] font-semibold tracking-tight text-white">
                StatusPro
              </span>
              <span className="block text-[10px] font-medium text-zinc-400">
                On-Device Media Studio
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-2">
            {!isOnline && (
              <span
                className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-1 text-[11px] font-medium text-amber-300 ring-1 ring-amber-400/25"
                title="Working offline — all processing runs on your device"
              >
                <WifiOff className="h-3 w-3" />
                Offline
              </span>
            )}
            <span
              className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300 ring-1 ring-emerald-400/20"
              title="Zero uploads — private local processing"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Local
            </span>
          </div>
        </div>

        {updateAvailable && (
          <div className="mx-auto max-w-lg px-4 pb-2.5">
            <button
              type="button"
              onClick={applyUpdate}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-200 ring-1 ring-emerald-400/30 active:scale-[0.99]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              New StatusPro version ready — Tap to update
            </button>
          </div>
        )}
      </header>

      <main className="mx-auto w-full max-w-lg flex-1 px-4 pt-4 pb-nav-safe">
        {children}
      </main>

      <nav
        aria-label="Primary Navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.08] bg-[#0b0e0d]/92 backdrop-blur-xl pb-safe"
      >
        <div className="mx-auto grid max-w-lg grid-cols-4 px-2 pt-2">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active =
              href === '/'
                ? pathname === '/' || pathname.startsWith('/tools/')
                : pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-2xl px-2 py-1.5 transition-colors ${
                  active
                    ? 'text-emerald-400'
                    : 'text-zinc-400 hover:text-zinc-200 active:text-white'
                }`}
              >
                <Icon className={`h-5 w-5 ${active ? 'stroke-[2.25]' : 'stroke-[1.75]'}`} />
                <span className="text-[11px] font-medium tracking-tight">{label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
