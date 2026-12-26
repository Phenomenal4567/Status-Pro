'use client';

import React, { useEffect, useRef, useState } from 'react';
import { inspectVideoMetadata } from '@/lib/media/metadata';
import { processVideoOptimize } from '@/lib/media/processor';
import { detectBrowserCapabilities, type BrowserCapabilities } from '@/lib/media/capabilities/detect';
import type { VideoPresetId } from '@/lib/media/presets';
import { formatBytes } from '@/lib/media/naming';

export interface BenchmarkCaseSpec {
  id: string;
  label: string;
  filename: string;
  preset: VideoPresetId;
  outputFormat?: 'mp4' | 'mov' | 'webm';
}

export interface BenchmarkCaseResult {
  id: string;
  label: string;
  filename: string;
  preset: VideoPresetId;
  status: 'ok' | 'error' | 'skipped';
  error?: string;
  originalSizeBytes: number;
  originalResolution?: string;
  originalFps?: number;
  originalCodec?: string | null;
  engineUsed?: string;
  streamCopied?: boolean;
  durationMs: number;
  inspectMs?: number;
  outputSizeBytes?: number;
  outputResolution?: string;
  outputFps?: number;
  audioPreserved?: boolean;
  audioStreamCopied?: boolean;
  hardwareAccelerated?: boolean;
  outputHasAudio?: boolean;
  outputAudioCodec?: string | null;
  peakHeapMb?: number | null;
  heapDeltaMb?: number | null;
  notes?: string[];
}

interface PerformanceWithMemory extends Performance {
  memory?: {
    usedJSHeapSize: number;
    totalJSHeapSize: number;
    jsHeapSizeLimit: number;
  };
}

function getHeapMb(): number | null {
  const perf = performance as PerformanceWithMemory;
  if (!perf.memory || !Number.isFinite(perf.memory.usedJSHeapSize)) return null;
  return Number((perf.memory.usedJSHeapSize / (1024 * 1024)).toFixed(2));
}

