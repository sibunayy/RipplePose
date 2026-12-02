import type { FrameSpec } from '../doc/types';
import type { ExportMemoryEstimate, ExportMode, ExportScale, ImageFormat, TileSpec } from './types';

export interface ExportBudgetReport extends ExportMemoryEstimate {
  estimatedFileSizeMB: number;
}

const MIN_EXPORT_PX = 256;
const MAX_EXPORT_PX = 8192;
const BYTES_PER_MB = 1024 * 1024;

function clampInt(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, Math.round(v)));
}

/**
 * Resolves base and scaled export dimensions (clamped to `256..8192`).
 * Uses `frame.widthPx × frame.heightPx` for fixed/custom frame presets,
 * or `viewportCss × min(dpr, 2)` when `frame.preset === 'free'`.
 */
export function resolveExportDimensions(
  frame: FrameSpec,
  viewportCss: { width: number; height: number },
  dpr: number,
  scale: ExportScale,
): { width: number; height: number; baseWidth: number; baseHeight: number } {
  let rawBaseW: number;
  let rawBaseH: number;

  if (frame.preset !== 'free') {
    rawBaseW = frame.widthPx;
    rawBaseH = frame.heightPx;
  } else {
    const effectiveDpr = Math.min(Math.max(0.5, dpr), 2);
    rawBaseW = viewportCss.width * effectiveDpr;
    rawBaseH = viewportCss.height * effectiveDpr;
  }

  const baseWidth = clampInt(rawBaseW, MIN_EXPORT_PX, MAX_EXPORT_PX);
  const baseHeight = clampInt(rawBaseH, MIN_EXPORT_PX, MAX_EXPORT_PX);

  const width = clampInt(baseWidth * scale, MIN_EXPORT_PX, MAX_EXPORT_PX);
  const height = clampInt(baseHeight * scale, MIN_EXPORT_PX, MAX_EXPORT_PX);

  return { width, height, baseWidth, baseHeight };
}

/**
 * Splits a `width × height` export into seamless tiles of at most `maxTilePx × maxTilePx`
 * with `padPx` overlap on interior edges, computing bottom-up WebGL UV offsets & scales.
 */
export function computeTileGrid(
  width: number,
  height: number,
  maxTilePx: number,
  padPx: number,
): TileSpec[] {
  const totalW = Math.max(1, Math.round(width));
  const totalH = Math.max(1, Math.round(height));
  const tileMax = Math.max(1, Math.round(maxTilePx));
  const pad = Math.max(0, Math.round(padPx));

  if (totalW <= tileMax && totalH <= tileMax && pad === 0) {
    return [
      {
        x: 0,
        y: 0,
        width: totalW,
        height: totalH,
        padLeft: 0,
        padTop: 0,
        padRight: 0,
        padBottom: 0,
        paddedX: 0,
        paddedY: 0,
        paddedWidth: totalW,
        paddedHeight: totalH,
        fullUvOffset: [0, 0],
        fullUvScale: [1, 1],
      },
    ];
  }

  const tiles: TileSpec[] = [];
  for (let y = 0; y < totalH; y += tileMax) {
    const tileH = Math.min(tileMax, totalH - y);
    for (let x = 0; x < totalW; x += tileMax) {
      const tileW = Math.min(tileMax, totalW - x);

      const paddedX = Math.max(0, x - pad);
      const paddedY = Math.max(0, y - pad);
      const paddedRight = Math.min(totalW, x + tileW + pad);
      const paddedBottom = Math.min(totalH, y + tileH + pad);
      const paddedWidth = paddedRight - paddedX;
      const paddedHeight = paddedBottom - paddedY;

      tiles.push({
        x,
        y,
        width: tileW,
        height: tileH,
        padLeft: x - paddedX,
        padTop: y - paddedY,
        padRight: paddedRight - (x + tileW),
        padBottom: paddedBottom - (y + tileH),
        paddedX,
        paddedY,
        paddedWidth,
        paddedHeight,
        fullUvOffset: [paddedX / totalW, (totalH - paddedY - paddedHeight) / totalH],
        fullUvScale: [paddedWidth / totalW, paddedHeight / totalH],
      });
    }
  }

  return tiles;
}

