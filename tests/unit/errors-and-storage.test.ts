import { describe, it, expect, beforeEach } from 'vitest';
import { MediaProcessingError, normalizeMediaError } from '@/lib/media/errors';
import {
  cleanupAbandonedJobs,
  clearAllExports,
  clearTempFiles,
  deleteExport,
  getStorageSummary,
  getUserSettings,
  listExports,
  recordExport,
  registerJob,
  saveTempFile,
  saveUserSettings,
} from '@/lib/storage/db';

describe('Error Handling Normalization', () => {
  it('maps AbortError to CANCELLED', () => {
    const err = normalizeMediaError(new DOMException('Aborted', 'AbortError'));
    expect(err).toBeInstanceOf(MediaProcessingError);
    expect(err.code).toBe('CANCELLED');
  });

  it('maps QuotaExceededError to INSUFFICIENT_STORAGE', () => {
    const err = normalizeMediaError(new DOMException('Quota full', 'QuotaExceededError'));
    expect(err.code).toBe('INSUFFICIENT_STORAGE');
    expect(err.userMessage).toMatch(/storage/i);
  });

  it('maps out-of-memory errors to MEMORY_EXHAUSTION', () => {
    const err = normalizeMediaError(new RangeError('Array buffer allocation failed'));
    expect(err.code).toBe('MEMORY_EXHAUSTION');
  });

  it('maps offline fetch failures to OFFLINE_ASSET_UNAVAILABLE', () => {
    const err = normalizeMediaError(new TypeError('Failed to fetch offline asset'));
    expect(err.code).toBe('OFFLINE_ASSET_UNAVAILABLE');
  });
});

describe('Local IndexedDB Storage & Cleanup', () => {
  beforeEach(async () => {
    await clearAllExports();
    await clearTempFiles();
  });

  it('records exports, reports storage usage, and supports individual & full deletion', async () => {
    const blob = new Blob([new Uint8Array(2048)], { type: 'video/mp4' });
    const rec = await recordExport({
      tool: 'video',
      originalName: 'raw.mov',
      outputName: 'raw_whatsapp_optimized.mp4',
      mimeType: 'video/mp4',
      originalSize: 5000,
      outputSize: 2048,
      width: 1080,
      height: 1920,
      durationSec: 15,
      engineUsed: 'mediabunny-webcodecs',
      presetOrMode: 'WhatsApp Optimized',
      blob,
    });

    const all = await listExports();
    expect(all).toHaveLength(1);
    expect(all[0]?.id).toBe(rec.id);
    expect(all[0]?.hasStoredBlob).toBe(true);

    const summary = await getStorageSummary();
    expect(summary.exportsCount).toBe(1);
    expect(summary.storedGalleryCount).toBe(1);
    expect(summary.storedGalleryBytes).toBe(2048);

    await deleteExport(rec.id);
    expect(await listExports()).toHaveLength(0);
  });

  it('cleans up abandoned processing jobs and their temporary files', async () => {
    await registerJob({
      id: 'stale-job-1',
      tool: 'video',
      status: 'running',
      fileName: 'interrupted.mov',
    });
    await saveTempFile('stale-job-1', 'chunk.tmp', new Blob([new Uint8Array(512)]));

    const result = await cleanupAbandonedJobs(-1);
    expect(result.abandonedJobsMarked).toBeGreaterThanOrEqual(1);
    expect(result.tempFilesDeleted).toBeGreaterThanOrEqual(1);

    const summary = await getStorageSummary();
    expect(summary.tempFilesCount).toBe(0);
  });

  it('persists and updates user settings locally', async () => {
    const updated = await saveUserSettings({
      defaultVideoPreset: 'maximum-quality',
      saveExportsToLocalGallery: false,
    });
    expect(updated.defaultVideoPreset).toBe('maximum-quality');
    const reloaded = await getUserSettings();
    expect(reloaded.saveExportsToLocalGallery).toBe(false);
  });
});
