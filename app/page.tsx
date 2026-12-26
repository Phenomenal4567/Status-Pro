import React from 'react';
import Link from 'next/link';
import {
  Film,
  Image as ImageIcon,
  Scissors,
  SlidersHorizontal,
  Layers,
  ChevronRight,
} from 'lucide-react';
import { IosInstallGuide } from '@/components/IosInstallGuide';
import { AbandonedJobNotice } from '@/components/AbandonedJobNotice';

const PRIMARY_TOOLS = [
  {
    href: '/tools/video',
    title: 'Video Optimizer',
    description: 'Prepare sharp MP4 video for WhatsApp Status or remux original quality.',
    icon: Film,
    featured: true,
  },
  {
    href: '/tools/photo',
    title: 'Photo Optimizer',
    description: 'Optimize JPEG, PNG, WebP, or HEIC photos with EXIF and alpha safety.',
    icon: ImageIcon,
    featured: false,
  },
  {
    href: '/tools/splitter',
    title: 'Video Splitter',
    description: 'Split long clips into 30s or 60s sequential Status parts.',
    icon: Scissors,
    featured: false,
  },
  {
    href: '/tools/editor',
    title: 'Video Editor',
    description: 'Trim, crop, rotate, and frame to 9:16, 1:1, or 16:9.',
    icon: SlidersHorizontal,
    featured: false,
  },
] as const;

export default function HomePage() {
  return (
    <div className="space-y-6">
      <header className="space-y-1.5 pt-1">
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] leading-[1.2] text-[#f3f4f6]">
          Prepare media for WhatsApp Status
        </h1>
        <p className="text-[14px] leading-[1.45] text-[#9ca3af]">
          Optimize, split, and frame videos and photos locally on your device.
        </p>
      </header>

      <AbandonedJobNotice />

      {/* Core WhatsApp Status Workflows */}
      <section aria-label="Core Tools" className="space-y-3">
        {/* Featured Primary Action: Video Optimizer */}
        {(() => {
          const primary = PRIMARY_TOOLS[0];
          const Icon = primary.icon;
          return (
            <Link
              href={primary.href}
              className="group flex items-center gap-3.5 rounded-2xl border border-[#159969]/35 bg-[#141619] p-4 transition-colors hover:border-[#2cc289]/50 hover:bg-[#181b1f] active:bg-[#1b1e22]"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#159969] text-white">
                <Icon className="h-5 w-5 stroke-[1.9]" />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[#f3f4f6]">
                  {primary.title}
                </h2>
                <p className="mt-0.5 text-[13px] leading-[1.4] text-[#9ca3af]">
                  {primary.description}
                </p>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-[#737b86] transition-transform group-hover:translate-x-0.5 group-hover:text-[#f3f4f6]" />
            </Link>
          );
        })()}

        {/* Grouped inset list for Photo, Splitter, Editor */}
        <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619] divide-y divide-white/[0.07]">
          {PRIMARY_TOOLS.slice(1).map(({ href, title, description, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className="group flex min-h-[72px] items-center gap-3.5 px-4 py-3.5 transition-colors hover:bg-[#181b1f] active:bg-[#1b1e22]"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1b1e22] text-[#2cc289] border border-white/[0.06]">
                <Icon className="h-[18px] w-[18px] stroke-[1.85]" />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="text-[15px] font-medium tracking-[-0.01em] text-[#f3f4f6]">
                  {title}
                </h2>
                <p className="mt-0.5 text-[13px] leading-[1.35] text-[#9ca3af]">{description}</p>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-[#737b86] transition-transform group-hover:translate-x-0.5 group-hover:text-[#d1d5db]" />
            </Link>
          ))}
        </div>
      </section>

      {/* Secondary Workflow */}
      <section aria-label="Batch Workflow" className="space-y-2">
        <h2 className="px-1 text-[12px] font-medium uppercase tracking-[0.06em] text-[#737b86]">
          Batch Queue
        </h2>
        <Link
          href="/tools/batch"
          className="group flex min-h-[64px] items-center gap-3.5 rounded-2xl border border-white/[0.08] bg-[#141619] px-4 py-3.5 transition-colors hover:bg-[#181b1f] active:bg-[#1b1e22]"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1b1e22] text-[#9ca3af] border border-white/[0.06]">
            <Layers className="h-[18px] w-[18px] stroke-[1.85]" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-[15px] font-medium tracking-[-0.01em] text-[#f3f4f6]">
              Batch Processing
            </h3>
            <p className="mt-0.5 text-[13px] leading-[1.35] text-[#9ca3af]">
              Optimize multiple photos and videos sequentially.
            </p>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-[#737b86] transition-transform group-hover:translate-x-0.5 group-hover:text-[#d1d5db]" />
        </Link>
      </section>

      <IosInstallGuide />

      <p className="px-1 text-center text-[12px] text-[#737b86]">
        100% on-device processing · Works offline · No accounts or uploads
      </p>
    </div>
  );
}
