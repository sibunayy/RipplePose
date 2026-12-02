import { useSyncExternalStore } from 'react';

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

export function prefersReducedMotion(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    return window.matchMedia?.(REDUCED_MOTION_QUERY).matches ?? false;
  } catch {
    return false;
  }
}

export function subscribeReducedMotion(cb: () => void): () => void {
  try {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return () => {};
    }
    const mql = window.matchMedia(REDUCED_MOTION_QUERY);
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', cb);
      return () => mql.removeEventListener('change', cb);
    }
    if (typeof mql.addListener === 'function') {
      mql.addListener(cb);
      return () => mql.removeListener(cb);
    }
    return () => {};
  } catch {
    return () => {};
  }
}

export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, prefersReducedMotion, () => false);
}
