import { afterEach, describe, expect, it, vi } from 'vitest';
import { prefersReducedMotion, subscribeReducedMotion } from '../../src/platform/reducedMotion';

describe('prefersReducedMotion', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns true when matchMedia matches reduce', () => {
    vi.stubGlobal('window', {
      matchMedia: vi.fn(() => ({ matches: true })),
    });
    expect(prefersReducedMotion()).toBe(true);
  });

  it('returns false when matchMedia does not match reduce', () => {
    vi.stubGlobal('window', {
      matchMedia: vi.fn(() => ({ matches: false })),
    });
    expect(prefersReducedMotion()).toBe(false);
  });

  it('returns false safely when window or matchMedia is missing', () => {
    vi.stubGlobal('window', undefined);
    expect(prefersReducedMotion()).toBe(false);
  });

  it('subscribeReducedMotion attaches and removes change listener', () => {
    const addEventListener = vi.fn();
    const removeEventListener = vi.fn();
    vi.stubGlobal('window', {
      matchMedia: vi.fn(() => ({
        matches: false,
        addEventListener,
        removeEventListener,
      })),
    });

    const cb = vi.fn();
    const unsub = subscribeReducedMotion(cb);
    expect(addEventListener).toHaveBeenCalledWith('change', cb);
    unsub();
    expect(removeEventListener).toHaveBeenCalledWith('change', cb);
  });
});
