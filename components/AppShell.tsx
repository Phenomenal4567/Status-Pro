'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Home, Images, Clock, Settings, WifiOff, RefreshCw } from 'lucide-react';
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
    <div className="min-h-dvh flex flex-col bg-[#0b0c0e] text-[#f3f4f6]">
      <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-[#0b0c0e]/92 backdrop-blur-md pt-safe">
        <div className="mx-auto flex h-12 max-w-lg items-center justify-between px-4">
          <Link href="/" className="flex items-center gap-2.5 focus:outline-none">
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
              className="shrink-0"
            >
              <rect
                x="1"
                y="1"
                width="22"
                height="22"
                rx="6"
                fill="#141619"
                stroke="rgba(255,255,255,0.12)"
                strokeWidth="1"
              />
              <circle
                cx="12"
                cy="12"
                r="6.5"
                stroke="rgba(255,255,255,0.14)"
                strokeWidth="1.75"
              />
              <path
                d="M12 5.5A6.5 6.5 0 1 1 6.37 15.25"
                stroke="#2cc289"
                strokeWidth="1.75"
                strokeLinecap="round"
              />
              <path d="M10.5 9.4L14.8 12L10.5 14.6V9.4Z" fill="#f3f4f6" />
            </svg>
            <span className="text-[15px] font-semibold tracking-[-0.015em] text-[#f3f4f6]">
              StatusPro
            </span>
          </Link>

          <div className="flex items-center gap-2">
            {!isOnline ? (
              <span
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#d99b26]/30 bg-[#d99b26]/10 px-2 py-0.5 text-[11px] font-medium text-[#e5b34c]"
                title="Working offline — all processing runs locally on this device"
              >
                <WifiOff className="h-3 w-3" />
                Offline
              </span>
            ) : (
              <span className="text-[11px] font-medium text-[#737b86]">On-Device</span>
            )}
          </div>
        </div>

        {updateAvailable && (
          <div className="mx-auto max-w-lg px-4 pb-2.5">
            <button
              type="button"
              onClick={applyUpdate}
              className="flex min-h-[38px] w-full items-center justify-center gap-2 rounded-xl border border-[#159969]/35 bg-[#159969]/12 px-3 py-1.5 text-[12px] font-medium text-[#8be5be] transition-colors active:bg-[#159969]/20"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Update available — Tap to reload
            </button>
          </div>
        )}
      </header>

      <main className="mx-auto w-full max-w-lg flex-1 px-4 pt-5 pb-nav-safe">
        {children}
      </main>

      <nav
        aria-label="Primary Navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.08] bg-[#0e1013]/95 backdrop-blur-md pb-safe"
      >
        <div className="mx-auto grid max-w-lg grid-cols-4 px-2 pt-1.5">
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
                className={`flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl px-2 py-1 transition-colors ${
                  active
                    ? 'text-[#2cc289]'
                    : 'text-[#8b939e] hover:text-[#d1d5db] active:text-white'
                }`}
              >
                <Icon className={`h-[20px] w-[20px] ${active ? 'stroke-[2.15]' : 'stroke-[1.7]'}`} />
                <span className="text-[10px] font-medium tracking-[0.01em]">{label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
