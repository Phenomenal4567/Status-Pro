import { MediaProcessingError, normalizeMediaError } from '@/lib/media/errors';
import { buildPhotoExportName } from '@/lib/media/naming';
import { calculateTargetDimensions } from '@/lib/media/presets';

export type PhotoOutputFormat = 'image/jpeg' | 'image/webp' | 'image/png';

export interface PhotoMetadata {
  name: string;
  mimeType: string;
  size: number;
  width: number;
  height: number;
  exifOrientation: number; // 1 = normal, 2..8 = EXIF transforms
  hasTransparency: boolean;
  isHeic: boolean;
}

export interface PhotoOptimizeOptions {
  outputFormat: PhotoOutputFormat;
  quality: number; // 0.5 to 1.0
  maxLongEdge: number | null; // null = preserve original resolution
  allowFlattenTransparency?: boolean;
  transparencyMatteColor?: string;
  signal?: AbortSignal;
}

export interface PhotoOptimizeResult {
  blob: Blob;
  filename: string;
  mimeType: PhotoOutputFormat;
  width: number;
  height: number;
  originalSize: number;
  outputSize: number;
  transparencyFlattened: boolean;
  engineUsed: 'canvas-2d';
  notes: string[];
}

/**
 * Lightweight JPEG EXIF orientation parser (reads APP1 / TIFF tag 0x0112).
 * Returns 1 if not JPEG or no orientation tag found.
 */
export async function readExifOrientation(blob: Blob): Promise<number> {
  try {
    const headerSlice = blob.slice(0, 65536);
    const buffer = await headerSlice.arrayBuffer();
    const view = new DataView(buffer);
    if (view.byteLength < 12 || view.getUint16(0, false) !== 0xffd8) {
      return 1;
    }

    let offset = 2;
    while (offset + 4 < view.byteLength) {
      const marker = view.getUint16(offset, false);
      offset += 2;
      if (marker === 0xffe1) {
        // APP1
        if (offset + 10 > view.byteLength) return 1;
        // Check "Exif\0\0"
        if (view.getUint32(offset + 2, false) !== 0x45786966) {
          return 1;
        }
        const tiffStart = offset + 8;
        const littleEndian = view.getUint16(tiffStart, false) === 0x4949;
        const firstIfdOffset = view.getUint32(tiffStart + 4, littleEndian);
        const dirStart = tiffStart + firstIfdOffset;
        if (dirStart + 2 > view.byteLength) return 1;
        const entries = view.getUint16(dirStart, littleEndian);
        for (let i = 0; i < entries; i++) {
          const entryOffset = dirStart + 2 + i * 12;
          if (entryOffset + 12 > view.byteLength) break;
          const tag = view.getUint16(entryOffset, littleEndian);
          if (tag === 0x0112) {
            const val = view.getUint16(entryOffset + 8, littleEndian);
            return val >= 1 && val <= 8 ? val : 1;
          }
        }
        return 1;
      } else if ((marker & 0xff00) !== 0xff00) {
        break;
      } else {
        const size = view.getUint16(offset, false);
        if (size < 2) break;
        offset += size;
      }
    }
    return 1;
  } catch {
    return 1;
  }
}

export function isHeicFile(file: { name?: string; type?: string }): boolean {
  const mime = (file.type ?? '').toLowerCase();
  const name = (file.name ?? '').toLowerCase();
  return (
    mime === 'image/heic' ||
    mime === 'image/heif' ||
    name.endsWith('.heic') ||
    name.endsWith('.heif')
  );
}

interface DecodedPhotoSource {
  drawable: ImageBitmap | HTMLImageElement;
  width: number;
  height: number;
  cleanup: () => void;
}

