import { MediaProcessingError, normalizeMediaError } from '@/lib/media/errors';
import type { VideoPresetId } from '@/lib/media/presets';

const DB_NAME = 'statuspro_local_db';
const DB_VERSION = 1;

const STORE_EXPORTS = 'exports';
const STORE_TEMP = 'temp_files';
const STORE_JOBS = 'jobs';
const STORE_SETTINGS = 'settings';

export type MediaToolKind = 'video' | 'photo' | 'splitter' | 'editor' | 'batch';

export interface ExportRecord {
  id: string;
  createdAt: number;
  tool: MediaToolKind;
  originalName: string;
  outputName: string;
  mimeType: string;
  originalSize: number;
  outputSize: number;
  width?: number;
  height?: number;
  durationSec?: number;
  engineUsed: string;
  presetOrMode: string;
  notes?: string;
  hasStoredBlob: boolean;
  blob?: Blob;
}

export interface TempFileRecord {
  id: string;
  jobId: string;
  createdAt: number;
  name: string;
  size: number;
  blob: Blob;
}

export interface JobRecord {
  id: string;
  tool: MediaToolKind;
  status: 'running' | 'completed' | 'failed' | 'cancelled' | 'abandoned';
  startedAt: number;
  updatedAt: number;
  fileName: string;
}

export interface UserSettings {
  id: 'default';
  defaultVideoPreset: VideoPresetId;
  defaultPhotoFormat: 'image/jpeg' | 'image/webp';
  defaultPhotoQuality: number; // 0.5 to 1.0
  defaultSplitSeconds: number;
  saveExportsToLocalGallery: boolean;
  maxStoredGalleryMb: number;
}

export const DEFAULT_USER_SETTINGS: UserSettings = {
  id: 'default',
  defaultVideoPreset: 'whatsapp-optimized',
  defaultPhotoFormat: 'image/jpeg',
  defaultPhotoQuality: 0.92,
  defaultSplitSeconds: 30,
  saveExportsToLocalGallery: true,
  maxStoredGalleryMb: 250,
};

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(
      new MediaProcessingError(
        'INSUFFICIENT_STORAGE',
        'Local IndexedDB storage is unavailable in this browser context.',
      ),
    );
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_EXPORTS)) {
        const store = db.createObjectStore(STORE_EXPORTS, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_TEMP)) {
        const store = db.createObjectStore(STORE_TEMP, { keyPath: 'id' });
        store.createIndex('jobId', 'jobId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_JOBS)) {
        db.createObjectStore(STORE_JOBS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(normalizeMediaError(request.error, 'INSUFFICIENT_STORAGE'));
  });
}

async function runTx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDatabase();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const req = operation(store);

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(normalizeMediaError(req.error, 'INSUFFICIENT_STORAGE'));
    tx.onabort = () => reject(normalizeMediaError(tx.error, 'INSUFFICIENT_STORAGE'));
    tx.oncomplete = () => db.close();
  });
}

export async function getUserSettings(): Promise<UserSettings> {
  try {
    const saved = await runTx<UserSettings | undefined>(STORE_SETTINGS, 'readonly', (s) =>
      s.get('default'),
    );
    return { ...DEFAULT_USER_SETTINGS, ...(saved ?? {}) };
  } catch {
    return { ...DEFAULT_USER_SETTINGS };
  }
}

export async function saveUserSettings(patch: Partial<Omit<UserSettings, 'id'>>): Promise<UserSettings> {
  const current = await getUserSettings();
  const next: UserSettings = { ...current, ...patch, id: 'default' };
  await runTx(STORE_SETTINGS, 'readwrite', (s) => s.put(next));
  return next;
}

export async function recordExport(
  entry: Omit<ExportRecord, 'id' | 'createdAt' | 'hasStoredBlob'>,
  options?: { storeBlob?: boolean },
): Promise<ExportRecord> {
  const settings = await getUserSettings();
  const shouldStoreBlob =
    options?.storeBlob !== undefined ? options.storeBlob : settings.saveExportsToLocalGallery;

  const maxBytes = settings.maxStoredGalleryMb * 1024 * 1024;
  const blobFitsLimit = Boolean(entry.blob && entry.blob.size <= maxBytes);
  const attachBlob = Boolean(shouldStoreBlob && entry.blob && blobFitsLimit);

  const record: ExportRecord = {
    ...entry,
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    hasStoredBlob: attachBlob,
    blob: attachBlob ? entry.blob : undefined,
  };

  try {
    await runTx(STORE_EXPORTS, 'readwrite', (s) => s.put(record));
    return record;
  } catch (err) {
    // Graceful fallback if storage quota is tight: save metadata without binary blob
    const normalized = normalizeMediaError(err, 'INSUFFICIENT_STORAGE');
    if (normalized.code === 'INSUFFICIENT_STORAGE' && record.blob) {
      const metadataOnly: ExportRecord = {
        ...record,
        hasStoredBlob: false,
        blob: undefined,
        notes: `${record.notes ? `${record.notes} ` : ''}(Local gallery copy skipped due to browser storage limit.)`,
      };
      await runTx(STORE_EXPORTS, 'readwrite', (s) => s.put(metadataOnly));
      return metadataOnly;
    }
    throw normalized;
  }
}

export async function listExports(): Promise<ExportRecord[]> {
  const rows = await runTx<ExportRecord[]>(STORE_EXPORTS, 'readonly', (s) => s.getAll());
  return rows.sort((a, b) => b.createdAt - a.createdAt);
}

export async function getExportById(id: string): Promise<ExportRecord | undefined> {
  return runTx<ExportRecord | undefined>(STORE_EXPORTS, 'readonly', (s) => s.get(id));
}

