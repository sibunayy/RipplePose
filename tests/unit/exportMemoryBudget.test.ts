import { describe, expect, it } from 'vitest';
import {
  computeTileGrid,
  estimateExportMemoryMB,
  formatFileSize,
  resolveExportDimensions,
} from '../../src/export/memoryBudget';

describe('resolveExportDimensions', () => {
  it('uses fixed frame preset dimensions when preset !== free', () => {
    const res = resolveExportDimensions(
      { preset: '16:9', widthPx: 1920, heightPx: 1080 },
      { width: 800, height: 600 },
      2,
      2,
    );
    expect(res).toEqual({
      baseWidth: 1920,
      baseHeight: 1080,
      width: 3840,
      height: 2160,
    });
  });

  it('uses viewportCss * min(dpr, 2) when preset === free', () => {
    const res = resolveExportDimensions(
      { preset: 'free', widthPx: 1920, heightPx: 1080 },
      { width: 1024, height: 768 },
      3,
      1,
    );
    expect(res).toEqual({
      baseWidth: 2048,
      baseHeight: 1536,
      width: 2048,
      height: 1536,
    });
  });

  it('clamps dimensions to 256..8192', () => {
    const tooSmall = resolveExportDimensions(
      { preset: 'free', widthPx: 100, heightPx: 100 },
      { width: 100, height: 120 },
      1,
      1,
    );
    expect(tooSmall.width).toBe(256);
    expect(tooSmall.height).toBe(256);

    const tooLarge = resolveExportDimensions(
      { preset: 'a4-portrait', widthPx: 2480, heightPx: 3508 },
      { width: 1000, height: 1000 },
      2,
      4,
    );
    expect(tooLarge.width).toBe(8192);
    expect(tooLarge.height).toBe(8192);
  });
});

describe('computeTileGrid', () => {
  it('returns a single unit tile when within maxTilePx and padPx === 0', () => {
    const tiles = computeTileGrid(1920, 1080, 2048, 0);
    expect(tiles).toHaveLength(1);
    expect(tiles[0]).toEqual({
      x: 0,
      y: 0,
      width: 1920,
      height: 1080,
      padLeft: 0,
      padTop: 0,
      padRight: 0,
      padBottom: 0,
      paddedX: 0,
      paddedY: 0,
      paddedWidth: 1920,
      paddedHeight: 1080,
      fullUvOffset: [0, 0],
      fullUvScale: [1, 1],
    });
  });

  it('splits into seamless padded tiles with bottom-up WebGL UV rects', () => {
    const tiles = computeTileGrid(3000, 2500, 2000, 16);
    expect(tiles).toHaveLength(4);

    // Top-left tile: x=0..2000, y=0..2000; padded 0..2016, 0..2016
    expect(tiles[0]).toMatchObject({
      x: 0,
      y: 0,
      width: 2000,
      height: 2000,
      padLeft: 0,
      padTop: 0,
      padRight: 16,
      padBottom: 16,
      paddedX: 0,
      paddedY: 0,
      paddedWidth: 2016,
      paddedHeight: 2016,
    });
    expect(tiles[0]!.fullUvOffset[0]).toBeCloseTo(0);
    expect(tiles[0]!.fullUvOffset[1]).toBeCloseTo((2500 - 2016) / 2500);
    expect(tiles[0]!.fullUvScale[0]).toBeCloseTo(2016 / 3000);
    expect(tiles[0]!.fullUvScale[1]).toBeCloseTo(2016 / 2500);

    // Bottom-right tile: x=2000..3000, y=2000..2500; padded 1984..3000, 1984..2500
    expect(tiles[3]).toMatchObject({
      x: 2000,
      y: 2000,
      width: 1000,
      height: 500,
      padLeft: 16,
      padTop: 16,
      padRight: 0,
      padBottom: 0,
      paddedX: 1984,
      paddedY: 1984,
      paddedWidth: 1016,
      paddedHeight: 516,
    });
    expect(tiles[3]!.fullUvOffset[0]).toBeCloseTo(1984 / 3000);
    expect(tiles[3]!.fullUvOffset[1]).toBeCloseTo(0);
  });
});

