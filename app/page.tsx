import React from 'react';
import Link from 'next/link';
import {
  Film,
  Image as ImageIcon,
  Scissors,
  SlidersHorizontal,
  Layers,
  ChevronRight,
  Lock,
  Cpu,
  WifiOff,
} from 'lucide-react';
import { IosInstallGuide } from '@/components/IosInstallGuide';

const TOOLS = [
  {
    href: '/tools/video',
    title: 'Video Optimizer',
    description:
      'Maximize WhatsApp Status video clarity with native hardware WebCodecs or stream-copy remuxing.',
    badge: 'Primary',
    icon: Film,
  },
  {
    href: '/tools/photo',
    title: 'Photo Optimizer',
    description:
      'High-detail JPEG/WebP optimization, EXIF orientation preservation, transparency safety, and batch mode.',
    badge: 'Canvas',
    icon: ImageIcon,
  },
  {
    href: '/tools/splitter',
    title: 'Video Splitter',
    description:
      'Split long videos into sequential Status clips with keyframe-copy or frame-accurate re-encoding.',
    badge: '30s / Custom',
    icon: Scissors,
  },
  {
    href: '/tools/editor',
    title: 'Video Editor',
    description:
      'Trim, crop, rotate, and frame to 9:16, 1:1, or 16:9 with WYSIWYG composition preview.',
    badge: '9:16 • 1:1 • 16:9',
    icon: SlidersHorizontal,
  },
  {
    href: '/tools/batch',
    title: 'Batch Processing',
    description:
      'Queue multiple photos and videos with memory-safe local processing and multi-file export.',
    badge: 'Queue',
    icon: Layers,
  },
] as const;

export default function HomePage() {
  return (
    <div className="space-y-5">
      <section className="rounded-3xl border border-white/[0.08] bg-gradient-to-b from-[#141c1a] to-[#0f1312] p-5">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/12 px-2.5 py-1 text-[11px] font-medium text-emerald-300 ring-1 ring-emerald-400/20">
          Private • Offline-Ready • iPhone-First
        </div>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight text-white">
          Crisp WhatsApp Status media, processed on your iPhone.
        </h1>
        <p className="mt-2 text-xs leading-relaxed text-zinc-400">
          Prepare high-clarity videos and photos locally using browser-native WebCodecs, Mediabunny,
          and lazy-loaded FFmpeg.wasm fallback. Zero cloud uploads, zero accounts.
        </p>

        <div className="mt-4 grid grid-cols-3 gap-2">
          <div className="rounded-2xl bg-white/[0.03] p-2.5 border border-white/[0.06]">
            <Lock className="h-4 w-4 text-emerald-400" />
            <p className="mt-1.5 text-[11px] font-medium text-zinc-200">Zero Uploads</p>
            <p className="text-[10px] text-zinc-500">100% on-device</p>
          </div>
          <div className="rounded-2xl bg-white/[0.03] p-2.5 border border-white/[0.06]">
            <Cpu className="h-4 w-4 text-emerald-400" />
            <p className="mt-1.5 text-[11px] font-medium text-zinc-200">Hybrid Engine</p>
            <p className="text-[10px] text-zinc-500">WebCodecs + WASM</p>
          </div>
          <div className="rounded-2xl bg-white/[0.03] p-2.5 border border-white/[0.06]">
            <WifiOff className="h-4 w-4 text-emerald-400" />
            <p className="mt-1.5 text-[11px] font-medium text-zinc-200">Works Offline</p>
            <p className="text-[10px] text-zinc-500">After first cache</p>
          </div>
        </div>
      </section>

      <section aria-label="StatusPro Tools" className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Media Tools
          </h2>
          <span className="text-[11px] text-zinc-500">Lazy-loaded engines</span>
        </div>

        <div className="space-y-2.5">
          {TOOLS.map(({ href, title, description, badge, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className="group flex items-center gap-3.5 rounded-3xl border border-white/[0.08] bg-[#131817] p-4 transition-colors hover:border-emerald-500/30 hover:bg-[#171f1d] active:scale-[0.99]"
            >
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/12 text-emerald-400 ring-1 ring-emerald-400/20">
                <Icon className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h3 className="text-[15px] font-semibold text-white">{title}</h3>
                  <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-medium text-zinc-300">
                    {badge}
                  </span>
                </div>
                <p className="mt-0.5 text-xs leading-relaxed text-zinc-400">{description}</p>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-zinc-500 transition-transform group-hover:translate-x-0.5 group-hover:text-emerald-400" />
            </Link>
          ))}
        </div>
      </section>

      <IosInstallGuide />
    </div>
  );
}
