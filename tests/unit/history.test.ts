import { describe, it, expect, beforeEach } from 'vitest';
import { createHistory } from '../../src/store/history';
import { createDefaultDoc } from '../../src/doc/defaults';
import { useScene } from '../../src/store/sceneStore';
import type { SceneDoc } from '../../src/doc/types';

const move = (x: number) => (d: SceneDoc) => {
  d.objects['char-1'].position[0] = x;
};

describe('history', () => {
  it('apply outside transaction records one undo step', () => {
    const h = createHistory();
    const d0 = createDefaultDoc();
    const d1 = h.apply(d0, move(1));
    expect(d1.objects['char-1'].position[0]).toBe(1);
    expect(h.canUndo()).toBe(true);
    const u = h.undo(d1)!;
    expect(u.objects['char-1'].position[0]).toBe(0);
    expect(h.canUndo()).toBe(false);
    expect(h.canRedo()).toBe(true);
    expect(h.redo(u)!.objects['char-1'].position[0]).toBe(1);
  });

  it('begin + 30 applies + commit = one undo step', () => {
    const h = createHistory();
    let d = createDefaultDoc();
    h.begin(d);
    for (let i = 1; i <= 30; i++) d = h.apply(d, move(i));
    h.commit('drag');
    expect(d.objects['char-1'].position[0]).toBe(30);
    d = h.undo(d)!;
    expect(d.objects['char-1'].position[0]).toBe(0);
    expect(h.canUndo()).toBe(false);
    d = h.redo(d)!;
    expect(d.objects['char-1'].position[0]).toBe(30);
  });

  it('empty transaction records nothing', () => {
    const h = createHistory();
    const d = createDefaultDoc();
    h.begin(d);
    h.commit('noop');
    expect(h.canUndo()).toBe(false);
  });

  it('cancel restores doc at begin', () => {
    const h = createHistory();
    let d = createDefaultDoc();
    h.begin(d);
    d = h.apply(d, move(5));
    d = h.apply(d, move(6));
    const back = h.cancel()!;
    expect(back.objects['char-1'].position[0]).toBe(0);
    expect(h.canUndo()).toBe(false);
  });

  it('history drops oldest beyond 500', () => {
    const h = createHistory();
    let d = createDefaultDoc();
    for (let i = 1; i <= 510; i++) d = h.apply(d, move(i));
    let n = 0;
    while (h.canUndo()) {
      d = h.undo(d)!;
      n++;
    }
    expect(n).toBe(500);
    expect(d.objects['char-1'].position[0]).toBe(10);
  });

  it('new edit after undo clears redo', () => {
    const h = createHistory();
    let d = createDefaultDoc();
    d = h.apply(d, move(1));
    d = h.undo(d)!;
    expect(h.canRedo()).toBe(true);
    d = h.apply(d, move(2));
    expect(h.canRedo()).toBe(false);
  });
});

describe('history transaction guards', () => {
  it('undo/redo are no-ops while a transaction is open', () => {
    const h = createHistory();
    let d = createDefaultDoc();
    d = h.apply(d, move(1));
    h.begin(d);
    d = h.apply(d, move(2));
    expect(h.undo(d)).toBeNull();
    expect(h.redo(d)).toBeNull();
    h.commit('drag');
    d = h.undo(d)!;
    expect(d.objects['char-1'].position[0]).toBe(1);
    d = h.undo(d)!;
    expect(d.objects['char-1'].position[0]).toBe(0);
  });

  it('nested begin keeps the outer transaction', () => {
    const h = createHistory();
    let d = createDefaultDoc();
    h.begin(d);
    d = h.apply(d, move(1));
    h.begin(d);
    d = h.apply(d, move(2));
    const back = h.cancel()!;
    expect(back.objects['char-1'].position[0]).toBe(0);
    h.begin(d);
    h.apply(d, move(9));
    h.begin(d);
    h.commit('x');
    expect(h.canUndo()).toBe(true);
  });
});

describe('sceneStore', () => {
  beforeEach(() => {
    useScene.getState().cancelEdit();
    useScene.getState().replaceDoc(createDefaultDoc());
  });

  it('edit is one undo step, bumps revision on edit/undo/redo', () => {
    const s = useScene.getState();
    const r0 = s.revision;
    s.edit(move(3));
    expect(useScene.getState().revision).toBe(r0 + 1);
    useScene.getState().undo();
    expect(useScene.getState().doc.objects['char-1'].position[0]).toBe(0);
    expect(useScene.getState().revision).toBe(r0 + 2);
    useScene.getState().redo();
    expect(useScene.getState().doc.objects['char-1'].position[0]).toBe(3);
    expect(useScene.getState().revision).toBe(r0 + 3);
  });

  it('undo mid-transaction does not change doc or revision', () => {
    useScene.getState().edit(move(1));
    useScene.getState().beginEdit();
    useScene.getState().edit(move(2));
    const r = useScene.getState().revision;
    useScene.getState().undo();
    useScene.getState().redo();
    expect(useScene.getState().revision).toBe(r);
    expect(useScene.getState().doc.objects['char-1'].position[0]).toBe(2);
    useScene.getState().commitEdit('drag');
  });

  it('transaction accumulates into one step', () => {
    useScene.getState().edit(move(3));
    const s = useScene.getState();
    s.beginEdit();
    s.edit(move(7));
    useScene.getState().edit(move(8));
    useScene.getState().commitEdit('drag');
    useScene.getState().undo();
    expect(useScene.getState().doc.objects['char-1'].position[0]).toBe(3);
  });

  it('setCamera saves the view without a history entry', () => {
    useScene.getState().edit(move(4));
    const r = useScene.getState().revision;
    const cam = {
      position: [1, 2, 3] as [number, number, number],
      target: [0, 1, 0] as [number, number, number],
      focalLengthMm: 50,
    };
    useScene.getState().setCamera(cam);
    expect(useScene.getState().revision).toBe(r + 1);
    expect(useScene.getState().doc.camera).toMatchObject(cam);
    // Undo reverts the pose edit only; the camera stays where it was put.
    useScene.getState().undo();
    expect(useScene.getState().doc.objects['char-1'].position[0]).toBe(0);
    expect(useScene.getState().doc.camera).toMatchObject(cam);
    useScene.getState().redo();
    expect(useScene.getState().doc.objects['char-1'].position[0]).toBe(4);
    expect(useScene.getState().doc.camera).toMatchObject(cam);
  });
});
