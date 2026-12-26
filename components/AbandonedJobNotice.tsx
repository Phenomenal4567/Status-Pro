'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { RotateCcw, X } from 'lucide-react';
import {
  cleanupAbandonedJobs,
  dismissAbandonedJobs,
  listAbandonedJobs,
  type JobRecord,
} from '@/lib/storage/db';

const TOOL_ROUTES: Record<JobRecord['tool'], string> = {
  video: '/tools/video',
  photo: '/tools/photo',
  splitter: '/tools/splitter',
  editor: '/tools/editor',
  batch: '/tools/batch',
};

export function AbandonedJobNotice() {
  const [jobs, setJobs] = useState<JobRecord[]>([]);

  useEffect(() => {
    let active = true;
    cleanupAbandonedJobs(5 * 60 * 1000)
      .then(() => listAbandonedJobs())
      .then((found) => {
        if (active && found.length > 0) {
          setJobs(found);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  if (jobs.length === 0) return null;
  const latest = jobs[0]!;

  const handleDismiss = async () => {
    await dismissAbandonedJobs();
    setJobs([]);
  };

  return (
    <div className="flex items-start justify-between gap-3 rounded-2xl border border-[#d99b26]/25 bg-[#d99b26]/[0.08] px-4 py-3 text-[13px]">
      <div className="flex items-start gap-2.5 min-w-0">
        <RotateCcw className="mt-0.5 h-4 w-4 shrink-0 text-[#e5b34c]" />
        <div className="min-w-0 space-y-1">
          <p className="font-medium text-[#f3f4f6]">Previous session interrupted</p>
          <p className="text-[12px] leading-[1.45] text-[#9ca3af]">
            &ldquo;{latest.fileName}&rdquo; stopped before finishing (for example, when Safari
            suspended the tab). Temporary files were cleaned up.
          </p>
          <Link
            href={TOOL_ROUTES[latest.tool]}
            onClick={() => void handleDismiss()}
            className="inline-block pt-0.5 text-[12px] font-medium text-[#2cc289] hover:underline"
          >
            Reopen tool to retry
          </Link>
        </div>
      </div>
      <button
        type="button"
        onClick={() => void handleDismiss()}
        aria-label="Dismiss interrupted job notice"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#9ca3af] hover:bg-white/[0.06]"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