function computePeakMemoryMB(
  layerRgbaMB: number,
  mode: ExportMode,
  objectLayerCount: number,
  passCount: number,
  includeBackdrop: boolean,
): number {
  const objects = Math.max(0, objectLayerCount);
  const passes = Math.max(0, passCount);
  const trimmedLayerCount = objects * (1 + passes);
  const backdropLayerCount = includeBackdrop ? 1 + Math.min(passes, 5) : 0;

  switch (mode) {
    case 'image':
      return layerRgbaMB * 2.2;
    case 'zip':
      return layerRgbaMB * 2.5 + (trimmedLayerCount + backdropLayerCount) * layerRgbaMB * 0.12;
    case 'psd': {
      const workingBuffer = layerRgbaMB;
      const fullLayers = backdropLayerCount * layerRgbaMB * 0.85;
      const trimmedObjects = trimmedLayerCount * layerRgbaMB * 0.35;
      const psdOutput = Math.max(
        layerRgbaMB * 0.5,
        (trimmedLayerCount * 0.35 + backdropLayerCount) * layerRgbaMB * 0.45,
      );
      return workingBuffer + fullLayers + trimmedObjects + psdOutput;
    }
  }
}

function evaluateLevel(
  width: number,
  height: number,
  estimatedPeakMB: number,
  isMobile: boolean,
): { level: 'ok' | 'warn' | 'blocked'; reason?: string } {
  const maxSide = Math.max(width, height);
  const warnMB = isMobile ? 180 : 500;
  const blockMB = isMobile ? 500 : 1200;
  const warnSide = isMobile ? 4096 : 6144;
  const blockSide = 8192;

  if (estimatedPeakMB > blockMB || maxSide > blockSide) {
    return {
      level: 'blocked',
      reason:
        maxSide > blockSide
          ? `Dimensions ${width}×${height} exceed maximum ${blockSide}px.`
          : `Estimated peak memory (~${Math.round(estimatedPeakMB)} MB) exceeds safe limit (${blockMB} MB).`,
    };
  }

  if (estimatedPeakMB > warnMB || maxSide > warnSide) {
    return {
      level: 'warn',
      reason:
        maxSide > warnSide
          ? `Large dimensions (${width}×${height}) may be slow on this device.`
          : `High memory usage (~${Math.round(estimatedPeakMB)} MB) on this device.`,
    };
  }

  return { level: 'ok' };
}

/** Formats an estimated file size in MB as a human-friendly `~490 KB` or `~2.4 MB`. */
export function formatFileSize(mb: number): string {
  if (!Number.isFinite(mb) || mb <= 0) return '~1 KB';
  if (mb < 1) {
    return `~${Math.max(1, Math.round(mb * 1024))} KB`;
  }
  return mb < 10 ? `~${mb.toFixed(1)} MB` : `~${Math.round(mb)} MB`;
}

function computeEstimatedFileSizeMB(params: {
  width: number;
  height: number;
  layerRgbaMB: number;
  mode: ExportMode;
  format?: ImageFormat;
  jpgQuality?: number;
  objectLayerCount: number;
  passCount: number;
  includeBackdrop: boolean;
}): number {
  const { width, height, layerRgbaMB, mode, format = 'png', jpgQuality = 0.92, objectLayerCount, passCount, includeBackdrop } = params;
  const objects = Math.max(0, objectLayerCount);
  const passes = Math.max(0, passCount);
  const trimmedLayerCount = objects * (1 + passes);
  const backdropLayerCount = includeBackdrop ? 1 + Math.min(passes, 5) : 0;

  switch (mode) {
    case 'image': {
      if (format === 'jpg') {
        const q = Math.max(0.5, Math.min(1, jpgQuality));
        const qualityScale = 0.55 + 0.65 * ((q - 0.5) / 0.5);
        return ((width * height * 0.16) / BYTES_PER_MB) * qualityScale;
      }
      return (width * height * 0.25) / BYTES_PER_MB;
    }
    case 'zip': {
      const layersMB = backdropLayerCount * layerRgbaMB * 0.18 + trimmedLayerCount * layerRgbaMB * 0.08;
      return Math.max(layerRgbaMB * 0.08, layersMB);
    }
    case 'psd': {
      const layersMB = backdropLayerCount * layerRgbaMB * 0.55 + trimmedLayerCount * layerRgbaMB * 0.22;
      return Math.max(layerRgbaMB * 0.22, layersMB);
    }
  }
}

