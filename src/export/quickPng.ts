import { isMobileUA } from '../platform/quality';

export interface PixelCropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Converts a CSS-pixel viewfinder rectangle (origin top-left) into bottom-up
 * WebGL framebuffer pixel coordinates (origin bottom-left), clamped inside
 * `[0, bufferSize.width] × [0, bufferSize.height]` with `width >= 1, height >= 1`.
 */
export function computeExportCropRect(
  bufferSize: { width: number; height: number },
  cssSize: { width: number; height: number },
  viewfinder: { x: number; y: number; width: number; height: number },
): PixelCropRect {
  const bufW = Math.max(1, Math.round(bufferSize.width));
  const bufH = Math.max(1, Math.round(bufferSize.height));
  const cssW = Math.max(1, cssSize.width);
  const cssH = Math.max(1, cssSize.height);

  const scaleX = bufW / cssW;
  const scaleY = bufH / cssH;

  const rawX0 = Math.round(viewfinder.x * scaleX);
  const rawX1 = Math.round((viewfinder.x + viewfinder.width) * scaleX);

  const rawTopY = Math.round(viewfinder.y * scaleY);
  const rawBottomY = Math.round((viewfinder.y + viewfinder.height) * scaleY);
  const rawY0 = bufH - rawBottomY;
  const rawY1 = bufH - rawTopY;

  const x0 = Math.max(0, Math.min(bufW - 1, rawX0));
  const x1 = Math.max(x0 + 1, Math.min(bufW, rawX1));
  const y0 = Math.max(0, Math.min(bufH - 1, rawY0));
  const y1 = Math.max(y0 + 1, Math.min(bufH, rawY1));

  return {
    x: x0,
    y: y0,
    width: x1 - x0,
    height: y1 - y0,
  };
}

/**
 * Encodes bottom-up WebGL RGBA pixels into a PNG `Blob` by flipping rows
 * onto an ephemeral 2D canvas and immediately releasing its backing store.
 */
export async function rgbaPixelsToPngBlob(
  pixels: Uint8Array,
  width: number,
  height: number,
): Promise<Blob> {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;

  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('2D canvas context unavailable for PNG export');
    }

    const imageData = ctx.createImageData(w, h);
    const rowBytes = w * 4;
    for (let y = 0; y < h; y++) {
      const srcOffset = (h - 1 - y) * rowBytes;
      const dstOffset = y * rowBytes;
      imageData.data.set(pixels.subarray(srcOffset, srcOffset + rowBytes), dstOffset);
    }
    ctx.putImageData(imageData, 0, 0);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('Failed to encode PNG blob'));
        }
      }, 'image/png');
    });
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Returns `true` if any pixel in the RGBA buffer has alpha `< 250`.
 */
export function hasAnyTransparentPixel(pixels: Uint8Array): boolean {
  for (let i = 3; i < pixels.length; i += 4) {
    if (pixels[i]! < 250) return true;
  }
  return false;
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

/**
 * Formats a local-time filename `ripplepose-YYYYMMDD-HHMMSS.png` safe for iOS/macOS/Windows.
 */
export function makePngFilename(date: Date = new Date()): string {
  const yyyy = String(date.getFullYear()).padStart(4, '0');
  const mm = pad2(date.getMonth() + 1);
  const dd = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const mi = pad2(date.getMinutes());
  const ss = pad2(date.getSeconds());
  return `ripplepose-${yyyy}${mm}${dd}-${hh}${mi}${ss}.png`;
}

function isMobileSharePreferred(): boolean {
  if (typeof navigator === 'undefined') return false;
  return isMobileUA(navigator.userAgent ?? '', navigator.maxTouchPoints ?? 0);
}

/**
 * Shares a PNG on touch/mobile devices via the native Share Sheet when supported,
 * or falls back to a standard `<a download>` trigger on desktop or unsupported browsers.
 */
export async function shareOrDownloadPng(
  blob: Blob,
  filename: string = makePngFilename(),
): Promise<'shared' | 'cancelled' | 'downloaded'> {
  if (
    isMobileSharePreferred() &&
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    typeof File === 'function'
  ) {
    const file = new File([blob], filename, { type: 'image/png' });
    let canShare = false;
    try {
      canShare = navigator.canShare({ files: [file] });
    } catch {
      canShare = false;
    }

    if (canShare) {
      try {
        await navigator.share({ files: [file], title: 'RipplePose' });
        return 'shared';
      } catch (err) {
        if (err && typeof err === 'object' && 'name' in err && (err as { name: unknown }).name === 'AbortError') {
          return 'cancelled';
        }
        // Any other share failure falls back cleanly to download.
      }
    }
  }

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body?.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);
  }
  return 'downloaded';
}
