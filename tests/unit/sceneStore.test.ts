import { describe, it, expect, beforeEach } from 'vitest';
import { useScene } from '../../src/store/sceneStore';
import { createDefaultDoc } from '../../src/doc/defaults';
import { characterIn } from '../../src/doc/types';

const st = () => useScene.getState();

describe('sceneStore active object', () => {
  beforeEach(() => st().replaceDoc(createDefaultDoc()));

  it('remembers the figure being worked on after the joint selection is cleared', () => {
    st().select({ objectId: 'char-1', bone: 'head' });
    expect(st().activeObjectId).toBe('char-1');
    st().select(null);
    expect(st().selection).toBeNull();
    // Tapping empty space must not send the panels back to the first figure.
    expect(st().activeObjectId).toBe('char-1');
  });

  it('follows the joint selection', () => {
    st().select({ objectId: 'char-2', bone: 'head' });
    expect(st().activeObjectId).toBe('char-2');
    st().select({ objectId: 'char-1', bone: 'head' });
    expect(st().activeObjectId).toBe('char-1');
  });

  it('clears on a wholesale document replace', () => {
    st().select({ objectId: 'char-1', bone: 'head' });
    st().replaceDoc(createDefaultDoc());
    expect(st().activeObjectId).toBeNull();
    expect(st().selection).toBeNull();
  });

  it('never records the active figure in history', () => {
    st().edit((d) => void (characterIn(d, 'char-1')!.body.weight = 0.7));
    st().setActiveObject('char-1');
    expect(st().canUndo).toBe(true);
    st().undo();
    expect(st().activeObjectId).toBe('char-1');
  });
});

describe('sceneStore canUndo / canRedo', () => {
  beforeEach(() => st().replaceDoc(createDefaultDoc()));

  it('tracks history availability', () => {
    expect([st().canUndo, st().canRedo]).toEqual([false, false]);
    st().edit((d) => void (characterIn(d, 'char-1')!.body.weight = 0.7));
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
    st().edit((d) => void (characterIn(d, 'char-1')!.body.weight = 0.2));
    st().edit((d) => void (characterIn(d, 'char-1')!.body.weight = 0.4));
    expect(st().canUndo).toBe(false);
    st().commitEdit('Body: Weight');
    expect(st().canUndo).toBe(true);
    st().undo();
    expect(characterIn(st().doc, 'char-1')!.body.weight).toBe(0.5);
    expect(st().canUndo).toBe(false);
  });

  it('an empty transaction records nothing', () => {
    st().beginEdit();
    st().commitEdit('noop');
    expect(st().canUndo).toBe(false);
  });
});

describe('poseMode', () => {
  beforeEach(() => {
    st().replaceDoc(createDefaultDoc());
    st().setPoseMode('ik');
  });

  it('defaults to ik and toggles to fk without bumping revision or creating history', () => {
    expect(st().poseMode).toBe('ik');
    const rev0 = st().revision;
    st().setPoseMode('fk');
    expect(st().poseMode).toBe('fk');
    expect(st().revision).toBe(rev0);
    expect(st().canUndo).toBe(false);
    expect(st().canRedo).toBe(false);
    st().setPoseMode('ik');
    expect(st().poseMode).toBe('ik');
    expect(st().revision).toBe(rev0);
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

  it('cancels open transaction and resets editing to false if edit recipe throws', () => {
    st().replaceDoc(createDefaultDoc());
    st().beginEdit();
    st().edit((d) => void (characterIn(d, 'char-1')!.body.weight = 0.6));
    expect(st().editing).toBe(true);
    expect(() =>
      st().edit(() => {
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(st().editing).toBe(false);
    expect(characterIn(st().doc, 'char-1')!.body.weight).toBe(0.5);
    expect(st().canUndo).toBe(false);
  });
});