/**
 * Estimates peak RAM, output file size, and safety level (`ok` | `warn` | `blocked`) for an export configuration,
 * suggesting a `safeFit` scale/resolution whenever `level !== 'ok'`.
 */
export function estimateExportMemoryMB(params: {
  width: number;
  height: number;
  mode: ExportMode;
  format?: ImageFormat;
  jpgQuality?: number;
  objectLayerCount: number;
  passCount: number;
  includeBackdrop: boolean;
  isMobile: boolean;
  currentScale: ExportScale;
  baseWidth: number;
  baseHeight: number;
}): ExportBudgetReport {
  const {
    width,
    height,
    mode,
    format,
    jpgQuality,
    objectLayerCount,
    passCount,
    includeBackdrop,
    isMobile,
    currentScale,
    baseWidth,
    baseHeight,
  } = params;

  const layerRgbaMB = (width * height * 4) / BYTES_PER_MB;
  const estimatedPeakMB = computePeakMemoryMB(
    layerRgbaMB,
    mode,
    objectLayerCount,
    passCount,
    includeBackdrop,
  );
  const estimatedFileSizeMB = computeEstimatedFileSizeMB({
    width,
    height,
    layerRgbaMB,
    mode,
    format,
    jpgQuality,
    objectLayerCount,
    passCount,
    includeBackdrop,
  });
  const { level, reason } = evaluateLevel(width, height, estimatedPeakMB, isMobile);

  if (level === 'ok') {
    return {
      width,
      height,
      layerRgbaMB,
      estimatedPeakMB,
      estimatedFileSizeMB,
      level,
    };
  }

  let safeFit: { scale: ExportScale; width: number; height: number } | undefined;
  const candidateScales: ExportScale[] = ([2, 1] as ExportScale[]).filter((s) => s < currentScale);

  for (const s of candidateScales) {
    const cw = clampInt(baseWidth * s, MIN_EXPORT_PX, MAX_EXPORT_PX);
    const ch = clampInt(baseHeight * s, MIN_EXPORT_PX, MAX_EXPORT_PX);
    const cLayerMB = (cw * ch * 4) / BYTES_PER_MB;
    const cPeakMB = computePeakMemoryMB(cLayerMB, mode, objectLayerCount, passCount, includeBackdrop);
    if (evaluateLevel(cw, ch, cPeakMB, isMobile).level === 'ok') {
      safeFit = { scale: s, width: cw, height: ch };
      break;
    }
  }

  if (!safeFit) {
    const warnMB = isMobile ? 180 : 500;
    const warnSide = isMobile ? 4096 : 6144;
    const baseMaxSide = Math.max(baseWidth, baseHeight);
    const sideFactor = baseMaxSide > warnSide ? warnSide / baseMaxSide : 1;
    const baseLayerMB = (baseWidth * baseHeight * 4) / BYTES_PER_MB;
    const basePeakMB = computePeakMemoryMB(
      baseLayerMB,
      mode,
      objectLayerCount,
      passCount,
      includeBackdrop,
    );
    const memFactor = basePeakMB > warnMB ? Math.sqrt((warnMB * 0.9) / basePeakMB) : 1;
    const factor = Math.min(sideFactor, memFactor, 1);

    const safeW = clampInt(baseWidth * factor, MIN_EXPORT_PX, warnSide);
    const safeH = clampInt(baseHeight * factor, MIN_EXPORT_PX, warnSide);
    safeFit = { scale: 1, width: safeW, height: safeH };
  }

  return {
    width,
    height,
    layerRgbaMB,
    estimatedPeakMB,
    estimatedFileSizeMB,
    level,
    reason,
    safeFit,
  };
}
