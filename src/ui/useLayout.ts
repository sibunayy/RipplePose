import { useSyncExternalStore } from 'react';

/** Landscape with room for a rail and a 320px panel beside a usable canvas. */
export const WIDE_QUERY = '(orientation: landscape) and (min-width: 900px)';

export type Layout = 'wide' | 'compact';

function subscribe(cb: () => void) {
  const mq = window.matchMedia(WIDE_QUERY);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
}

const snapshot = (): Layout => (window.matchMedia(WIDE_QUERY).matches ? 'wide' : 'compact');

/** 'wide': tool rail + right panel. 'compact': full-screen canvas, bottom toolbar and sheet. */
export function useLayout(): Layout {
  return useSyncExternalStore(subscribe, snapshot, () => 'wide');
}