async function decodePhotoSource(blob: Blob): Promise<DecodedPhotoSource> {
  // Prefer createImageBitmap with explicit 'from-image' EXIF orientation preservation
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob, {
        imageOrientation: 'from-image',
      });
      return {
        drawable: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => {
          try {
            bitmap.close();
          } catch {
            // ignore
          }
        },
      };
    } catch {
      // Fall back to HTMLImageElement below (e.g., if browser rejects options or HEIC path differs)
    }
  }

  if (typeof Image === 'undefined' || typeof URL === 'undefined') {
    throw new MediaProcessingError(
      'UNSUPPORTED_FORMAT',
      'This environment cannot decode image files.',
    );
  }

  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(
          new MediaProcessingError(
            'UNSUPPORTED_FORMAT',
            'Unable to decode this photo. If this is a HEIC/HEIF photo on a non-Safari browser, open StatusPro in iPhone Safari or convert it to JPEG/PNG first.',
          ),
        );
      el.src = url;
    });

    return {
      drawable: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      cleanup: () => URL.revokeObjectURL(url),
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw normalizeMediaError(err, 'UNSUPPORTED_FORMAT');
  }
}

function detectAlphaOnDrawable(drawable: ImageBitmap | HTMLImageElement, width: number, height: number): boolean {
  if (typeof document === 'undefined') return false;
  const maxProbe = 256;
  const scale = Math.min(1, maxProbe / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(drawable, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h).data;
  for (let i = 3; i < pixels.length; i += 4) {
    if ((pixels[i] ?? 255) < 252) {
      return true;
    }
  }
  return false;
}

export async function inspectPhotoMetadata(file: File): Promise<PhotoMetadata> {
  const heic = isHeicFile(file);
  const [decoded, exifOrientation] = await Promise.all([
    decodePhotoSource(file),
    readExifOrientation(file),
  ]);

  try {
    const canHaveAlpha =
      file.type === 'image/png' ||
      file.type === 'image/webp' ||
      file.name.toLowerCase().endsWith('.png') ||
      file.name.toLowerCase().endsWith('.webp');
    const hasTransparency = canHaveAlpha
      ? detectAlphaOnDrawable(decoded.drawable, decoded.width, decoded.height)
      : false;

    return {
      name: file.name,
      mimeType: file.type || (heic ? 'image/heic' : 'image/jpeg'),
      size: file.size,
      width: decoded.width,
      height: decoded.height,
      exifOrientation,
      hasTransparency,
      isHeic: heic,
    };
  } finally {
    decoded.cleanup();
  }
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: PhotoOutputFormat,
  quality: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(
            new MediaProcessingError(
              'EXPORT_FAILED',
              `Browser failed to encode photo as ${mimeType}.`,
            ),
          );
          return;
        }
        resolve(blob);
      },
      mimeType,
      mimeType === 'image/png' ? undefined : quality,
    );
  });
}

/**
 * Multi-step halving downscale avoids aliasing when reducing large photographs significantly.
 */
function drawHighQualityResized(
  source: ImageBitmap | HTMLImageElement,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  matteColor?: string,
): HTMLCanvasElement {
  let current: CanvasImageSource = source;
  let curW = srcW;
  let curH = srcH;
  const tempCanvases: HTMLCanvasElement[] = [];

  while (curW * 0.5 > dstW && curH * 0.5 > dstH) {
    const nextW = Math.max(dstW, Math.round(curW * 0.5));
    const nextH = Math.max(dstH, Math.round(curH * 0.5));
    const stepCanvas = document.createElement('canvas');
    stepCanvas.width = nextW;
    stepCanvas.height = nextH;
    const stepCtx = stepCanvas.getContext('2d');
    if (!stepCtx) break;
    stepCtx.imageSmoothingEnabled = true;
    stepCtx.imageSmoothingQuality = 'high';
    stepCtx.drawImage(current, 0, 0, curW, curH, 0, 0, nextW, nextH);
    tempCanvases.push(stepCanvas);
    current = stepCanvas;
    curW = nextW;
    curH = nextH;
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = dstW;
  outCanvas.height = dstH;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) {
    throw new MediaProcessingError('EXPORT_FAILED', 'Unable to initialize 2D Canvas context.');
  }

  if (matteColor) {
    outCtx.fillStyle = matteColor;
    outCtx.fillRect(0, 0, dstW, dstH);
  }
  outCtx.imageSmoothingEnabled = true;
  outCtx.imageSmoothingQuality = 'high';
  outCtx.drawImage(current, 0, 0, curW, curH, 0, 0, dstW, dstH);

  // Release intermediate canvases immediately
  for (const c of tempCanvases) {
    c.width = 0;
    c.height = 0;
  }

  return outCanvas;
}

