export function sanitizeFileStem(filename: string): string {
  const withoutExt = filename.replace(/\.[^/.]+$/, '');
  const cleaned = withoutExt
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/[\s_-]+/g, '_')
    .slice(0, 48);
  return cleaned || 'statuspro_media';
}

export function buildVideoExportName(
  originalName: string,
  suffix: string,
  extension: 'mp4' | 'mov' | 'webm' = 'mp4',
): string {
  const stem = sanitizeFileStem(originalName);
  const cleanSuffix = suffix.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${stem}_${cleanSuffix}.${extension}`;
}

export function buildPhotoExportName(
  originalName: string,
  extension: 'jpg' | 'webp' | 'png',
  suffix = 'statuspro',
): string {
  const stem = sanitizeFileStem(originalName);
  const cleanSuffix = suffix.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${stem}_${cleanSuffix}.${extension}`;
}

export function buildSplitSegmentName(
  originalName: string,
  partIndexOneBased: number,
  totalParts: number,
  extension: 'mp4' | 'mov' | 'webm' = 'mp4',
): string {
  const stem = sanitizeFileStem(originalName);
  const padWidth = Math.max(2, String(totalParts).length);
  const indexStr = String(partIndexOneBased).padStart(padWidth, '0');
  const totalStr = String(totalParts).padStart(padWidth, '0');
  return `${stem}_part${indexStr}_of_${totalStr}.${extension}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(2)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const totalSec = Math.floor(seconds);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}
