import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { get, keys, set, clear } from 'idb-keyval';
import { createDefaultDoc } from '../../src/doc/defaults';
import { characterIn } from '../../src/doc/types';
import { loadAutosave, startAutosave, AUTOSAVE_KEY } from '../../src/persist/autosave';
import { useScene } from '../../src/store/sceneStore';

// Node has no window; give autosave a minimal event target for pagehide.
const bus = new EventTarget();
Object.assign(globalThis, {
  addEventListener: bus.addEventListener.bind(bus),
  removeEventListener: bus.removeEventListener.bind(bus),
  dispatchEvent: bus.dispatchEvent.bind(bus),
});

let handle: { flush(): Promise<void>; stop(): void } | undefined;
beforeEach(async () => {
  await clear();
  useScene.getState().replaceDoc(createDefaultDoc());
});
afterEach(() => handle?.stop());

describe('autosave', () => {
  it('loads default doc when nothing saved', async () => {
    const r = await loadAutosave();
    expect(r.doc).toEqual(createDefaultDoc());
    expect(r.notice).toBeUndefined();
  });

  it('corrupt autosave is backed up and app starts fresh', async () => {
    await set(AUTOSAVE_KEY, { schemaVersion: 99, junk: true });
    const r = await loadAutosave();
    expect(r.doc).toEqual(createDefaultDoc());
    expect(r.notice).toBe("Couldn't open your last session — a backup was kept.");
    const ks = (await keys()).map(String);
    const backup = ks.find((k) => k.startsWith('ripplepose:autosave:corrupt:'));
    expect(backup).toBeDefined();
    expect(await get(backup!)).toEqual({ schemaVersion: 99, junk: true });
  });

  it('pagehide flushes pending save', async () => {
    handle = startAutosave(useScene);
    useScene.getState().edit((d) => {
      characterIn(d, 'char-1')!.pose.head = [0, 0.5, 0, 0.5];
    });
    globalThis.dispatchEvent(new Event('pagehide'));
    await new Promise((r) => setTimeout(r, 50));
    expect(await get(AUTOSAVE_KEY)).toEqual(useScene.getState().doc);
  });

  it('debounces and saves, and saved doc loads back', async () => {
    handle = startAutosave(useScene);
    useScene.getState().edit((d) => {
      characterIn(d, 'char-1')!.rotation = [0, 1, 0];
    });
    await handle!.flush();
    const r = await loadAutosave();
    expect(characterIn(r.doc, 'char-1')!.rotation[1]).toBe(1);
  });
});
