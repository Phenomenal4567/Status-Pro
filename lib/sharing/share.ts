import { MediaProcessingError } from '@/lib/media/errors';

export type ShareOutcomeStatus =
  | 'sheet-completed'
  | 'cancelled'
  | 'unsupported'
  | 'failed';

export interface ShareResult {
  status: ShareOutcomeStatus;
  message: string;
}

export function canShareFiles(files: File[]): boolean {
  if (typeof navigator === 'undefined') return false;
  if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') {
    return false;
  }
  if (files.length === 0) return false;
  try {
    return navigator.canShare({ files });
  } catch {
    return false;
  }
}

/**
 * Invokes the native iOS / OS share sheet.
 * Must ONLY be called directly inside a user click/tap handler.
 * Never claims that a file was published to WhatsApp—only reports whether the share sheet resolved.
 */
export async function shareMediaFiles(
  files: File[],
  options?: { title?: string; text?: string },
): Promise<ShareResult> {
  if (!canShareFiles(files)) {
    return {
      status: 'unsupported',
      message:
        'Direct file sharing is unavailable in this browser for these files. Use Save / Download below, then attach the saved file in WhatsApp.',
    };
  }

  try {
    await navigator.share({
      files,
      title: options?.title ?? 'StatusPro Export',
      text: options?.text,
    });
    return {
      status: 'sheet-completed',
      message:
        'Share sheet closed. If you chose WhatsApp or Save Video, complete the final posting step inside WhatsApp.',
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return {
        status: 'cancelled',
        message: 'Sharing was cancelled. Your processed file is still ready to save or share again.',
      };
    }
    const detail = err instanceof Error ? err.message : String(err);
    throw new MediaProcessingError(
      'EXPORT_FAILED',
      'Unable to open the share sheet for this file. Use Download / Save instead.',
      detail,
    );
  }
}

/**
 * Triggers a standard browser file download fallback (works on iOS Safari Files / Downloads).
 */
export function downloadBlob(blob: Blob, filename: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    throw new MediaProcessingError('EXPORT_FAILED', 'Downloads require a browser environment.');
  }
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  } finally {
    // Keep URL valid briefly for iOS Safari download handoff before revoking
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}

export function blobToFile(blob: Blob, filename: string): File {
  return new File([blob], filename, {
    type: blob.type || 'application/octet-stream',
    lastModified: Date.now(),
  });
}

export const WHATSAPP_SHARING_STEPS = [
  'Tap "Share" to open the iPhone Share Sheet, or tap "Save File" to save to Files / Photos.',
  'In the Share Sheet, select WhatsApp (or choose "Save Video" / "Save Image" to keep it in your Photos library first).',
  'Inside WhatsApp, open the Updates / Status tab, pick your saved StatusPro file, and tap Send to publish.',
] as const;
