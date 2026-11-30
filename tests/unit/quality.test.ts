import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  QUALITY,
  QUALITY_STORAGE_KEY,
  createMotionGate,
  isMobileUA,
  isQualityLevel,
  pickQuality,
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
