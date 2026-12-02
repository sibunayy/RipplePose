import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const idb = vi.hoisted(() => ({
  set: vi.fn<(k: unknown, v: unknown) => Promise<void>>(),
  get: vi.fn<(k: unknown) => Promise<unknown>>(),
}));
vi.mock('idb-keyval', () => idb);

const flushSpy = vi.hoisted(() => vi.fn());
vi.mock('../../src/persist/autosave', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/persist/autosave')>()),
  flushAutosaveNow: flushSpy,
}));

import { createDefaultDoc } from '../../src/doc/defaults';
import { addCharacter, addProp } from '../../src/doc/objectOps';
import { isProp } from '../../src/doc/types';
import { AUTOSAVE_KEY } from '../../src/persist/autosave';
import { useScene } from '../../src/store/sceneStore';
import {
  attachPropAction,
  beginAttachProp,
  detachPropAction,
  jointLabel,
} from '../../src/ui/actions';
import { useUi } from '../../src/ui/uiStore';

function setup() {
  const d = createDefaultDoc();
  const char1 = d.order.find((id) => d.objects[id]?.kind === 'character')!;
  const char2 = addCharacter(d, [2, 0, 0]);
  const sword = addProp(d, 'sword', [0.5, 0, 0]);
  useScene.getState().replaceDoc(d);
  return { char1, char2, propId: sword.id };
}

beforeEach(() => {
  flushSpy.mockClear();
  useUi.getState().setAttachingPropId(null);
});
afterEach(() => {
  useScene.getState().replaceDoc(createDefaultDoc());
});

describe('attachPropAction / detachPropAction', () => {
  it('snaps to ANY character\'s hand, even when another figure was selected, and saves immediately', () => {
    const { char1, char2, propId } = setup();
    useScene.getState().setActiveObject(char1);
    beginAttachProp(propId);
    expect(useUi.getState().attachingPropId).toBe(propId);

    expect(attachPropAction(propId, char2, 'leftHand', { snapToGrip: true })).toBe(true);

    const prop = useScene.getState().doc.objects[propId];
    expect(isProp(prop)).toBe(true);
    if (!isProp(prop)) return;
    expect(prop.attachment?.objectId).toBe(char2);
    expect(prop.attachment?.bone).toBe('leftHand');
    expect(prop.attachment?.localPosition).toHaveLength(3);
    expect(prop.attachment?.localQuat).toHaveLength(4);
    expect(useUi.getState().attachingPropId).toBeNull();
    expect(useScene.getState().activeObjectId).toBe(propId);
    expect(flushSpy).toHaveBeenCalledTimes(1);
  });

  it('refuses a non-character target and does not flush', () => {
    const { propId } = setup();
    expect(attachPropAction(propId, propId, 'leftHand')).toBe(false);
    expect(flushSpy).not.toHaveBeenCalled();
  });

  it('merely selecting or moving-by-id never clears an attachment', () => {
    const { char2, propId } = setup();
    attachPropAction(propId, char2, 'rightHand', { snapToGrip: true });
    useScene.getState().select(null);
    useScene.getState().setActiveObject(propId);
    const prop = useScene.getState().doc.objects[propId];
    expect(isProp(prop) && prop.attachment?.objectId).toBe(char2);
  });

  it('detach clears the attachment, keeps a finite world position and saves immediately', () => {
    const { char2, propId } = setup();
    attachPropAction(propId, char2, 'rightHand', { snapToGrip: true });
    flushSpy.mockClear();

    expect(detachPropAction(propId)).toBe(true);

    const prop = useScene.getState().doc.objects[propId];
    expect(isProp(prop)).toBe(true);
    if (!isProp(prop)) return;
    expect(prop.attachment).toBeUndefined();
    expect(prop.position.every(Number.isFinite)).toBe(true);
    expect(flushSpy).toHaveBeenCalledTimes(1);
  });

  it('detach on a free prop is a no-op', () => {
    const { propId } = setup();
    expect(detachPropAction(propId)).toBe(false);
    expect(flushSpy).not.toHaveBeenCalled();
  });

  it('formats joint names for toasts', () => {
    expect(jointLabel('leftHand')).toBe('Left Hand');
    expect(jointLabel('head')).toBe('Head');
  });
});

describe('flushAutosaveNow (real implementation)', () => {
  it('skips the debounce and writes the autosave slot and the onSaved copy straight away', async () => {
    const actual = await vi.importActual<typeof import('../../src/persist/autosave')>(
      '../../src/persist/autosave',
    );
    idb.set.mockReset();
    idb.set.mockResolvedValue(undefined);

    let state = { doc: createDefaultDoc(), revision: 0, editing: false };
    const subs = new Set<(s: typeof state) => void>();
    const store = {
      getState: () => state,
      subscribe: (f: (s: typeof state) => void) => {
        subs.add(f);
        return () => subs.delete(f);
      },
    };
    const onSaved = vi.fn();
    const handle = actual.startAutosave(store, { onSaved });
    try {
      state = { ...state, revision: 1 };
      subs.forEach((f) => f(state)); // debounce timer armed, nothing written yet
      expect(idb.set).not.toHaveBeenCalled();

      actual.flushAutosaveNow();
      await handle.flush(); // waits for the chained write already in flight

      expect(idb.set).toHaveBeenCalledTimes(1);
      expect(idb.set.mock.calls[0]![0]).toBe(AUTOSAVE_KEY);
      expect(onSaved).toHaveBeenCalledTimes(1);
    } finally {
      handle.stop();
    }
    // With no autosave running it is a harmless no-op.
    expect(() => actual.flushAutosaveNow()).not.toThrow();
  });
});