export async function deleteExport(id: string): Promise<void> {
  await runTx(STORE_EXPORTS, 'readwrite', (s) => s.delete(id));
}

export async function clearAllExports(): Promise<void> {
  await runTx(STORE_EXPORTS, 'readwrite', (s) => s.clear());
}

export async function saveTempFile(jobId: string, name: string, blob: Blob): Promise<TempFileRecord> {
  const record: TempFileRecord = {
    id: crypto.randomUUID(),
    jobId,
    createdAt: Date.now(),
    name,
    size: blob.size,
    blob,
  };
  await runTx(STORE_TEMP, 'readwrite', (s) => s.put(record));
  return record;
}

export async function clearTempFiles(): Promise<number> {
  const existing = await runTx<TempFileRecord[]>(STORE_TEMP, 'readonly', (s) => s.getAll());
  await runTx(STORE_TEMP, 'readwrite', (s) => s.clear());
  return existing.length;
}

export async function registerJob(job: Omit<JobRecord, 'startedAt' | 'updatedAt'>): Promise<JobRecord> {
  const now = Date.now();
  const record: JobRecord = {
    ...job,
    startedAt: now,
    updatedAt: now,
  };
  await runTx(STORE_JOBS, 'readwrite', (s) => s.put(record));
  return record;
}

export async function updateJobStatus(
  id: string,
  status: JobRecord['status'],
): Promise<void> {
  const existing = await runTx<JobRecord | undefined>(STORE_JOBS, 'readonly', (s) => s.get(id));
  if (!existing) return;
  await runTx(STORE_JOBS, 'readwrite', (s) =>
    s.put({
      ...existing,
      status,
      updatedAt: Date.now(),
    }),
  );
}

/**
 * Cleans up abandoned processing jobs (e.g., after iOS Safari killed a background tab)
 * and removes any temporary files associated with them.
 */
export async function cleanupAbandonedJobs(maxAgeMs = 15 * 60 * 1000): Promise<{
  abandonedJobsMarked: number;
  tempFilesDeleted: number;
}> {
  const now = Date.now();
  const jobs = await runTx<JobRecord[]>(STORE_JOBS, 'readonly', (s) => s.getAll());
  const temps = await runTx<TempFileRecord[]>(STORE_TEMP, 'readonly', (s) => s.getAll());

  const staleJobIds = new Set<string>();
  let abandonedJobsMarked = 0;

  for (const job of jobs) {
    if (job.status === 'running' && now - job.updatedAt > maxAgeMs) {
      staleJobIds.add(job.id);
      await runTx(STORE_JOBS, 'readwrite', (s) =>
        s.put({ ...job, status: 'abandoned', updatedAt: now }),
      );
      abandonedJobsMarked += 1;
    }
  }

  let tempFilesDeleted = 0;
  for (const temp of temps) {
    if (staleJobIds.has(temp.jobId) || now - temp.createdAt > maxAgeMs) {
      await runTx(STORE_TEMP, 'readwrite', (s) => s.delete(temp.id));
      tempFilesDeleted += 1;
    }
  }

  return { abandonedJobsMarked, tempFilesDeleted };
}

export async function listAbandonedJobs(): Promise<JobRecord[]> {
  try {
    const jobs = await runTx<JobRecord[]>(STORE_JOBS, 'readonly', (s) => s.getAll());
    return jobs
      .filter((j) => j.status === 'abandoned')
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export async function dismissAbandonedJobs(): Promise<void> {
  try {
    const jobs = await runTx<JobRecord[]>(STORE_JOBS, 'readonly', (s) => s.getAll());
    const abandoned = jobs.filter((j) => j.status === 'abandoned');
    for (const j of abandoned) {
      await runTx(STORE_JOBS, 'readwrite', (s) => s.delete(j.id));
    }
  } catch {
    // ignore
  }
}

export interface StorageSummary {
  exportsCount: number;
  storedGalleryCount: number;
  storedGalleryBytes: number;
  tempFilesCount: number;
  tempBytes: number;
  browserUsageBytes: number | null;
  browserQuotaBytes: number | null;
}

export async function getStorageSummary(): Promise<StorageSummary> {
  const [exports, temps] = await Promise.all([
    listExports().catch(() => [] as ExportRecord[]),
    runTx<TempFileRecord[]>(STORE_TEMP, 'readonly', (s) => s.getAll()).catch(
      () => [] as TempFileRecord[],
    ),
  ]);

  let storedGalleryCount = 0;
  let storedGalleryBytes = 0;
  for (const item of exports) {
    if (item.hasStoredBlob && item.blob) {
      storedGalleryCount += 1;
      const blobSize =
        typeof item.blob.size === 'number' && Number.isFinite(item.blob.size)
          ? item.blob.size
          : item.outputSize;
      storedGalleryBytes += blobSize;
    }
  }

  let tempBytes = 0;
  for (const t of temps) {
    tempBytes += typeof t.size === 'number' && Number.isFinite(t.size) ? t.size : 0;
  }

  let browserUsageBytes: number | null = null;
  let browserQuotaBytes: number | null = null;
  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      browserUsageBytes = typeof est.usage === 'number' ? est.usage : null;
      browserQuotaBytes = typeof est.quota === 'number' ? est.quota : null;
    } catch {
      // ignore
    }
  }

  return {
    exportsCount: exports.length,
    storedGalleryCount,
    storedGalleryBytes,
    tempFilesCount: temps.length,
    tempBytes,
    browserUsageBytes,
    browserQuotaBytes,
  };
}
