'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Scissors,
  AlertTriangle,
  Play,
  Volume2,
  VolumeX,
  Info,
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
    setStage(`Preparing ${segments.length} segments…`);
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
              ? `Split ${segmentDuration}s (Keyframe Copy)`
              : `Split ${segmentDuration}s (Exact Re-encode)`,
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
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Link
          href="/"
          className="flex h-10 w-10 items-center justify-center rounded-2xl border border-white/[0.08] bg-[#131817] text-zinc-200 active:scale-95"
          aria-label="Back to Home"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-white">Video Splitter</h1>
          <p className="text-xs text-zinc-400">
            Split long videos into sequential WhatsApp Status parts
          </p>
        </div>
      </div>

      {!file && (
        <MediaDropzone
          accept="video/*,.mp4,.mov,.m4v,.webm,.mkv"
          title="Select a video to split"
          subtitle="Automatically calculates sequential Status segments (e.g., 30s or 60s) with synchronized audio."
          buttonLabel="Pick Video"
          onFilesSelected={handleSelectFiles}
        />
      )}

      {inspecting && (
        <div className="rounded-2xl border border-white/[0.08] bg-[#131817] p-4 text-center text-xs text-zinc-300">
          Inspecting video duration and tracks…
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-red-400/25 bg-red-500/10 p-3.5 text-xs text-red-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <p className="leading-relaxed">{error}</p>
        </div>
      )}

      {file && previewUrl && (
        <section className="rounded-3xl border border-white/[0.08] bg-[#131817] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-sm font-medium text-white">{file.name}</p>
            <button
              type="button"
              disabled={processing}
              onClick={handleReset}
              className="rounded-xl border border-white/10 px-2.5 py-1 text-[11px] font-medium text-zinc-300"
            >
              Change
            </button>
          </div>
          <video
            ref={videoRef}
            src={previewUrl}
            controls
            playsInline
            className="max-h-60 w-full rounded-2xl bg-black object-contain"
          />
          {metadata && (
            <p className="text-xs text-zinc-400">
              {metadata.width}×{metadata.height} • {formatDuration(metadata.durationSec)} •{' '}
              {formatBytes(metadata.size)} • {metadata.hasAudio ? 'Audio detected' : 'Silent'}
            </p>
          )}
        </section>
      )}

      {file && metadata && !processing && outputs.length === 0 && (
        <>
          <section className="rounded-3xl border border-white/[0.08] bg-[#131817] p-4 space-y-4 text-xs">
            <div className="space-y-2">
              <label className="block font-medium text-zinc-200">Segment Duration (seconds)</label>
              <div className="grid grid-cols-4 gap-2">
                {SEGMENT_PRESETS.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setSegmentDuration(sec)}
                    className={`min-h-[42px] rounded-xl border font-semibold ${
                      segmentDuration === sec
                        ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                        : 'border-white/[0.08] bg-[#0b0e0d] text-zinc-300'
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
                  className="min-h-[42px] rounded-xl border border-white/12 bg-[#0b0e0d] px-2.5 text-center font-mono text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <div className="flex justify-between">
                  <label className="font-medium text-zinc-300">Start Time</label>
                  <span className="font-mono text-emerald-300">{rangeStart.toFixed(1)}s</span>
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

              <div className="space-y-1.5">
                <div className="flex justify-between">
                  <label className="font-medium text-zinc-300">End Time</label>
                  <span className="font-mono text-emerald-300">{rangeEnd.toFixed(1)}s</span>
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

            <div className="space-y-2">
              <label className="block font-medium text-zinc-200">Cutting Method</label>
              <div className="grid grid-cols-1 gap-2">
                <button
                  type="button"
                  onClick={() => setSplitMode('exact-reencode')}
                  className={`rounded-2xl border p-3 text-left ${
                    splitMode === 'exact-reencode'
                      ? 'border-emerald-400/50 bg-emerald-500/10'
                      : 'border-white/[0.08] bg-[#0b0e0d]'
                  }`}
                >
                  <p className="font-semibold text-white">Exact Cuts (Re-Encode)</p>
                  <p className="mt-0.5 text-[11px] text-zinc-400">
                    Frame-accurate start &amp; end boundaries with synchronized audio. Uses
                    high-bitrate re-encoding (not lossless stream-copy).
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setSplitMode('keyframe-copy')}
                  className={`rounded-2xl border p-3 text-left ${
                    splitMode === 'keyframe-copy'
                      ? 'border-emerald-400/50 bg-emerald-500/10'
                      : 'border-white/[0.08] bg-[#0b0e0d]'
                  }`}
                >
                  <p className="font-semibold text-white">Stream Copy (Keyframe-Aligned)</p>
                  <p className="mt-0.5 text-[11px] text-zinc-400">
                    Copies original packets without re-encoding for zero quality loss. Cuts align to
                    the nearest keyframes, so clip lengths may differ slightly from requested
                    timestamps.
                  </p>
                </button>
              </div>
            </div>

            {metadata.isHdr && splitMode === 'exact-reencode' && (
              <label className="flex items-start gap-2.5 rounded-2xl border border-amber-400/25 bg-amber-500/10 p-3 text-[11px] text-amber-100 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowHdrToSdr}
                  onChange={(e) => setAllowHdrToSdr(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-emerald-500"
                />
                <span>
                  HDR video detected. Switch to <strong>Stream Copy</strong> to preserve HDR
                  untouched, or check this box to allow SDR conversion during exact re-encode cuts.
                </span>
              </label>
            )}

            <div className="grid grid-cols-2 gap-3">
              <select
                value={outputFormat}
                onChange={(e) => setOutputFormat(e.target.value as VideoOutputFormat)}
                aria-label="Output format"
                className="min-h-[44px] rounded-xl border border-white/10 bg-[#0b0e0d] px-3 text-xs text-white"
              >
                <option value="mp4">MP4 Output</option>
                <option value="mov">MOV Output</option>
              </select>

              {metadata.hasAudio && (
                <button
                  type="button"
                  onClick={() => setPreserveAudio((v) => !v)}
                  className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#0b0e0d] px-3 text-xs font-medium text-zinc-200"
                >
                  {preserveAudio ? (
                    <Volume2 className="h-4 w-4 text-emerald-400" />
                  ) : (
                    <VolumeX className="h-4 w-4 text-zinc-500" />
                  )}
                  {preserveAudio ? 'Audio On' : 'Muted'}
                </button>
              )}
            </div>
          </section>

          {/* Planned Segments Preview */}
          <section className="rounded-3xl border border-white/[0.08] bg-[#131817] p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-white">
                Planned Segments ({segments.length})
              </span>
              <span className="text-zinc-400">Tap a part to preview</span>
            </div>

            <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
              {segments.map((seg) => (
                <button
                  key={seg.index}
                  type="button"
                  onClick={() => handlePreviewSegment(seg.startSec)}
                  className="flex w-full items-center justify-between gap-2 rounded-2xl border border-white/[0.06] bg-[#0b0e0d] px-3 py-2.5 text-left text-xs active:bg-white/[0.04]"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-zinc-100">
                      {buildSplitSegmentName(file.name, seg.index, segments.length, outputFormat)}
                    </p>
                    <p className="text-[11px] text-zinc-400">
                      {formatDuration(seg.startSec)} – {formatDuration(seg.endSec)} (
                      {seg.durationSec.toFixed(1)}s)
                    </p>
                  </div>
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-400">
                    <Play className="h-3.5 w-3.5" />
                  </span>
                </button>
              ))}
            </div>

            {splitMode === 'keyframe-copy' && (
              <p className="flex items-start gap-1.5 text-[11px] text-zinc-400">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Actual stream-copy boundaries snap to nearby keyframes so video is never re-encoded.
                </span>
              </p>
            )}
          </section>

          <button
            type="button"
            disabled={segments.length === 0}
            onClick={handleSplit}
            className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500 px-5 py-3.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 active:scale-[0.98] disabled:opacity-50"
          >
            <Scissors className="h-4 w-4" />
            Split into {segments.length} Part{segments.length === 1 ? '' : 's'}
          </button>
        </>
      )}

      {processing && (
        <ProgressPanel
          progress={progress}
          stage={stage}
          engineLabel={engineLabel}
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
          title={`${outputs.length} Split Part${outputs.length === 1 ? '' : 's'} Ready`}
          onReset={handleReset}
        />
      )}
    </div>
  );
}
