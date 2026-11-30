import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const idb = vi.hoisted(() => ({
  set: vi.fn<(k: unknown, v: unknown) => Promise<void>>(),
  get: vi.fn<(k: unknown) => Promise<unknown>>(),
}));
vi.mock('idb-keyval', () => idb);

import { createDefaultDoc } from '../../src/doc/defaults';
import {
  DEBOUNCE_MS,
  SAVE_FAILED_NOTICE,
  WRITE_TIMEOUT_MS,
  loadAutosaveWithTimeout,
  startAutosave,
} from '../../src/persist/autosave';
import { useNotice } from '../../src/ui/notify';

const bus = new EventTarget();
Object.assign(globalThis, {
  addEventListener: bus.addEventListener.bind(bus),
  removeEventListener: bus.removeEventListener.bind(bus),
  dispatchEvent: bus.dispatchEvent.bind(bus),
});

/** A tiny controllable store: revision bumps on edit, `editing` mirrors an open transaction. */
function fakeStore() {
  let state = { doc: createDefaultDoc(), revision: 0, editing: false };
  const subs = new Set<(s: typeof state) => void>();
  const emit = () => subs.forEach((f) => f(state));
  return {
    getState: () => state,
    subscribe: (f: (s: typeof state) => void) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    edit() {
      state = { ...state, revision: state.revision + 1 };
      emit();
    },
    setEditing(editing: boolean, bump = false) {
      state = { ...state, editing, revision: state.revision + (bump ? 1 : 0) };
      emit();
    },
  };
}

let handle: { flush(): Promise<void>; stop(): void } | undefined;
beforeEach(() => {
  vi.useFakeTimers();
  idb.set.mockReset();
  idb.get.mockReset();
  useNotice.getState().dismiss();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  handle?.stop();
  handle = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('autosave failures', () => {
  it('a failing write shows a sticky notice; the next success dismisses it', async () => {
    const store = fakeStore();
    handle = startAutosave(store);
    idb.set.mockRejectedValueOnce(new Error('quota'));
    store.edit();
    await handle.flush();
    const n = useNotice.getState();
    expect(n.message).toBe(SAVE_FAILED_NOTICE);
    expect(n.sticky).toBe(true);

    idb.set.mockResolvedValueOnce(undefined);
    store.edit();
    await handle.flush();
    expect(useNotice.getState().message).toBeUndefined();
  });

  it('success does not dismiss an unrelated notice', async () => {
    const store = fakeStore();
    handle = startAutosave(store);
    useNotice.getState().show('Something else');
    idb.set.mockResolvedValue(undefined);
    store.edit();
    await handle.flush();
    expect(useNotice.getState().message).toBe('Something else');
  });

  it('a hung write times out, counts as a failure, and the chain recovers', async () => {
    const store = fakeStore();
    handle = startAutosave(store);
    idb.set.mockImplementationOnce(() => new Promise(() => undefined));
    store.edit();
    const first = handle.flush();
    await vi.advanceTimersByTimeAsync(WRITE_TIMEOUT_MS + 10);
    await first;
    expect(useNotice.getState().message).toBe(SAVE_FAILED_NOTICE);

    idb.set.mockResolvedValueOnce(undefined);
    store.edit();
    await handle.flush();
    expect(idb.set).toHaveBeenCalledTimes(2);
    expect(useNotice.getState().message).toBeUndefined();
  });
});

describe('autosave and open transactions', () => {
  it('skips the debounced write while a transaction is open, then writes right after commit', async () => {
    const store = fakeStore();
    idb.set.mockResolvedValue(undefined);
    handle = startAutosave(store);
    store.setEditing(true);
    store.edit();
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS * 3);
    expect(idb.set).not.toHaveBeenCalled();
    store.edit();
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS * 3);
    expect(idb.set).not.toHaveBeenCalled();

    store.setEditing(false); // commit
    await vi.advanceTimersByTimeAsync(0);
    expect(idb.set).toHaveBeenCalledTimes(1);
  });

  it('writes right after a cancel (which rolls the doc back)', async () => {
    const store = fakeStore();
    idb.set.mockResolvedValue(undefined);
    handle = startAutosave(store);
    store.setEditing(true);
    store.edit();
    store.setEditing(false, true); // cancel: doc restored, revision bumped
    await vi.advanceTimersByTimeAsync(0);
    expect(idb.set).toHaveBeenCalledTimes(1);
  });

  it('pagehide and visibilitychange still save mid-gesture', async () => {
    const store = fakeStore();
    idb.set.mockResolvedValue(undefined);
    const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    vi.stubGlobal('document', doc);
    handle = startAutosave(store);
    store.setEditing(true);
    store.edit();
    globalThis.dispatchEvent(new Event('pagehide'));
    await vi.advanceTimersByTimeAsync(0);
    expect(idb.set).toHaveBeenCalledTimes(1);

    store.edit();
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(idb.set).toHaveBeenCalledTimes(2);
  });

  it('explicit flush() mid-gesture also writes', async () => {
    const store = fakeStore();
    idb.set.mockResolvedValue(undefined);
    handle = startAutosave(store);
    store.setEditing(true);
    store.edit();
    await handle.flush();
    expect(idb.set).toHaveBeenCalledTimes(1);
  });
});

describe('loadAutosaveWithTimeout', () => {
  it('rejects when storage never answers', async () => {
    idb.get.mockImplementation(() => new Promise(() => undefined));
    const p = loadAutosaveWithTimeout(3000);
    const assertion = expect(p).rejects.toThrow(/timed out/i);
    await vi.advanceTimersByTimeAsync(3001);
    await assertion;
  });

  it('resolves normally when storage answers', async () => {
    idb.get.mockResolvedValue(undefined);
    const r = await loadAutosaveWithTimeout(3000);
    expect(r.doc).toEqual(createDefaultDoc());
  });
});
