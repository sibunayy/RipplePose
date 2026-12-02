import { isMobileUA } from '../platform/quality';
import { sanitizeFilenameSegment } from './layerStack';

const pad2 = (n: number): string => String(n).padStart(2, '0');

/**
 * Formats a local-time export filename `<project>-YYYYMMDD-HHMMSS.<ext>` safe for iOS/macOS/Windows.
 */
export function makeExportFilename(
  ext: string,
  projectName?: string,
  date: Date = new Date(),
): string {
  const cleanExt = ext.replace(/^\.+/, '').toLowerCase() || 'png';
  const baseName = projectName
    ? sanitizeFilenameSegment(projectName).toLowerCase().replace(/_/g, '-')
    : 'untitled-scene';
  const yyyy = String(date.getFullYear()).padStart(4, '0');
  const mm = pad2(date.getMonth() + 1);
  const dd = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const mi = pad2(date.getMinutes());
  const ss = pad2(date.getSeconds());
  return `${baseName}-${yyyy}${mm}${dd}-${hh}${mi}${ss}.${cleanExt}`;
}

function isMobileSharePreferred(): boolean {
  if (typeof navigator === 'undefined') return false;
  return isMobileUA(navigator.userAgent ?? '', navigator.maxTouchPoints ?? 0);
}

/**
 * Shares an exported file on touch/mobile devices via the native Share Sheet when supported
 * (retrying `.psd` with `application/octet-stream` if `image/vnd.adobe.photoshop` is rejected),
 * or falls back to a standard `<a download>` trigger.
 */
export async function shareOrDownloadFile(
  blob: Blob,
  filename: string,
  mimeType?: string,
): Promise<'shared' | 'cancelled' | 'downloaded'> {
  const resolvedMime = mimeType ?? (blob.type || 'application/octet-stream');

  if (
    isMobileSharePreferred() &&
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    typeof File === 'function'
  ) {
    let file = new File([blob], filename, { type: resolvedMime });
    let canShare = false;
    try {
      canShare = navigator.canShare({ files: [file] });
    } catch {
      canShare = false;
    }

    if (
      !canShare &&
      (resolvedMime === 'image/vnd.adobe.photoshop' || filename.toLowerCase().endsWith('.psd'))
    ) {
      file = new File([blob], filename, { type: 'application/octet-stream' });
      try {
        canShare = navigator.canShare({ files: [file] });
      } catch {
        canShare = false;
      }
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
