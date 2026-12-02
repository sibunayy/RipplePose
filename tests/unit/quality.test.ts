import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  QUALITY,
  QUALITY_STORAGE_KEY,
  createMotionGate,
  isMobileUA,
  isQualityLevel,
  isSoftwareRenderer,
  pickQuality,
  readRendererName,
  readStoredQuality,
  writeStoredQuality,
} from '../../src/platform/quality';

const desktop = { dpr: 2, maxTextureSize: 16384, isMobileUA: false };

describe('pickQuality', () => {
  it('desktop defaults to high', () => {
    expect(pickQuality(desktop)).toBe('high');
  });

  it('iPad UA never exceeds high', () => {
    const order = ['low', 'medium', 'high', 'ultra'];
    const q = pickQuality({ dpr: 2, maxTextureSize: 16384, isMobileUA: true, memoryGB: 16 });
    expect(order.indexOf(q)).toBeLessThanOrEqual(order.indexOf('high'));
  });

  it('small maxTextureSize caps at medium', () => {
    expect(pickQuality({ ...desktop, maxTextureSize: 4096 })).toBe('medium');
    expect(pickQuality({ ...desktop, maxTextureSize: 4096, isMobileUA: true })).toBe('medium');
  });

  it('keeps medium for 8192-and-up textures only when nothing else lowers it', () => {
    expect(pickQuality({ ...desktop, maxTextureSize: 8192 })).toBe('high');
  });

  it('very little memory or a tiny texture limit gives low', () => {
    expect(pickQuality({ ...desktop, memoryGB: 1 })).toBe('low');
    expect(pickQuality({ ...desktop, maxTextureSize: 2048 })).toBe('low');
  });

  it('low memory caps at medium', () => {
    expect(pickQuality({ ...desktop, memoryGB: 2 })).toBe('medium');
  });

  it('a software renderer gives low, whatever its limits', () => {
    const swiftshader = 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)';
    expect(pickQuality({ ...desktop, maxTextureSize: 8192, renderer: swiftshader })).toBe('low');
    expect(pickQuality({ ...desktop, isMobileUA: true, renderer: 'llvmpipe (LLVM 17.0.6, 256 bits)' })).toBe('low');
  });

  it('a hardware renderer keeps the level its limits allow', () => {
    expect(pickQuality({ ...desktop, renderer: 'Apple GPU' })).toBe('high');
    expect(pickQuality({ ...desktop, renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)' })).toBe('high');
  });
});

describe('isSoftwareRenderer', () => {
  it('knows the CPU rasterisers browsers fall back to', () => {
    for (const r of [
      'Google SwiftShader',
      'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
      'llvmpipe (LLVM 15.0.7, 256 bits)',
      'softpipe',
      'ANGLE (Mesa, lavapipe (LLVM 17.0.6, 256 bits), Vulkan 1.3)',
      'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)',
    ]) {
      expect(isSoftwareRenderer(r), r).toBe(true);
    }
  });

  it('leaves GPUs and unknown renderers alone', () => {
    for (const r of [undefined, '', 'Apple GPU', 'WebKit WebGL', 'Adreno (TM) 740', 'Mali-G78', 'ANGLE (Intel, Intel(R) UHD Graphics 620, D3D11)']) {
      expect(isSoftwareRenderer(r), String(r)).toBe(false);
    }
  });
});

describe('readRendererName', () => {
  const UNMASKED = 0x9246;
  function fakeGl(renderer: unknown, unmasked?: string) {
    const getExtension = vi.fn(() => (unmasked === undefined ? null : { UNMASKED_RENDERER_WEBGL: UNMASKED }));
    const gl = {
      RENDERER: 0x1f01,
      getParameter: (p: number) => (p === UNMASKED ? unmasked : renderer),
      getExtension,
    };
    return { gl: gl as unknown as WebGLRenderingContext, getExtension };
  }

  it('uses the unmasked name behind a masked RENDERER', () => {
    const { gl } = fakeGl('WebKit WebGL', 'Google SwiftShader');
    expect(readRendererName(gl)).toBe('Google SwiftShader');
  });

  it('takes a real RENDERER as is, without asking for the debug extension', () => {
    const { gl, getExtension } = fakeGl('llvmpipe, or similar', 'never read');
    expect(readRendererName(gl)).toBe('llvmpipe, or similar');
    expect(getExtension).not.toHaveBeenCalled();
  });

  it('falls back to the masked name when the extension is unavailable', () => {
    const { gl } = fakeGl('WebKit WebGL');
    expect(readRendererName(gl)).toBe('WebKit WebGL');
  });

  it('never throws', () => {
    const gl = {
      getParameter: () => {
        throw new Error('lost');
      },
    } as unknown as WebGLRenderingContext;
    expect(readRendererName(gl)).toBeUndefined();
  });
});

describe('QUALITY presets', () => {
  it('match the brief', () => {
    expect(QUALITY).toEqual({
      low: { dpr: [1, 1], shadowMap: 512, maxTexture: 1024 },
      medium: { dpr: [1, 1.5], shadowMap: 1024, maxTexture: 2048 },
      high: { dpr: [1, 2], shadowMap: 2048, maxTexture: 2048 },
      ultra: { dpr: [1, 2], shadowMap: 4096, maxTexture: 4096 },
    });
  });
});

describe('isMobileUA', () => {
  const ipadSafari =
    'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
  const macUA =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';
  it('detects iPad and iPhone UAs', () => {
    expect(isMobileUA(ipadSafari, 5)).toBe(true);
    expect(isMobileUA('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', 5)).toBe(true);
  });
  it('treats iPadOS desktop-mode (Macintosh + touch) as mobile, a real Mac as desktop', () => {
    expect(isMobileUA(macUA, 5)).toBe(true);
    expect(isMobileUA(macUA, 0)).toBe(false);
    expect(isMobileUA(macUA, 1)).toBe(false);
  });
  it('treats Android as mobile', () => {
    expect(isMobileUA('Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile', 5)).toBe(true);
  });
});

describe('stored quality override', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('round-trips a level under ripplepose:quality', () => {
    expect(QUALITY_STORAGE_KEY).toBe('ripplepose:quality');
    expect(readStoredQuality()).toBeNull();
    writeStoredQuality('low');
    expect(store.get('ripplepose:quality')).toBe('low');
    expect(readStoredQuality()).toBe('low');
  });
  it('ignores junk', () => {
    store.set(QUALITY_STORAGE_KEY, 'extreme');
    expect(readStoredQuality()).toBeNull();
    expect(isQualityLevel('extreme')).toBe(false);
  });
  it('never throws when storage is blocked', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    });
    expect(readStoredQuality()).toBeNull();
    expect(() => writeStoredQuality('high')).not.toThrow();
  });
});