export async function optimizePhoto(
  file: File,
  options: PhotoOptimizeOptions,
): Promise<PhotoOptimizeResult> {
  if (options.signal?.aborted) {
    throw new MediaProcessingError('CANCELLED', 'Photo optimization was cancelled.');
  }

  const meta = await inspectPhotoMetadata(file);
  if (options.signal?.aborted) {
    throw new MediaProcessingError('CANCELLED', 'Photo optimization was cancelled.');
  }

  // Enforce explicit transparency safety: never silently convert transparent images to JPEG
  if (meta.hasTransparency && options.outputFormat === 'image/jpeg' && !options.allowFlattenTransparency) {
    throw new MediaProcessingError(
      'UNSUPPORTED_FORMAT',
      'This image contains transparency. JPEG does not support transparency—choose WebP/PNG to preserve alpha, or confirm flattening transparency onto a solid background.',
    );
  }

  const decoded = await decodePhotoSource(file);
  try {
    if (options.signal?.aborted) {
      throw new MediaProcessingError('CANCELLED', 'Photo optimization was cancelled.');
    }

    const target = calculateTargetDimensions(decoded.width, decoded.height, options.maxLongEdge);
    const shouldFlatten = meta.hasTransparency && options.outputFormat === 'image/jpeg';
    const matte = shouldFlatten ? options.transparencyMatteColor ?? '#090b0b' : undefined;

    const canvas = drawHighQualityResized(
      decoded.drawable,
      decoded.width,
      decoded.height,
      target.width,
      target.height,
      matte,
    );

    const clampedQuality = Math.max(0.5, Math.min(1, options.quality));
    let finalFormat: PhotoOutputFormat = options.outputFormat;
    let blob = await canvasToBlob(canvas, finalFormat, clampedQuality);

    // Some browsers silently fall back to PNG when toBlob('image/webp') is unsupported
    const notes: string[] = [];
    if (finalFormat === 'image/webp' && blob.type !== 'image/webp') {
      finalFormat = meta.hasTransparency ? 'image/png' : 'image/jpeg';
      blob = await canvasToBlob(canvas, finalFormat, clampedQuality);
      notes.push(
        `This browser does not support WebP canvas encoding; exported as ${
          finalFormat === 'image/png' ? 'PNG (preserving transparency)' : 'JPEG'
        } instead.`,
      );
    }

    if (shouldFlatten) {
      notes.push(`Transparent pixels were flattened onto ${matte} as requested for JPEG output.`);
    }
    if (meta.exifOrientation !== 1) {
      notes.push(`Original EXIF orientation (${meta.exifOrientation}) was baked cleanly into pixel data.`);
    }
    if (target.width === decoded.width && target.height === decoded.height) {
      notes.push('Original resolution preserved without downscaling.');
    } else {
      notes.push(`Resized cleanly from ${decoded.width}×${decoded.height} to ${target.width}×${target.height}.`);
    }

    // Release canvas backing buffer promptly
    canvas.width = 0;
    canvas.height = 0;

    const ext = finalFormat === 'image/webp' ? 'webp' : finalFormat === 'image/png' ? 'png' : 'jpg';
    const filename = buildPhotoExportName(file.name, ext);

    return {
      blob,
      filename,
      mimeType: finalFormat,
      width: target.width,
      height: target.height,
      originalSize: file.size,
      outputSize: blob.size,
      transparencyFlattened: shouldFlatten,
      engineUsed: 'canvas-2d',
      notes,
    };
  } finally {
    decoded.cleanup();
  }
}
