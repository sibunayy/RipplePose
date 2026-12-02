import { create } from 'zustand';

export const THEME_STORAGE_KEY = 'ripplepose:theme:v1';

export type ThemePreference = 'system' | 'dark' | 'light';
export type ResolvedTheme = 'dark' | 'light';

const DARK_THEME_COLOR = '#16171a';
const LIGHT_THEME_COLOR = '#f6f6f8';
const LIGHT_MEDIA_QUERY = '(prefers-color-scheme: light)';

function isThemePreference(v: unknown): v is ThemePreference {
  return v === 'system' || v === 'dark' || v === 'light';
}

function readStoredPreference(): ThemePreference {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    return isThemePreference(raw) ? raw : 'system';
  } catch {
    return 'system';
  }
}

function writeStoredPreference(pref: ThemePreference): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, pref);
  } catch {
    // Safari Private Mode or blocked storage: keep preference in memory for this session.
  }
}

function readSystemPrefersLight(): boolean {
  try {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia(LIGHT_MEDIA_QUERY).matches;
  } catch {
    return false;
  }
}

export function resolveTheme(pref: ThemePreference, systemPrefersLight: boolean): ResolvedTheme {
  if (pref === 'dark' || pref === 'light') return pref;
  return systemPrefersLight ? 'light' : 'dark';
}

export function applyResolvedTheme(resolved: ResolvedTheme): void {
  if (typeof document === 'undefined') return;
  document.documentElement?.setAttribute('data-theme', resolved);
  const themeColorMeta = document.querySelector?.('meta[name="theme-color"]');
  if (themeColorMeta) {
    themeColorMeta.setAttribute('content', resolved === 'light' ? LIGHT_THEME_COLOR : DARK_THEME_COLOR);
  }
  const colorSchemeMeta = document.querySelector?.('meta[name="color-scheme"]');
  if (colorSchemeMeta) {
    colorSchemeMeta.setAttribute('content', resolved);
  }
}

interface ThemeState {
  preference: ThemePreference;
  resolved: ResolvedTheme;
  init: () => void;
  setPreference: (pref: ThemePreference) => void;
}

export const useTheme = create<ThemeState>((set) => ({
  preference: 'system',
  resolved: 'dark',
  init: () => {
    const preference = readStoredPreference();
    const resolved = resolveTheme(preference, readSystemPrefersLight());
    set({ preference, resolved });
    applyResolvedTheme(resolved);
  },
  setPreference: (preference) => {
    writeStoredPreference(preference);
    const resolved = resolveTheme(preference, readSystemPrefersLight());
    set({ preference, resolved });
    applyResolvedTheme(resolved);
  },
}));

let activeCleanup: (() => void) | null = null;

export function initTheme(): () => void {
  useTheme.getState().init();

  if (activeCleanup) {
    return activeCleanup;
  }

  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    const noop = () => {};
    activeCleanup = noop;
    return noop;
  }

  const mql = window.matchMedia(LIGHT_MEDIA_QUERY);
  const onChange = (e?: MediaQueryListEvent) => {
    const { preference } = useTheme.getState();
    if (preference !== 'system') return;
    const prefersLight = e ? e.matches : mql.matches;
    const resolved = resolveTheme('system', prefersLight);
    useTheme.setState({ resolved });
    applyResolvedTheme(resolved);
  };

  if (typeof mql.addEventListener === 'function') {
    mql.addEventListener('change', onChange);
  } else if (typeof mql.addListener === 'function') {
    mql.addListener(onChange);
  }

  const cleanup = () => {
    if (typeof mql.removeEventListener === 'function') {
      mql.removeEventListener('change', onChange);
    } else if (typeof mql.removeListener === 'function') {
      mql.removeListener(onChange);
    }
    if (activeCleanup === cleanup) {
      activeCleanup = null;
    }
  };

  activeCleanup = cleanup;
  return cleanup;
}
