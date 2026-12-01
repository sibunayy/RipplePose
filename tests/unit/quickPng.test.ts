import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  computeExportCropRect,
  hasAnyTransparentPixel,
  makePngFilename,
  shareOrDownloadPng,
} from '../../src/export/quickPng';
import { computeViewfinderRect, FRAME_PRESET_SIZES } from '../../src/viewport/cameraMath';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('computeExportCropRect', () => {
  it('maps full-frame (free) viewfinder at DPR 2', () => {
    const cssSize = { width: 1024, height: 768 };
    const bufferSize = { width: 2048, height: 1536 };
    const vf = computeViewfinderRect(cssSize, {
      preset: 'free',
      widthPx: 1920,
      heightPx: 1080,
    });

    expect(computeExportCropRect(bufferSize, cssSize, vf)).toEqual({
      x: 0,
      y: 0,
      width: 2048,
      height: 1536,
    });
  });

  it('maps 16:9 viewfinder with DPR scaling', () => {
    const cssSize = { width: 800, height: 1000 };
    const bufferSize = { width: 1600, height: 2000 };
    const preset = FRAME_PRESET_SIZES['16:9'];
    const vf = computeViewfinderRect(cssSize, {
      preset: '16:9',
      widthPx: preset.widthPx,
      heightPx: preset.heightPx,
    });

    const rect = computeExportCropRect(bufferSize, cssSize, vf);
    expect(rect.x).toBe(40);
    expect(rect.width).toBe(1520);
    expect(rect.width / rect.height).toBeCloseTo(16 / 9, 2);
    expect(rect.x + rect.width).toBeLessThanOrEqual(bufferSize.width);
    expect(rect.y + rect.height).toBeLessThanOrEqual(bufferSize.height);
  });

  it('maps A4 Portrait viewfinder', () => {
    const cssSize = { width: 1200, height: 800 };
    const bufferSize = { width: 2400, height: 1600 };
    const preset = FRAME_PRESET_SIZES['a4-portrait'];
    const vf = computeViewfinderRect(cssSize, {
      preset: 'a4-portrait',
      widthPx: preset.widthPx,
      heightPx: preset.heightPx,
    });

    const rect = computeExportCropRect(bufferSize, cssSize, vf);
    expect(rect.y).toBe(40);
    expect(rect.height).toBe(1520);
    expect(rect.width / rect.height).toBeCloseTo(2480 / 3508, 2);
  });

  it('maps 1:1 viewfinder at fractional DPR', () => {
    const cssSize = { width: 1000, height: 600 };
    const bufferSize = { width: 1500, height: 900 };
    const preset = FRAME_PRESET_SIZES['1:1'];
    const vf = computeViewfinderRect(cssSize, {
      preset: '1:1',
      widthPx: preset.widthPx,
      heightPx: preset.heightPx,
    });

    const rect = computeExportCropRect(bufferSize, cssSize, vf);
    expect(rect.width).toBe(rect.height);
    expect(rect.y).toBe(30);
    expect(rect.height).toBe(840);
  });

  it('inverts Y from top-down CSS coordinates to bottom-up WebGL pixels', () => {
    const cssSize = { width: 1000, height: 800 };
    const bufferSize = { width: 2000, height: 1600 };
    // Top-down CSS box from y=50..250 (near top of screen)
    const rect = computeExportCropRect(bufferSize, cssSize, {
      x: 100,
      y: 50,
      width: 400,
      height: 200,
    });

    expect(rect).toEqual({
      x: 200,
      y: 1100, // 1600 - (50 + 200) * 2
      width: 800,
      height: 400,
    });
  });

  it('clamps out-of-bounds viewfinders strictly inside buffer dimensions', () => {
    const cssSize = { width: 1000, height: 800 };
    const bufferSize = { width: 1000, height: 800 };

    expect(
      computeExportCropRect(bufferSize, cssSize, {
        x: -50,
        y: -20,
        width: 1200,
        height: 900,
      }),
    ).toEqual({ x: 0, y: 0, width: 1000, height: 800 });

    const farOutside = computeExportCropRect(bufferSize, cssSize, {
      x: 1500,
      y: 1500,
      width: 100,
      height: 100,
    });
    expect(farOutside.x).toBeGreaterThanOrEqual(0);
    expect(farOutside.y).toBeGreaterThanOrEqual(0);
    expect(farOutside.x + farOutside.width).toBeLessThanOrEqual(1000);
    expect(farOutside.y + farOutside.height).toBeLessThanOrEqual(800);
    expect(farOutside.width).toBeGreaterThanOrEqual(1);
    expect(farOutside.height).toBeGreaterThanOrEqual(1);
  });
});

