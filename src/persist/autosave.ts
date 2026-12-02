import { get, set } from 'idb-keyval';
import { createDefaultDoc } from '../doc/defaults';
import { parseSceneDoc } from '../doc/schema';
import type { SceneDoc } from '../doc/types';
import { notify, useNotice } from '../ui/notify';

export const AUTOSAVE_KEY = 'ripplepose:autosave:v1';
export const CORRUPT_PREFIX = 'ripplepose:autosave:corrupt:';
export const DEBOUNCE_MS = 800;
export const CORRUPT_NOTICE = "Couldn't open your last session — a backup was kept.";

export const SAVE_FAILED_NOTICE = "Couldn't save your latest changes. Keep this tab open and try again in a moment.";
export const WRITE_TIMEOUT_MS = 5000;
export const LOAD_TIMEOUT_MS = 3000;

interface AutosaveState {
  doc: SceneDoc;
  revision: number;
  /** True while a drag transaction is open: debounced saves wait for it to end. */
  editing?: boolean;
}

interface AutosaveStore {
  getState(): AutosaveState;
  subscribe(listener: (state: AutosaveState) => void): () => void;
}

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${what} timed out`)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

/** loadAutosave, but gives up when storage never answers (a hung IndexedDB). */
export function loadAutosaveWithTimeout(ms = LOAD_TIMEOUT_MS) {
  return withTimeout(loadAutosave(), ms, 'Loading your saved work');
}

export async function loadAutosave(): Promise<{ doc: SceneDoc; notice?: string; fromAutosave?: boolean }> {
  const raw = await get(AUTOSAVE_KEY);
  if (raw === undefined) return { doc: createDefaultDoc() };
  const parsed = parseSceneDoc(raw);
  if (parsed.ok) return { doc: parsed.doc, fromAutosave: true };
  try {
    await set(`${CORRUPT_PREFIX}${Date.now()}`, raw);
  } catch {
    // Backup is best-effort; still start fresh.
  }
  return { doc: createDefaultDoc(), notice: CORRUPT_NOTICE };
}

export async function saveAutosave(doc: SceneDoc): Promise<void> {
  await withTimeout(set(AUTOSAVE_KEY, doc), WRITE_TIMEOUT_MS, 'Saving');
  requestPersistOnce();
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

export interface StartAutosaveOptions {
  onSaved?: (doc: SceneDoc) => void | Promise<void>;
}

/** The running autosave's flush, so edits that must never be lost can skip the debounce. */
let activeFlush: (() => Promise<void>) | null = null;

/**
 * Cancels any pending debounce and writes the current scene straight away (autosave slot and the
 * `onSaved` project copy). Used right after an attach/detach so a Safari/PWA suspension can't lose it.
 * Safe to call with no autosave running (tests, early boot): it resolves immediately.
 */
export function flushAutosaveNow(): Promise<void> {
  return activeFlush ? activeFlush() : Promise.resolve();
}

export function startAutosave(store: AutosaveStore, opts?: StartAutosaveOptions): { flush(): Promise<void>; stop(): void } {
  let savedRevision = store.getState().revision;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let chain: Promise<void> = Promise.resolve();

  let failed = false;

  const write = (): Promise<void> => {
    const { doc, revision } = store.getState();
    if (revision === savedRevision) return chain;
    savedRevision = revision;
    chain = chain
      .then(() => saveAutosave(doc))
      .then(async () => {
        if (failed) {
          failed = false;
          if (useNotice.getState().message === SAVE_FAILED_NOTICE) useNotice.getState().dismiss();
        }
        if (opts?.onSaved) {
          try {
            await opts.onSaved(doc);
          } catch (err) {
            console.warn('Autosave onSaved callback failed', err);
          }
        }
      })
      .catch((e) => {
        savedRevision = -1; // retry on next edit / flush
        console.warn('Autosave failed', e);
        if (!failed) {
          failed = true;
          notify(SAVE_FAILED_NOTICE, { sticky: true });
        }
      });
    return chain;
  };

  const flush = (): Promise<void> => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    return write();
  };

  let wasEditing = !!store.getState().editing;
  const unsub = store.subscribe((s) => {
    const editing = !!s.editing;
    const justEnded = wasEditing && !editing;
    wasEditing = editing;
    if (editing) {
      // Mid-gesture: hold the debounced write; the end of the transaction triggers it.
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      return;
    }
    if (justEnded) {
      void flush();
      return;
    }
    if (s.revision === savedRevision) return;
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      if (store.getState().editing) return;
      void flush();
    }, DEBOUNCE_MS);
  });

  const onVisibility = () => {
    if (document.visibilityState === 'hidden') void flush();
  };
  const onPageHide = () => void flush();
  globalThis.addEventListener?.('pagehide', onPageHide);
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);

  activeFlush = flush;

  return {
    flush,
    stop() {
      if (activeFlush === flush) activeFlush = null;
      unsub();
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      globalThis.removeEventListener?.('pagehide', onPageHide);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
