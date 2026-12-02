import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ONBOARDING_STORAGE_KEY,
  hasSeenOnboarding,
  isE2eSession,
  markOnboardingSeen,
  resetOnboardingSeen,
  shouldAutoShowWelcome,
} from '../../src/platform/onboarding';

describe('onboarding persistence and auto-show logic', () => {
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
    vi.stubGlobal('window', {
      location: { search: '' },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('tracks seen state via markOnboardingSeen and resetOnboardingSeen', () => {
    expect(hasSeenOnboarding()).toBe(false);
    expect(shouldAutoShowWelcome()).toBe(true);

    markOnboardingSeen();
    expect(store.get(ONBOARDING_STORAGE_KEY)).toBe('1');
    expect(hasSeenOnboarding()).toBe(true);
    expect(shouldAutoShowWelcome()).toBe(false);

    resetOnboardingSeen();
    expect(hasSeenOnboarding()).toBe(false);
    expect(shouldAutoShowWelcome()).toBe(true);
  });

  it('suppresses auto-welcome when ?e2e is present in URL', () => {
    vi.stubGlobal('window', {
      location: { search: '?e2e=1' },
    });
    expect(isE2eSession()).toBe(true);
    expect(shouldAutoShowWelcome()).toBe(false);
  });

  it('never throws when localStorage or window is unavailable', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    });
    vi.unstubAllGlobals();
    expect(() => hasSeenOnboarding()).not.toThrow();
    expect(() => markOnboardingSeen()).not.toThrow();
    expect(() => resetOnboardingSeen()).not.toThrow();
    expect(isE2eSession()).toBe(false);
  });
});
