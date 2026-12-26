export type MediaErrorCode =
  | 'UNSUPPORTED_FORMAT'
  | 'CORRUPTED_MEDIA'
  | 'INSUFFICIENT_STORAGE'
  | 'MEMORY_EXHAUSTION'
  | 'UNSUPPORTED_CODEC'
  | 'FFMPEG_INIT_FAILED'
  | 'CANCELLED'
  | 'EXPORT_FAILED'
  | 'SHARE_CANCELLED'
  | 'OFFLINE_ASSET_UNAVAILABLE'
  | 'HDR_UNSUPPORTED'
  | 'UNKNOWN';

export class MediaProcessingError extends Error {
  readonly code: MediaErrorCode;
  readonly userMessage: string;
  readonly technicalDetail?: string;

  constructor(code: MediaErrorCode, userMessage: string, technicalDetail?: string) {
    super(userMessage);
    this.name = 'MediaProcessingError';
    this.code = code;
    this.userMessage = userMessage;
    this.technicalDetail = technicalDetail;
  }
}

export function normalizeMediaError(err: unknown, fallbackCode: MediaErrorCode = 'UNKNOWN'): MediaProcessingError {
  if (err instanceof MediaProcessingError) {
    return err;
  }

  if (err instanceof DOMException) {
    if (err.name === 'AbortError') {
      return new MediaProcessingError('CANCELLED', 'Processing was cancelled.', err.message);
    }
    if (err.name === 'QuotaExceededError') {
      return new MediaProcessingError(
        'INSUFFICIENT_STORAGE',
        'Not enough local browser storage is available. Free up space in Settings or on your iPhone and try again.',
        err.message,
      );
    }
    if (err.name === 'NotSupportedError') {
      return new MediaProcessingError(
        'UNSUPPORTED_CODEC',
        'This browser does not support encoding or decoding this media configuration.',
        err.message,
      );
    }
  }

  if (err instanceof RangeError && /allocation|memory|array buffer/i.test(err.message)) {
    return new MediaProcessingError(
      'MEMORY_EXHAUSTION',
      'Your device ran out of memory while processing this file. Try a shorter clip, lower target resolution, or process one file at a time.',
      err.message,
    );
  }

  const msg = err instanceof Error ? err.message : String(err);
  if (/abort|cancel/i.test(msg)) {
    return new MediaProcessingError('CANCELLED', 'Processing was cancelled.', msg);
  }
  if (/quota|storage/i.test(msg)) {
    return new MediaProcessingError(
      'INSUFFICIENT_STORAGE',
      'Not enough device storage is available to complete this export.',
      msg,
    );
  }
  if (/memory|oom|out of memory/i.test(msg)) {
    return new MediaProcessingError(
      'MEMORY_EXHAUSTION',
      'The file exceeded available browser memory. Try a smaller target resolution or split the video first.',
      msg,
    );
  }
  if (/offline|network|failed to fetch/i.test(msg)) {
    return new MediaProcessingError(
      'OFFLINE_ASSET_UNAVAILABLE',
      'A required processing component is not cached for offline use yet. Connect to the internet once (or pre-cache the fallback engine in Settings) and try again.',
      msg,
    );
  }

  return new MediaProcessingError(
    fallbackCode,
    msg && msg.length < 180 ? msg : 'Unable to process this file on this device. Check the file format and try another preset.',
    msg,
  );
}