describe('hasAnyTransparentPixel', () => {
  it('returns false for opaque RGBA buffers', () => {
    const pixels = new Uint8Array([
      255, 0, 0, 255,
      0, 255, 0, 250,
    ]);
    expect(hasAnyTransparentPixel(pixels)).toBe(false);
  });

  it('returns true when any pixel has alpha < 250', () => {
    const pixels = new Uint8Array([
      255, 0, 0, 255,
      0, 255, 0, 249,
    ]);
    expect(hasAnyTransparentPixel(pixels)).toBe(true);

    const zeroAlpha = new Uint8Array([10, 20, 30, 0]);
    expect(hasAnyTransparentPixel(zeroAlpha)).toBe(true);
  });
});

describe('makePngFilename', () => {
  it('formats local date/time as ripplepose-YYYYMMDD-HHMMSS.png', () => {
    const fixed = new Date(2026, 3, 5, 9, 4, 7); // 2026-04-05 09:04:07 local
    expect(makePngFilename(fixed)).toBe('ripplepose-20260405-090407.png');
  });
});

describe('shareOrDownloadPng', () => {
  function setupDomMocks() {
    const click = vi.fn();
    const remove = vi.fn();
    const appendChild = vi.fn();
    const anchor = {
      href: '',
      download: '',
      rel: '',
      style: { display: '' },
      click,
      remove,
    };

    vi.stubGlobal('document', {
      createElement: vi.fn(() => anchor),
      body: { appendChild },
    });

    const createObjectURL = vi.fn(() => 'blob:ripplepose-test');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });

    return { anchor, click, remove, appendChild, createObjectURL, revokeObjectURL };
  }

  it('uses navigator.share on iPad/mobile when canShare returns true', async () => {
    const dom = setupDomMocks();
    const share = vi.fn().mockResolvedValue(undefined);
    const canShare = vi.fn(() => true);

    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
      maxTouchPoints: 5,
      share,
      canShare,
    });

    const blob = new Blob(['png-bytes'], { type: 'image/png' });
    const result = await shareOrDownloadPng(blob, 'ripplepose-test.png');

    expect(result).toBe('shared');
    expect(canShare).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledTimes(1);
    const shareArg = share.mock.calls[0]?.[0] as { files: File[]; title: string };
    expect(shareArg.title).toBe('RipplePose');
    expect(shareArg.files).toHaveLength(1);
    expect(shareArg.files[0]?.name).toBe('ripplepose-test.png');
    expect(dom.click).not.toHaveBeenCalled();
  });

  it('returns cancelled without throwing or downloading when Share Sheet is dismissed', async () => {
    const dom = setupDomMocks();
    const abortErr = Object.assign(new Error('Share cancelled'), { name: 'AbortError' });
    const share = vi.fn().mockRejectedValue(abortErr);
    const canShare = vi.fn(() => true);

    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)',
      maxTouchPoints: 5,
      share,
      canShare,
    });

    const blob = new Blob(['png-bytes'], { type: 'image/png' });
    const result = await shareOrDownloadPng(blob, 'ripplepose-test.png');

    expect(result).toBe('cancelled');
    expect(dom.click).not.toHaveBeenCalled();
    expect(dom.createObjectURL).not.toHaveBeenCalled();
  });

  it('falls back to <a download> and revokes object URL on desktop', async () => {
    vi.useFakeTimers();
    const dom = setupDomMocks();

    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      maxTouchPoints: 0,
    });

    const blob = new Blob(['png-bytes'], { type: 'image/png' });
    const result = await shareOrDownloadPng(blob, 'ripplepose-desktop.png');

    expect(result).toBe('downloaded');
    expect(dom.createObjectURL).toHaveBeenCalledWith(blob);
    expect(dom.anchor.href).toBe('blob:ripplepose-test');
    expect(dom.anchor.download).toBe('ripplepose-desktop.png');
    expect(dom.appendChild).toHaveBeenCalledWith(dom.anchor);
    expect(dom.click).toHaveBeenCalledTimes(1);
    expect(dom.remove).toHaveBeenCalledTimes(1);

    vi.runAllTimers();
    expect(dom.revokeObjectURL).toHaveBeenCalledWith('blob:ripplepose-test');
  });
});