describe('estimateExportMemoryMB', () => {
  it('returns ok for standard 1080p image export', () => {
    const est = estimateExportMemoryMB({
      width: 1920,
      height: 1080,
      mode: 'image',
      objectLayerCount: 2,
      passCount: 0,
      includeBackdrop: true,
      isMobile: true,
      currentScale: 1,
      baseWidth: 1920,
      baseHeight: 1080,
    });
    expect(est.level).toBe('ok');
    expect(est.layerRgbaMB).toBeCloseTo((1920 * 1080 * 4) / (1024 * 1024), 2);
    expect(est.safeFit).toBeUndefined();
  });

  it('warns on mobile for >4096px or >180MB and provides safeFit', () => {
    const est = estimateExportMemoryMB({
      width: 3840,
      height: 2160,
      mode: 'psd',
      objectLayerCount: 4,
      passCount: 3,
      includeBackdrop: true,
      isMobile: true,
      currentScale: 2,
      baseWidth: 1920,
      baseHeight: 1080,
    });
    expect(est.level).toBe('warn');
    expect(est.safeFit).toBeDefined();
    expect(est.safeFit!.scale).toBe(1);
    expect(est.safeFit!.width).toBe(1920);
    expect(est.safeFit!.height).toBe(1080);
  });

  it('blocks extreme 8192x8192 multi-layer PSD on mobile and suggests safeFit', () => {
    const est = estimateExportMemoryMB({
      width: 8192,
      height: 8192,
      mode: 'psd',
      objectLayerCount: 5,
      passCount: 4,
      includeBackdrop: true,
      isMobile: true,
      currentScale: 4,
      baseWidth: 2048,
      baseHeight: 2048,
    });
    expect(est.level).toBe('blocked');
    expect(est.reason).toBeTruthy();
    expect(est.safeFit).toBeDefined();
    expect(est.safeFit!.width).toBeLessThanOrEqual(4096);
  });

  it('allows higher memory budgets on desktop than mobile', () => {
    const params = {
      width: 3840,
      height: 2160,
      mode: 'psd' as const,
      objectLayerCount: 4,
      passCount: 3,
      includeBackdrop: true,
      currentScale: 2 as const,
      baseWidth: 1920,
      baseHeight: 1080,
    };
    const mobile = estimateExportMemoryMB({ ...params, isMobile: true });
    const desktop = estimateExportMemoryMB({ ...params, isMobile: false });
    expect(mobile.level).toBe('warn');
    expect(desktop.level).toBe('ok');
  });

  it('estimates realistic compressed file sizes separately from peak RAM (#55)', () => {
    const pngEst = estimateExportMemoryMB({
      width: 1920,
      height: 1080,
      mode: 'image',
      format: 'png',
      objectLayerCount: 1,
      passCount: 0,
      includeBackdrop: false,
      isMobile: true,
      currentScale: 1,
      baseWidth: 1920,
      baseHeight: 1080,
    });
    expect(pngEst.estimatedFileSizeMB).toBeCloseTo(0.494, 2);
    expect(formatFileSize(pngEst.estimatedFileSizeMB)).toBe('~506 KB');
    expect(pngEst.estimatedPeakMB).toBeGreaterThan(15);

    const jpgEst = estimateExportMemoryMB({
      width: 1920,
      height: 1080,
      mode: 'image',
      format: 'jpg',
      jpgQuality: 0.92,
      objectLayerCount: 1,
      passCount: 0,
      includeBackdrop: false,
      isMobile: true,
      currentScale: 1,
      baseWidth: 1920,
      baseHeight: 1080,
    });
    expect(jpgEst.estimatedFileSizeMB).toBeLessThan(pngEst.estimatedFileSizeMB);
    expect(formatFileSize(jpgEst.estimatedFileSizeMB)).toMatch(/KB$/);

    const zipEst = estimateExportMemoryMB({
      width: 1920,
      height: 1080,
      mode: 'zip',
      objectLayerCount: 2,
      passCount: 1,
      includeBackdrop: true,
      isMobile: true,
      currentScale: 1,
      baseWidth: 1920,
      baseHeight: 1080,
    });
    expect(zipEst.estimatedFileSizeMB).toBeGreaterThan(1);
    expect(zipEst.estimatedFileSizeMB).toBeLessThan(10);
    expect(formatFileSize(zipEst.estimatedFileSizeMB)).toMatch(/MB$/);

    const psdEst = estimateExportMemoryMB({
      width: 1920,
      height: 1080,
      mode: 'psd',
      objectLayerCount: 2,
      passCount: 1,
      includeBackdrop: true,
      isMobile: true,
      currentScale: 1,
      baseWidth: 1920,
      baseHeight: 1080,
    });
    expect(psdEst.estimatedFileSizeMB).toBeGreaterThan(zipEst.estimatedFileSizeMB);
  });

  it('scales PSD/ZIP peak RAM and file size with per-object pass count', () => {
    const oneObj = estimateExportMemoryMB({
      width: 1920,
      height: 1080,
      mode: 'psd',
      objectLayerCount: 1,
      passCount: 3,
      includeBackdrop: false,
      isMobile: true,
      currentScale: 1,
      baseWidth: 1920,
      baseHeight: 1080,
    });
    const threeObjs = estimateExportMemoryMB({
      width: 1920,
      height: 1080,
      mode: 'psd',
      objectLayerCount: 3,
      passCount: 3,
      includeBackdrop: false,
      isMobile: true,
      currentScale: 1,
      baseWidth: 1920,
      baseHeight: 1080,
    });
    expect(threeObjs.estimatedPeakMB).toBeGreaterThan(oneObj.estimatedPeakMB * 2);
    expect(threeObjs.estimatedFileSizeMB).toBeGreaterThan(oneObj.estimatedFileSizeMB * 2.5);
  });
});
