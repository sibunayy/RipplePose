import { describe, it, expect, beforeEach } from 'vitest';
import { useScene } from '../../src/store/sceneStore';
import { createDefaultDoc } from '../../src/doc/defaults';

const st = () => useScene.getState();

describe('sceneStore canUndo / canRedo', () => {
  beforeEach(() => st().replaceDoc(createDefaultDoc()));

  it('tracks history availability', () => {
    expect([st().canUndo, st().canRedo]).toEqual([false, false]);
    st().edit((d) => void (d.objects['char-1']!.body.weight = 0.5));
    expect([st().canUndo, st().canRedo]).toEqual([true, false]);
    st().undo();
    expect([st().canUndo, st().canRedo]).toEqual([false, true]);
    st().redo();
    expect([st().canUndo, st().canRedo]).toEqual([true, false]);
    st().replaceDoc(createDefaultDoc());
    expect([st().canUndo, st().canRedo]).toEqual([false, false]);
  });

  it('is unavailable while a transaction is open and updates on commit', () => {
    st().beginEdit();
    st().edit((d) => void (d.objects['char-1']!.body.weight = 0.2));
    st().edit((d) => void (d.objects['char-1']!.body.weight = 0.4));
    expect(st().canUndo).toBe(false);
    st().commitEdit('Body: Weight');
    expect(st().canUndo).toBe(true);
    st().undo();
    expect(st().doc.objects['char-1']!.body.weight).toBe(0);
    expect(st().canUndo).toBe(false);
  });

  it('an empty transaction records nothing', () => {
    st().beginEdit();
    st().commitEdit('noop');
    expect(st().canUndo).toBe(false);
  });
});

describe('editing flag', () => {
  it('is true between beginEdit and commitEdit / cancelEdit', () => {
    const s = useScene.getState();
    expect(useScene.getState().editing).toBe(false);
    s.beginEdit();
    expect(useScene.getState().editing).toBe(true);
    s.commitEdit('x');
    expect(useScene.getState().editing).toBe(false);
    s.beginEdit();
    s.cancelEdit();
    expect(useScene.getState().editing).toBe(false);
  });
});
