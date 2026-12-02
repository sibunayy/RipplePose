import type { Layer } from 'ag-psd';
import type { Zippable } from 'fflate';
import type { ExportLayerNode, ImageFormat, TrimmedRgbaLayer } from './types';

/**
 * Trims a top-down RGBA buffer (`width × height × 4`) to the tight bounding box
 * of pixels with `alpha > 0`. Returns an empty `TrimmedRgbaLayer` when fully transparent.
 */
export function trimRgbaToTightBounds(
  rgba: Uint8Array,
  width: number,
  height: number,
): TrimmedRgbaLayer {
  const w = Math.max(0, Math.round(width));
  const h = Math.max(0, Math.round(height));

  if (w === 0 || h === 0 || rgba.length < w * h * 4) {
    return {
      left: 0,
      top: 0,
      right: 0,
      bottom: 0,
      width: 0,
      height: 0,
      data: new Uint8ClampedArray(0),
    };
  }

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < h; y++) {
    const rowOffset = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (rgba[rowOffset + x * 4 + 3]! > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return {
      left: 0,
      top: 0,
      right: 0,
      bottom: 0,
      width: 0,
      height: 0,
      data: new Uint8ClampedArray(0),
    };
  }

  const trimW = maxX - minX + 1;
  const trimH = maxY - minY + 1;
  const data = new Uint8ClampedArray(trimW * trimH * 4);
  const trimRowBytes = trimW * 4;

  for (let y = 0; y < trimH; y++) {
    const srcStart = ((minY + y) * w + minX) * 4;
    data.set(rgba.subarray(srcStart, srcStart + trimRowBytes), y * trimRowBytes);
  }

  return {
    left: minX,
    top: minY,
    right: maxX + 1,
    bottom: maxY + 1,
    width: trimW,
    height: trimH,
    data,
  };
}

/**
 * Encodes top-down RGBA pixels into a PNG or JPEG `Blob` using an ephemeral 2D canvas,
 * compositing over white for JPEG and releasing the backing store in `finally`.
 */
export async function encodeRgbaToImageBlob(
  rgba: Uint8Array,
  width: number,
  height: number,
  format: ImageFormat,
  jpgQuality = 0.92,
): Promise<Blob> {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;

  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('2D canvas context unavailable for image export');
    }

    const imageData = ctx.createImageData(w, h);
    const expectedBytes = w * h * 4;
    if (format === 'jpg') {
      // Composite over opaque white before JPEG encoding.
      for (let i = 0; i < expectedBytes; i += 4) {
        const a = (rgba[i + 3] ?? 0) / 255;
        const inv = 1 - a;
        imageData.data[i] = Math.round((rgba[i] ?? 0) * a + 255 * inv);
        imageData.data[i + 1] = Math.round((rgba[i + 1] ?? 0) * a + 255 * inv);
        imageData.data[i + 2] = Math.round((rgba[i + 2] ?? 0) * a + 255 * inv);
        imageData.data[i + 3] = 255;
      }
    } else {
      imageData.data.set(rgba.subarray(0, expectedBytes));
    }

    ctx.putImageData(imageData, 0, 0);

    const mimeType = format === 'jpg' ? 'image/jpeg' : 'image/png';
    const quality = format === 'jpg' ? jpgQuality : undefined;

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob) {
            resolve(blob);
          } else {
            reject(new Error(`Failed to encode ${format.toUpperCase()} blob`));
          }
        },
        mimeType,
        quality,
      );
    });
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Encodes top-down RGBA pixels into raw PNG bytes.
 */
export async function encodeRgbaToPngBytes(
  rgba: Uint8Array,
  width: number,
  height: number,
): Promise<Uint8Array> {
  const blob = await encodeRgbaToImageBlob(rgba, width, height, 'png');
  return new Uint8Array(await blob.arrayBuffer());
}

function convertTreeToPsdLayers(
  nodes: ExportLayerNode[],
  layerData: Map<string, TrimmedRgbaLayer>,
): Layer[] {
  // ag-psd stores children bottom-to-top, so reverse at every folder level.
  const reversed = [...nodes].reverse();

  return reversed.map((node): Layer => {
    if (node.kind === 'folder') {
      return {
        name: node.name,
        opened: true,
        blendMode: 'pass through',
        children: convertTreeToPsdLayers(node.children, layerData),
      };
    }

    const blendMode = node.kind === 'pass' ? node.blendMode : 'normal';
    const hidden = node.kind === 'pass' ? node.hidden : false;
    const clipping = node.kind === 'pass' && node.clipping ? { clipping: true } : {};
    const trimmed = layerData.get(node.id);

    if (!trimmed || trimmed.width === 0 || trimmed.height === 0) {
      return {
        name: node.name,
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
        blendMode,
        hidden,
        ...clipping,
      };
    }

    return {
      name: node.name,
      left: trimmed.left,
      top: trimmed.top,
      right: trimmed.right,
      bottom: trimmed.bottom,
      blendMode,
      hidden,
      ...clipping,
      imageData: {
        width: trimmed.width,
        height: trimmed.height,
        data: trimmed.data,
      },
    };
  });
}

/**
 * Builds a layered `.psd` `Blob` from a visual top-to-bottom `ExportLayerNode[]` tree
 * and trimmed RGBA layer buffers without allocating any `<canvas>` elements.
 */
export async function buildPsdBlob(params: {
  width: number;
  height: number;
  tree: ExportLayerNode[];
  layerData: Map<string, TrimmedRgbaLayer>;
}): Promise<Blob> {
  const { writePsdUint8Array } = await import('ag-psd');
  const children = convertTreeToPsdLayers(params.tree, params.layerData);
  const bytes = writePsdUint8Array(
    {
      width: params.width,
      height: params.height,
      children,
    },
    { noBackground: true },
  );
  return new Blob([new Uint8Array(bytes)], { type: 'image/vnd.adobe.photoshop' });
}

/**
 * Packages pre-encoded PNG layer entries (stored uncompressed) and `manifest.json`
 * (deflate level 6) into a `.zip` `Blob`.
 */
export async function buildExportZipBlob(params: {
  entries: Array<{ path: string; bytes: Uint8Array }>;
  manifestJson: object;
}): Promise<Blob> {
  const { zipSync, strToU8 } = await import('fflate');
  const zipFiles: Zippable = {};

  for (const entry of params.entries) {
    zipFiles[entry.path] = [entry.bytes, { level: 0 }];
  }
  zipFiles['manifest.json'] = [
    strToU8(JSON.stringify(params.manifestJson, null, 2)),
    { level: 6 },
  ];

  const zipBytes = zipSync(zipFiles);
  return new Blob([new Uint8Array(zipBytes)], { type: 'application/zip' });
}
