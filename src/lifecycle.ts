/**
 * Page lifecycle: whether the page has started to go away (reload, navigation, close).
 * Fetches the browser aborts while unloading reject (WebKit: TypeError "Load failed"); those are
 * not failures worth reporting.
 */
let unloading = false;

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => (unloading = true));
  window.addEventListener('pagehide', () => (unloading = true));
  // Back from the back/forward cache: the page lives on.
  window.addEventListener('pageshow', () => (unloading = false));
}

export const isPageUnloading = (): boolean => unloading;

/** For tests. */
export function setPageUnloading(v: boolean): void {
  unloading = v;
}

/** A fetch abort, as each engine words it. */
export function isAbortLike(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === 'AbortError') return true;
  return err instanceof TypeError && /load failed|failed to fetch|networkerror|cancelled/i.test(err.message);
}

/** How long a failed load waits for the unload events that may explain it (the abort can come first). */
export const UNLOAD_GRACE_MS = 250;

/**
 * Passes `p` through. If it rejects because the page is unloading, the result never settles, so
 * nothing downstream (React, error boundaries, consoles) reports a failure for a page that is
 * going away. Any other rejection goes to `onFailure` and is rethrown.
 */
export async function quietOnUnload<T>(p: Promise<T>, onFailure: (err: unknown) => void): Promise<T> {
  try {
    return await p;
  } catch (err) {
    if (!unloading && isAbortLike(err)) await new Promise((r) => setTimeout(r, UNLOAD_GRACE_MS));
    if (unloading) return new Promise<T>(() => {});
    onFailure(err);
    throw err;
  }
}