describe('createMotionGate', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('reports moving at once and settled 150ms after the last stop', () => {
    const changes: boolean[] = [];
    const gate = createMotionGate((m) => changes.push(m));
    gate.start();
    gate.start();
    expect(changes).toEqual([true]);
    gate.stop();
    vi.advanceTimersByTime(149);
    expect(changes).toEqual([true]);
    vi.advanceTimersByTime(1);
    expect(changes).toEqual([true, false]);
  });

  it('a new start inside the settle window cancels the restore', () => {
    const changes: boolean[] = [];
    const gate = createMotionGate((m) => changes.push(m));
    gate.start();
    gate.stop();
    vi.advanceTimersByTime(100);
    gate.start();
    vi.advanceTimersByTime(1000);
    expect(changes).toEqual([true]);
    gate.stop();
    vi.advanceTimersByTime(150);
    expect(changes).toEqual([true, false]);
  });

  it('dispose drops the pending restore', () => {
    const changes: boolean[] = [];
    const gate = createMotionGate((m) => changes.push(m));
    gate.start();
    gate.stop();
    gate.dispose();
    vi.advanceTimersByTime(500);
    expect(changes).toEqual([true]);
  });
});

describe('useQuality auto detection & chooseAuto', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('setAuto preserves detectedLevel and rendererName even when source is user, and chooseAuto restores detectedLevel', async () => {
    vi.resetModules();
    const q = await import('../../src/platform/quality');

    q.useQuality.getState().choose('ultra');
    expect(q.useQuality.getState().level).toBe('ultra');
    expect(q.useQuality.getState().source).toBe('user');
    expect(store.get(q.QUALITY_STORAGE_KEY)).toBe('ultra');

    q.useQuality.getState().setAuto('high', 'Apple GPU');
    expect(q.useQuality.getState().level).toBe('ultra');
    expect(q.useQuality.getState().source).toBe('user');
    expect(q.useQuality.getState().detectedLevel).toBe('high');
    expect(q.useQuality.getState().rendererName).toBe('Apple GPU');

    q.useQuality.getState().chooseAuto();
    expect(store.has(q.QUALITY_STORAGE_KEY)).toBe(false);
    expect(q.useQuality.getState().level).toBe('high');
    expect(q.useQuality.getState().source).toBe('auto');
  });
});

