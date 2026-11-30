import { get, set } from 'idb-keyval';
import { createDefaultDoc } from '../doc/defaults';
import { parseSceneDoc } from '../doc/schema';
import type { SceneDoc } from '../doc/types';

export const AUTOSAVE_KEY = 'ripplepose:autosave:v1';
export const CORRUPT_PREFIX = 'ripplepose:autosave:corrupt:';
export const DEBOUNCE_MS = 800;
export const CORRUPT_NOTICE = "Couldn't open your last session — a backup was kept.";

interface AutosaveStore {
  getState(): { doc: SceneDoc; revision: number };
  subscribe(listener: (state: { revision: number }) => void): () => void;
}

export async function loadAutosave(): Promise<{ doc: SceneDoc; notice?: string }> {
  const raw = await get(AUTOSAVE_KEY);
  if (raw === undefined) return { doc: createDefaultDoc() };
  const parsed = parseSceneDoc(raw);
  if (parsed.ok) return { doc: parsed.doc };
  try {
    await set(`${CORRUPT_PREFIX}${Date.now()}`, raw);
  } catch {
    // Backup is best-effort; still start fresh.
  }
  return { doc: createDefaultDoc(), notice: CORRUPT_NOTICE };
}

let persistRequested = false;
function requestPersistOnce(): void {
  if (persistRequested) return;
  persistRequested = true;
  try {
    const s = typeof navigator !== 'undefined' ? navigator.storage : undefined;
    if (!s?.persist || !s.persisted) return;
    void s
      .persisted()
      .then((p) => (p ? undefined : s.persist()))
      .catch(() => undefined);
  } catch {
    // Never let persistence requests break saving.
  }
}

export function startAutosave(store: AutosaveStore): { flush(): Promise<void>; stop(): void } {
  let savedRevision = store.getState().revision;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let chain: Promise<void> = Promise.resolve();

  const write = (): Promise<void> => {
    const { doc, revision } = store.getState();
    if (revision === savedRevision) return chain;
    savedRevision = revision;
    chain = chain
      .then(() => set(AUTOSAVE_KEY, doc))
      .then(requestPersistOnce)
      .catch((e) => {
        savedRevision = -1; // retry on next flush
        console.warn('Autosave failed', e);
      });
    return chain;
  };

  const flush = (): Promise<void> => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    return write();
  };

  const unsub = store.subscribe((s) => {
    if (s.revision === savedRevision) return;
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => void flush(), DEBOUNCE_MS);
  });

  const onVisibility = () => {
    if (document.visibilityState === 'hidden') void flush();
  };
  const onPageHide = () => void flush();
  globalThis.addEventListener?.('pagehide', onPageHide);
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);

  return {
    flush,
    stop() {
      unsub();
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      globalThis.removeEventListener?.('pagehide', onPageHide);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