export default function BenchmarkPage() {
  const [status, setStatus] = useState('Idle');
  const [caps, setCaps] = useState<BrowserCapabilities | null>(null);
  const [results, setResults] = useState<BenchmarkCaseResult[]>([]);
  const [running, setRunning] = useState(false);
  const startedRef = useRef(false);

  useEffect(() => {
    detectBrowserCapabilities(true)
      .then(setCaps)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (startedRef.current) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('autorun') !== '1') return;
    const apiBase = params.get('api');
    if (!apiBase) return;
    startedRef.current = true;

    const runAutoSuite = async () => {
      const log = (msg: string) => {
        setStatus(msg);
        fetch(`${apiBase}/log`, { method: 'POST', body: msg }).catch(() => {});
      };
      try {
        setRunning(true);
        log('Loading benchmark suite manifest…');
        const detectedCaps = await detectBrowserCapabilities(true);
        setCaps(detectedCaps);
        log(`Capabilities: WebCodecs=${detectedCaps.hasWebCodecs}, avcEnc=${detectedCaps.codecs.avcEncode}, avcDec=${detectedCaps.codecs.avcDecode}, hevcDec=${detectedCaps.codecs.hevcDecode}, aacEnc=${detectedCaps.codecs.aacEncode}`);

      const manifestRes = await fetch(`${apiBase}/manifest`);
      const cases = (await manifestRes.json()) as BenchmarkCaseSpec[];
      const allResults: BenchmarkCaseResult[] = [];

      for (let idx = 0; idx < cases.length; idx++) {
        const spec = cases[idx]!;
        setStatus(`[${idx + 1}/${cases.length}] Fetching ${spec.filename}…`);

        let fileBlob: Blob;
        try {
          const resp = await fetch(`${apiBase}/fixture/${encodeURIComponent(spec.filename)}`);
          if (!resp.ok) {
            const skipped: BenchmarkCaseResult = {
              id: spec.id,
              label: spec.label,
              filename: spec.filename,
              preset: spec.preset,
              status: 'skipped',
              error: `Fixture missing (HTTP ${resp.status})`,
              originalSizeBytes: 0,
              durationMs: 0,
            };
            allResults.push(skipped);
            setResults([...allResults]);
            continue;
          }
          fileBlob = await resp.blob();
        } catch (err) {
          allResults.push({
            id: spec.id,
            label: spec.label,
            filename: spec.filename,
            preset: spec.preset,
            status: 'error',
            error: String(err),
            originalSizeBytes: 0,
            durationMs: 0,
          });
          setResults([...allResults]);
          continue;
        }

        const mime = spec.filename.endsWith('.mov') ? 'video/quicktime' : 'video/mp4';
        const file = new File([fileBlob], spec.filename, { type: mime });

        const startHeap = getHeapMb();
        let peakHeap = startHeap;
        const heapSampler = window.setInterval(() => {
          const h = getHeapMb();
          if (h !== null && (peakHeap === null || h > peakHeap)) {
            peakHeap = h;
          }
        }, 120);

        const tInspectStart = performance.now();
        try {
          setStatus(`[${idx + 1}/${cases.length}] Inspecting ${spec.label}…`);
          const meta = await inspectVideoMetadata(file);
          const inspectMs = Math.round(performance.now() - tInspectStart);

          setStatus(`[${idx + 1}/${cases.length}] Processing ${spec.label} (${spec.preset})…`);
          const tProcStart = performance.now();
          const caseAbort = new AbortController();
          let lastProgress = 0;
          let lastEngine = 'unknown';
          const caseTimeout = window.setTimeout(() => {
            caseAbort.abort();
          }, 120_000);
          let out;
          try {
            out = await processVideoOptimize({
              file,
              metadata: meta,
              preset: spec.preset,
              preserveAudio: meta.hasAudio,
              outputFormat: spec.outputFormat ?? 'mp4',
              allowFallbackFromOriginal: false,
              signal: caseAbort.signal,
              onProgress: (p, st, eng) => {
                lastProgress = p;
                lastEngine = eng;
                setStatus(
                  `[${idx + 1}/${cases.length}] ${spec.label}: ${Math.round(p * 100)}% (${eng} — ${st})`,
                );
              },
            });
          } catch (procErr) {
            if (caseAbort.signal.aborted) {
              throw new Error(
                `Timed out after 90s at ${Math.round(lastProgress * 100)}% on ${lastEngine}`,
              );
            }
            throw procErr;
          } finally {
            window.clearTimeout(caseTimeout);
          }
          const durationMs = Math.round(performance.now() - tProcStart);
          const endHeap = getHeapMb();
          if (endHeap !== null && (peakHeap === null || endHeap > peakHeap)) {
            peakHeap = endHeap;
          }

          // Inspect produced output metadata
          const outFile = new File([out.blob], out.filename, { type: out.mimeType });
          const outMeta = await inspectVideoMetadata(outFile);

          // Upload output bytes to local benchmark server for ffmpeg verification
          await fetch(`${apiBase}/output/${encodeURIComponent(spec.id)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/octet-stream' },
            body: out.blob,
          }).catch(() => {});

          const resItem: BenchmarkCaseResult = {
            id: spec.id,
            label: spec.label,
            filename: spec.filename,
            preset: spec.preset,
            status: 'ok',
            originalSizeBytes: file.size,
            originalResolution: `${meta.width}x${meta.height}`,
            originalFps: meta.fps,
            originalCodec: meta.videoCodec,
            engineUsed: out.engineUsed,
            streamCopied: out.streamCopied,
            durationMs,
            inspectMs,
            outputSizeBytes: out.outputSize,
            outputResolution: `${outMeta.width}x${outMeta.height}`,
            outputFps: outMeta.fps,
            audioPreserved: out.audioPreserved,
            audioStreamCopied: out.audioStreamCopied,
            hardwareAccelerated: out.hardwareAccelerated,
            outputHasAudio: outMeta.hasAudio,
            outputAudioCodec: outMeta.audioCodec,
            peakHeapMb: peakHeap,
            heapDeltaMb:
              startHeap !== null && peakHeap !== null
                ? Number((peakHeap - startHeap).toFixed(2))
                : null,
            notes: out.notes,
          };
          allResults.push(resItem);
          setResults([...allResults]);
          await fetch(`${apiBase}/progress`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(resItem),
          }).catch(() => {});
        } catch (err) {
          const resItem: BenchmarkCaseResult = {
            id: spec.id,
            label: spec.label,
            filename: spec.filename,
            preset: spec.preset,
            status: 'error',
            error: err instanceof Error ? err.message : String(err),
            originalSizeBytes: file.size,
            durationMs: Math.round(performance.now() - tInspectStart),
            peakHeapMb: peakHeap,
          };
          allResults.push(resItem);
          setResults([...allResults]);
          await fetch(`${apiBase}/progress`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(resItem),
          }).catch(() => {});
        } finally {
          window.clearInterval(heapSampler);
        }
      }

      setStatus('Benchmark complete.');
      setRunning(false);
      await fetch(`${apiBase}/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userAgent: navigator.userAgent,
          capabilities: detectedCaps,
          results: allResults,
        }),
      }).catch(() => {});
      } catch (fatalErr) {
        const msg = fatalErr instanceof Error ? fatalErr.stack || fatalErr.message : String(fatalErr);
        log(`FATAL: ${msg}`);
        await fetch(`${apiBase}/complete`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ error: msg, results: [] }),
        }).catch(() => {});
      }
    };

    void runAutoSuite();
  }, []);

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h1 className="text-lg font-semibold text-white">Video Processing Benchmark</h1>
        <p className="text-xs text-zinc-400">
          Repeatable on-device media benchmark harness. Status: <span className="text-emerald-400">{status}</span>
        </p>
      </div>

      {caps && (
        <div className="rounded-xl border border-white/10 bg-[#141517] p-3 text-xs text-zinc-300 space-y-1">
          <p>WebCodecs: {caps.hasWebCodecs ? 'Yes' : 'No'} | Workers: {caps.hasWebWorkers ? 'Yes' : 'No'}</p>
          <p>
            AVC Enc/Dec: {caps.codecs.avcEncode ? 'Y' : 'N'}/{caps.codecs.avcDecode ? 'Y' : 'N'} |
            HEVC Dec: {caps.codecs.hevcDecode ? 'Y' : 'N'} |
            AAC Enc/Dec: {caps.codecs.aacEncode ? 'Y' : 'N'}/{caps.codecs.aacDecode ? 'Y' : 'N'}
          </p>
        </div>
      )}

      {running && (
        <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-xs text-emerald-200">
          {status}
        </div>
      )}

      <div className="space-y-2">
        {results.map((r) => (
          <div key={r.id} className="rounded-xl border border-white/10 bg-[#141517] p-3 text-xs space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-white">{r.label}</span>
              <span className={r.status === 'ok' ? 'text-emerald-400 font-mono' : 'text-red-400'}>
                {r.status === 'ok' ? `${(r.durationMs / 1000).toFixed(2)}s` : r.status}
              </span>
            </div>
            {r.status === 'ok' ? (
              <p className="text-zinc-400">
                {formatBytes(r.originalSizeBytes)} → {formatBytes(r.outputSizeBytes ?? 0)} | {r.outputResolution} @ {r.outputFps}fps | {r.engineUsed}
              </p>
            ) : (
              <p className="text-red-300">{r.error}</p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
