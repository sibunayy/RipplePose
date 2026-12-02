import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  THEME_STORAGE_KEY,
  applyResolvedTheme,
  initTheme,
  resolveTheme,
  useTheme,
} from '../../src/platform/theme';

describe('resolveTheme', () => {
  it('honors explicit dark/light preferences regardless of system setting', () => {
    expect(resolveTheme('dark', true)).toBe('dark');
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('light', false)).toBe('light');
  });

  it('follows system preference when preference is system', () => {
    expect(resolveTheme('system', true)).toBe('light');
    expect(resolveTheme('system', false)).toBe('dark');
  });
});

describe('theme store & DOM integration', () => {
  const store = new Map<string, string>();
  const attrs = new Map<string, string>();
  const metaThemeColor = new Map<string, string>();
  const metaColorScheme = new Map<string, string>();
  let systemPrefersLight = false;
  let listeners = new Set<(e: { matches: boolean }) => void>();
  let cleanup: (() => void) | undefined;

  function installDomMocks() {
    store.clear();
    attrs.clear();
    metaThemeColor.clear();
    metaColorScheme.clear();
    listeners = new Set();

    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });

    vi.stubGlobal('document', {
      documentElement: {
        setAttribute: (k: string, v: string) => void attrs.set(k, v),
      },
      querySelector: (sel: string) => {
        if (sel === 'meta[name="theme-color"]') {
          return { setAttribute: (k: string, v: string) => void metaThemeColor.set(k, v) };
        }
        if (sel === 'meta[name="color-scheme"]') {
          return { setAttribute: (k: string, v: string) => void metaColorScheme.set(k, v) };
        }
        return null;
      },
    });

    vi.stubGlobal('window', {
      matchMedia: vi.fn((query: string) => ({
        matches: query.includes('light') ? systemPrefersLight : false,
        addEventListener: (_ev: string, cb: (e: { matches: boolean }) => void) => void listeners.add(cb),
        removeEventListener: (_ev: string, cb: (e: { matches: boolean }) => void) => void listeners.delete(cb),
      })),
    });
  }

  beforeEach(() => {
    systemPrefersLight = false;
    installDomMocks();
    useTheme.setState({ preference: 'system', resolved: 'dark' });
  });

  afterEach(() => {
    cleanup?.();
    cleanup = undefined;
    vi.unstubAllGlobals();
  });

  it('initTheme reads stored preference, applies data-theme and meta tags', () => {
    store.set(THEME_STORAGE_KEY, 'light');
    cleanup = initTheme();

    expect(useTheme.getState().preference).toBe('light');
    expect(useTheme.getState().resolved).toBe('light');
    expect(attrs.get('data-theme')).toBe('light');
    expect(metaThemeColor.get('content')).toBe('#f6f6f8');
    expect(metaColorScheme.get('content')).toBe('light');
  });

  it('falls back to system on invalid stored value', () => {
    store.set(THEME_STORAGE_KEY, 'neon-purple');
    systemPrefersLight = true;
    cleanup = initTheme();

    expect(useTheme.getState().preference).toBe('system');
    expect(useTheme.getState().resolved).toBe('light');
    expect(attrs.get('data-theme')).toBe('light');
  });

  it('setPreference persists to localStorage and updates data-theme & meta tags', () => {
    cleanup = initTheme();
    useTheme.getState().setPreference('dark');

    expect(store.get(THEME_STORAGE_KEY)).toBe('dark');
    expect(useTheme.getState().resolved).toBe('dark');
    expect(attrs.get('data-theme')).toBe('dark');
    expect(metaThemeColor.get('content')).toBe('#16171a');
    expect(metaColorScheme.get('content')).toBe('dark');

    useTheme.getState().setPreference('light');
    expect(store.get(THEME_STORAGE_KEY)).toBe('light');
    expect(attrs.get('data-theme')).toBe('light');
    expect(metaThemeColor.get('content')).toBe('#f6f6f8');
  });

  it('matchMedia change listener live-updates only when preference is system', () => {
    cleanup = initTheme();
    expect(useTheme.getState().resolved).toBe('dark');

    // System switches to light -> updates because preference === 'system'
    for (const cb of listeners) cb({ matches: true });
    expect(useTheme.getState().resolved).toBe('light');
    expect(attrs.get('data-theme')).toBe('light');

    // User explicitly chooses dark -> system change to light is ignored
    useTheme.getState().setPreference('dark');
    for (const cb of listeners) cb({ matches: true });
    expect(useTheme.getState().resolved).toBe('dark');
    expect(attrs.get('data-theme')).toBe('dark');
  });

  it('applyResolvedTheme is safe when document is undefined', () => {
    vi.unstubAllGlobals();
    expect(() => applyResolvedTheme('light')).not.toThrow();
  });
});
