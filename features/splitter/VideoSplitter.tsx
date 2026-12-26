'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  AlertTriangle,
  Play,
  Check,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
} from 'lucide-react';
import { MediaDropzone } from '@/components/MediaDropzone';
import { ProgressPanel } from '@/components/ProgressPanel';
import { ExportActionsCard, type ExportOutputItem } from '@/components/ExportActionsCard';
import { inspectVideoMetadata, type VideoMetadata } from '@/lib/media/metadata';
import { buildSplitSegmentName, formatBytes, formatDuration } from '@/lib/media/naming';
import { calculateSplitSegments, type VideoOutputFormat } from '@/lib/media/presets';
import { processVideoSplit } from '@/lib/media/processor';
import { normalizeMediaError } from '@/lib/media/errors';
import { getUserSettings, recordExport } from '@/lib/storage/db';

const SEGMENT_PRESETS = [15, 30, 60] as const;

export function VideoSplitter() {
  const [file, setFile] = useState<File | null>(null);
  const [metadata, setMetadata] = useState<VideoMetadata | null>(null);
  const [inspecting, setInspecting] = useState(false);

  const [segmentDuration, setSegmentDuration] = useState<number>(30);
  const [rangeStart, setRangeStart] = useState<number>(0);
  const [rangeEnd, setRangeEnd] = useState<number>(0);
  const [splitMode, setSplitMode] = useState<'exact-reencode' | 'keyframe-copy'>('exact-reencode');
  const [preserveAudio, setPreserveAudio] = useState(true);
  const [outputFormat, setOutputFormat] = useState<VideoOutputFormat>('mp4');
  const [allowHdrToSdr, setAllowHdrToSdr] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [processing, setProcessing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState('');
  const [engineLabel, setEngineLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [outputs, setOutputs] = useState<ExportOutputItem[]>([]);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    getUserSettings()
      .then((s) => setSegmentDuration(s.defaultSplitSeconds))
      .catch(() => {});
  }, []);

  const previewUrl = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const segments = useMemo(() => {
    if (!metadata || metadata.durationSec <= 0) return [];
    return calculateSplitSegments({
      totalDurationSec: metadata.durationSec,
      segmentDurationSec: Math.max(1, segmentDuration),
      rangeStartSec: rangeStart,
      rangeEndSec: rangeEnd > rangeStart ? rangeEnd : metadata.durationSec,
    });
  }, [metadata, segmentDuration, rangeStart, rangeEnd]);

  const handleSelectFiles = async (files: File[]) => {
    const selected = files[0];
    if (!selected) return;
    setError(null);
    setOutputs([]);
    setFile(selected);
    setMetadata(null);
    setInspecting(true);
    setAllowHdrToSdr(false);

    try {
      const meta = await inspectVideoMetadata(selected);
      setMetadata(meta);
      setRangeStart(0);
      setRangeEnd(Number(meta.durationSec.toFixed(1)));
      setPreserveAudio(meta.hasAudio);
    } catch (err) {
      const norm = normalizeMediaError(err, 'CORRUPTED_MEDIA');
      setError(norm.userMessage);
    } finally {
      setInspecting(false);
    }
  };

  const handlePreviewSegment = (startSec: number) => {
    const el = videoRef.current;
    if (!el) return;
    el.currentTime = startSec;
    el.play().catch(() => {});
  };

  const handleSplit = async () => {
    if (!file || !metadata || segments.length === 0) return;

    setError(null);
    setOutputs([]);
    setProcessing(true);
    setCancelling(false);
    setProgress(0.02);
    setStage(`Preparing ${segments.length} parts…`);
    setEngineLabel('Detecting capabilities');

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const resList = await processVideoSplit({
        file,
        metadata,
        segmentDurationSec: Math.max(1, segmentDuration),
        rangeStartSec: rangeStart,
        rangeEndSec: rangeEnd,
        mode: splitMode,
        preserveAudio: metadata.hasAudio ? preserveAudio : false,
        outputFormat,
        allowHdrToSdrFallback: allowHdrToSdr,
        signal: controller.signal,
        onProgress: (overall, st, eng) => {
          setProgress(overall);
          setStage(st);
          setEngineLabel(eng);
        },
      });

      const items: ExportOutputItem[] = [];
      for (const r of resList) {
        const noteText = r.notes.join(' ');
        await recordExport({
          tool: 'splitter',
          originalName: file.name,
          outputName: r.filename,
          mimeType: r.mimeType,
          originalSize: r.originalSize,
          outputSize: r.outputSize,
          width: r.width,
          height: r.height,
          durationSec: r.durationSec,
          engineUsed: r.engineUsed,
          presetOrMode:
            splitMode === 'keyframe-copy'
              ? `Split ${segmentDuration}s (Stream Copy)`
              : `Split ${segmentDuration}s (Exact Cuts)`,
          notes: noteText,
          blob: r.blob,
        }).catch(() => {});

        items.push({
          blob: r.blob,
          filename: r.filename,
          mimeType: r.mimeType,
          originalSize: r.originalSize,
          width: r.width,
          height: r.height,
          durationSec: r.durationSec,
          engineUsed: r.engineUsed,
          notes: noteText,
        });
      }

      setOutputs(items);
    } catch (err) {
      const norm = normalizeMediaError(err, 'EXPORT_FAILED');
      setError(norm.userMessage);
    } finally {
      abortRef.current = null;
      setProcessing(false);
      setCancelling(false);
    }
  };

  const handleReset = () => {
    abortRef.current?.abort();
    setFile(null);
    setMetadata(null);
    setOutputs([]);
    setError(null);
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <Link
          href="/"
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/[0.09] bg-[#141619] text-[#d1d5db] transition-colors active:bg-[#1b1e22]"
          aria-label="Back to Home"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="text-[18px] font-semibold tracking-[-0.015em] text-[#f3f4f6]">
            Video Splitter
          </h1>
          <p className="text-[13px] text-[#9ca3af]">Split long clips into sequential Status parts</p>
        </div>
      </div>

      {!file && (
        <MediaDropzone
          accept="video/*,.mp4,.mov,.m4v,.webm,.mkv"
          title="Select a video to split"
          subtitle="Automatically divides long videos into 15s, 30s, 60s, or custom-length Status segments."
          buttonLabel="Choose Video"
          onFilesSelected={handleSelectFiles}
        />
      )}

      {inspecting && (
        <div className="rounded-2xl border border-white/[0.08] bg-[#141619] p-4 text-center text-[13px] text-[#9ca3af]">
          Inspecting duration and tracks…
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-[#e05252]/30 bg-[#e05252]/10 p-3.5 text-[13px] text-[#f5b4b4]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#e05252]" />
          <p className="leading-[1.45]">{error}</p>
        </div>
      )}

      {file && previewUrl && !processing && outputs.length === 0 && (
        <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619]">
          <div className="flex items-center justify-between gap-3 border-b border-white/[0.07] px-4 py-3">
            <p className="truncate text-[14px] font-medium text-[#f3f4f6]">{file.name}</p>
            <button
              type="button"
              onClick={handleReset}
              className="shrink-0 text-[13px] font-medium text-[#2cc289]"
            >
              Change
            </button>
          </div>
          <div className="bg-black">
            <video
              ref={videoRef}
              src={previewUrl}
              controls
              playsInline
              className="max-h-56 w-full object-contain"
            />
          </div>
          {metadata && (
            <div className="border-t border-white/[0.07] bg-[#101214] px-4 py-2 text-[12px] text-[#9ca3af] tabular-nums">
              {metadata.width}×{metadata.height} · {formatDuration(metadata.durationSec)} ·{' '}
              {formatBytes(metadata.size)} · {metadata.hasAudio ? 'Audio' : 'Silent'}
            </div>
          )}
        </section>
      )}

      {file && metadata && !processing && outputs.length === 0 && (
        <>
          <section className="rounded-2xl border border-white/[0.08] bg-[#141619] p-4 space-y-4">
            <div className="space-y-2">
              <label className="block text-[12px] font-medium text-[#9ca3af]">
                Part Length (seconds)
              </label>
              <div className="grid grid-cols-4 gap-2">
                {SEGMENT_PRESETS.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setSegmentDuration(sec)}
                    className={`min-h-[42px] rounded-xl border text-[13px] font-medium tabular-nums transition-colors ${
                      segmentDuration === sec
                        ? 'border-[#159969] bg-[#159969]/15 text-[#f3f4f6]'
                        : 'border-white/[0.09] bg-[#101214] text-[#9ca3af]'
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
                <input
                  type="number"
                  min={2}
                  max={600}
                  value={segmentDuration}
                  onChange={(e) => setSegmentDuration(Math.max(2, Number(e.target.value) || 30))}
                  aria-label="Custom segment duration in seconds"
                  className="min-h-[42px] rounded-xl border border-white/[0.11] bg-[#101214] px-2.5 text-center text-[13px] font-medium text-[#f3f4f6] tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-[12px] font-medium text-[#9ca3af]">Cutting Method</label>
              <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#101214] divide-y divide-white/[0.07]">
                {(
                  [
                    {
                      id: 'exact-reencode',
                      title: 'Exact Cuts (Re-Encode)',
                      desc: 'Frame-accurate boundaries with synced audio via high-bitrate encoding.',
                    },
                    {
                      id: 'keyframe-copy',
                      title: 'Stream Copy (Fastest)',
                      desc: 'Zero re-encoding loss; cuts snap to nearest keyframes.',
                    },
                  ] as const
                ).map((opt) => {
                  const selected = splitMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSplitMode(opt.id)}
                      className={`flex w-full items-start justify-between gap-3 px-3.5 py-3 text-left transition-colors ${
                        selected ? 'bg-[#159969]/[0.09]' : ''
                      }`}
                    >
                      <div className="space-y-0.5">
                        <p className="text-[13px] font-medium text-[#f3f4f6]">{opt.title}</p>
                        <p className="text-[12px] leading-[1.4] text-[#9ca3af]">{opt.desc}</p>
                      </div>
                      <span
                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                          selected
                            ? 'border-[#159969] bg-[#159969] text-white'
                            : 'border-white/[0.2]'
                        }`}
                      >
                        {selected && <Check className="h-3 w-3 stroke-[2.75]" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {metadata.isHdr && splitMode === 'exact-reencode' && (
              <label className="flex items-start gap-2.5 rounded-xl border border-[#d99b26]/30 bg-[#d99b26]/10 p-3 text-[12px] text-[#edd08a] cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowHdrToSdr}
                  onChange={(e) => setAllowHdrToSdr(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[#159969]"
                />
                <span>
                  HDR detected. Use <strong>Stream Copy</strong> to keep HDR untouched, or check
                  to allow SDR conversion during exact cuts.
                </span>
              </label>
            )}
          </section>

          {/* Progressive Disclosure: Range, Format & Audio */}
          <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619]">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="flex min-h-[48px] w-full items-center justify-between px-4 py-3 text-[14px] font-medium text-[#d1d5db]"
            >
              <span className="inline-flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-[#9ca3af]" />
                Range &amp; Output Options
              </span>
              {showAdvanced ? (
                <ChevronUp className="h-4 w-4 text-[#737b86]" />
              ) : (
                <ChevronDown className="h-4 w-4 text-[#737b86]" />
              )}
            </button>

            {showAdvanced && (
              <div className="border-t border-white/[0.07] p-4 space-y-4 text-[13px]">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <div className="flex justify-between text-[12px]">
                      <span className="text-[#9ca3af]">Start</span>
                      <span className="font-medium text-[#f3f4f6] tabular-nums">
                        {rangeStart.toFixed(1)}s
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(0.5, rangeEnd - 0.5)}
                      step={0.1}
                      value={rangeStart}
                      onChange={(e) => setRangeStart(Number(e.target.value))}
                      className="w-full"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[12px]">
                      <span className="text-[#9ca3af]">End</span>
                      <span className="font-medium text-[#f3f4f6] tabular-nums">
                        {rangeEnd.toFixed(1)}s
                      </span>
                    </div>
                    <input
                      type="range"
                      min={Math.min(metadata.durationSec, rangeStart + 0.5)}
                      max={metadata.durationSec}
                      step={0.1}
                      value={rangeEnd}
                      onChange={(e) => setRangeEnd(Number(e.target.value))}
                      className="w-full"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-[12px] font-medium text-[#9ca3af]">Format</label>
                    <select
                      value={outputFormat}
                      onChange={(e) => setOutputFormat(e.target.value as VideoOutputFormat)}
                      aria-label="Output format"
                      className="min-h-[44px] w-full rounded-xl border border-white/[0.1] bg-[#101214] px-3 text-[13px] text-[#f3f4f6]"
                    >
                      <option value="mp4">MP4</option>
                      <option value="mov">MOV</option>
                    </select>
                  </div>

                  {metadata.hasAudio && (
                    <div className="space-y-1.5">
                      <label className="block text-[12px] font-medium text-[#9ca3af]">Audio</label>
                      <button
                        type="button"
                        onClick={() => setPreserveAudio((v) => !v)}
                        className="flex min-h-[44px] w-full items-center justify-between rounded-xl border border-white/[0.1] bg-[#101214] px-3 text-[13px] text-[#f3f4f6]"
                      >
                        <span>{preserveAudio ? 'Preserve' : 'Muted'}</span>
                        <span
                          className={`h-2 w-2 rounded-full ${
                            preserveAudio ? 'bg-[#2cc289]' : 'bg-[#737b86]'
                          }`}
                        />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Planned Segments */}
          <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#141619]">
            <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3 text-[13px]">
              <span className="font-medium text-[#f3f4f6]">
                Planned Parts ({segments.length})
              </span>
              <span className="text-[12px] text-[#737b86]">Tap to preview</span>
            </div>

            <div className="max-h-56 divide-y divide-white/[0.07] overflow-y-auto">
              {segments.map((seg) => (
                <button
                  key={seg.index}
                  type="button"
                  onClick={() => handlePreviewSegment(seg.startSec)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-[#181b1f] active:bg-[#1b1e22]"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium text-[#f3f4f6]">
                      {buildSplitSegmentName(file.name, seg.index, segments.length, outputFormat)}
                    </p>
                    <p className="text-[12px] text-[#9ca3af] tabular-nums">
                      {formatDuration(seg.startSec)} – {formatDuration(seg.endSec)} (
                      {seg.durationSec.toFixed(1)}s)
                    </p>
                  </div>
                  <Play className="h-3.5 w-3.5 shrink-0 text-[#2cc289]" />
                </button>
              ))}
            </div>
          </section>

          <button
            type="button"
            disabled={segments.length === 0}
            onClick={handleSplit}
            className="flex min-h-[50px] w-full items-center justify-center rounded-xl bg-[#159969] px-5 text-[15px] font-medium text-white transition-colors hover:bg-[#18ad77] active:bg-[#12855b] disabled:opacity-45"
          >
            {`Split into ${segments.length} ${segments.length === 1 ? 'Part' : 'Parts'}`}
          </button>
        </>
      )}

      {processing && file && metadata && (
        <ProgressPanel
          progress={progress}
          stage={stage}
          engineLabel={engineLabel}
          summary={{
            filename: file.name,
            resolution: `${metadata.width}×${metadata.height}`,
            durationSec: metadata.durationSec,
            originalSize: metadata.size,
            presetLabel: `${segments.length} × ${segmentDuration}s`,
          }}
          onCancel={() => {
            setCancelling(true);
            abortRef.current?.abort();
          }}
          cancelling={cancelling}
        />
      )}

      {outputs.length > 0 && (
        <ExportActionsCard
          outputs={outputs}
          title={`${outputs.length} Part${outputs.length === 1 ? '' : 's'} Ready`}
          onReset={handleReset}
        />
      )}
    </div>
  );
}