describe('useQuality Work mode', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('drops to low, leaves the saved user tier untouched, and restores it on exit', async () => {
    vi.resetModules();
    const q = await import('../../src/platform/quality');

    q.useQuality.getState().choose('ultra');
    expect(store.get(q.QUALITY_STORAGE_KEY)).toBe('ultra');

    q.useQuality.getState().toggleWorkMode();
    expect(q.useQuality.getState().workMode).toBe(true);
    expect(q.useQuality.getState().level).toBe('low');
    expect(q.useQuality.getState().source).toBe('user');
    expect(store.get(q.QUALITY_STORAGE_KEY)).toBe('ultra');

    q.useQuality.getState().setWorkMode(false);
    expect(q.useQuality.getState().workMode).toBe(false);
    expect(q.useQuality.getState().level).toBe('ultra');
    expect(q.useQuality.getState().source).toBe('user');
    expect(q.useQuality.getState().savedLevelBeforeWork).toBeNull();
  });

  it('restores the detected auto tier when Work mode was entered from auto', async () => {
    vi.resetModules();
    const q = await import('../../src/platform/quality');

    q.useQuality.getState().setAuto('high', 'Apple GPU');
    expect(q.useQuality.getState().level).toBe('high');
    expect(q.useQuality.getState().source).toBe('auto');

    q.useQuality.getState().toggleWorkMode();
    expect(q.useQuality.getState().level).toBe('low');

    q.useQuality.getState().toggleWorkMode();
    expect(q.useQuality.getState().workMode).toBe(false);
    expect(q.useQuality.getState().level).toBe('high');
    expect(q.useQuality.getState().source).toBe('auto');
  });

  it('does not let a device probe override the Work mode level', async () => {
    vi.resetModules();
    const q = await import('../../src/platform/quality');

    q.useQuality.getState().setAuto('high');
    q.useQuality.getState().setWorkMode(true);
    q.useQuality.getState().setAuto('ultra', 'NVIDIA');

    expect(q.useQuality.getState().level).toBe('low');
    expect(q.useQuality.getState().detectedLevel).toBe('ultra');
    expect(q.useQuality.getState().rendererName).toBe('NVIDIA');

    q.useQuality.getState().setWorkMode(false);
    expect(q.useQuality.getState().level).toBe('ultra');
  });

  it('falls back to the detected tier when no saved level exists', async () => {
    vi.resetModules();
    const q = await import('../../src/platform/quality');

    q.useQuality.getState().setAuto('medium');
    q.useQuality.getState().setWorkMode(true);
    expect(q.useQuality.getState().savedLevelBeforeWork).toBe('medium');

    q.useQuality.setState({ savedLevelBeforeWork: null });
    q.useQuality.getState().setWorkMode(false);
    expect(q.useQuality.getState().level).toBe('medium');
  });

  it('choosing a preset or auto exits Work mode cleanly', async () => {
    vi.resetModules();
    const q = await import('../../src/platform/quality');

    q.useQuality.getState().choose('high');
    q.useQuality.getState().setWorkMode(true);
    q.useQuality.getState().choose('medium');
    expect(q.useQuality.getState().workMode).toBe(false);
    expect(q.useQuality.getState().level).toBe('medium');
    expect(q.useQuality.getState().savedLevelBeforeWork).toBeNull();
    expect(store.get(q.QUALITY_STORAGE_KEY)).toBe('medium');

    q.useQuality.getState().setWorkMode(true);
    q.useQuality.getState().chooseAuto();
    expect(q.useQuality.getState().workMode).toBe(false);
    expect(q.useQuality.getState().source).toBe('auto');
    expect(q.useQuality.getState().savedLevelBeforeWork).toBeNull();
  });

  it('setWorkMode is idempotent', async () => {
    vi.resetModules();
    const q = await import('../../src/platform/quality');

    q.useQuality.getState().choose('ultra');
    q.useQuality.getState().setWorkMode(true);
    q.useQuality.getState().setWorkMode(true);
    expect(q.useQuality.getState().savedLevelBeforeWork).toBe('ultra');

    q.useQuality.getState().setWorkMode(false);
    q.useQuality.getState().setWorkMode(false);
    expect(q.useQuality.getState().level).toBe('ultra');
  });
});

describe('blocked storage at import time', () => {
  it('importing and using quality never throws when touching localStorage throws', async () => {
    const desc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('denied', 'SecurityError');
      },
    });
    try {
      vi.resetModules();
      const q = await import('../../src/platform/quality');
      expect(() => q.pickQuality({ dpr: 2, maxTextureSize: 16384, isMobileUA: false })).not.toThrow();
      expect(() => q.useQuality.getState().load()).not.toThrow();
      expect(() => q.useQuality.getState().choose('low')).not.toThrow();
      expect(q.useQuality.getState().level).toBe('low');
    } finally {
      if (desc) Object.defineProperty(globalThis, 'localStorage', desc);
      else delete (globalThis as { localStorage?: unknown }).localStorage;
    }
  });
});
