import { enablePatches, produceWithPatches, applyPatches, type Patch } from 'immer';
import type { SceneDoc } from '../doc/types';

enablePatches();

interface Entry {
  label: string;
  patches: Patch[];
  inverse: Patch[];
}

export function createHistory(limit = 500) {
  let undoStack: Entry[] = [];
  let redoStack: Entry[] = [];
  let tx: { start: SceneDoc; patches: Patch[]; inverse: Patch[] } | null = null;

  function push(entry: Entry) {
    undoStack.push(entry);
    if (undoStack.length > limit) undoStack.splice(0, undoStack.length - limit);
    redoStack = [];
  }

  return {
    apply(doc: SceneDoc, recipe: (draft: SceneDoc) => void): SceneDoc {
      const [next, patches, inverse] = produceWithPatches(doc, recipe);
      if (patches.length === 0) return doc;
      if (tx) {
        tx.patches.push(...patches);
        // inverse patches must be replayed in reverse order of application
        tx.inverse.unshift(...inverse);
      } else {
        push({ label: 'edit', patches, inverse });
      }
      return next;
    },
    begin(doc: SceneDoc): void {
      if (tx) return; // nested begin keeps the outer transaction
      tx = { start: doc, patches: [], inverse: [] };
    },
    commit(label: string): void {
      const t = tx;
      tx = null;
      if (t && t.patches.length > 0) push({ label, patches: t.patches, inverse: t.inverse });
    },
    cancel(): SceneDoc | null {
      const t = tx;
      tx = null;
      return t ? t.start : null;
    },
    undo(doc: SceneDoc): SceneDoc | null {
      if (tx) return null; // undo/redo are no-ops while a transaction is open
      const e = undoStack.pop();
      if (!e) return null;
      redoStack.push(e);
      return applyPatches(doc, e.inverse);
    },
    redo(doc: SceneDoc): SceneDoc | null {
      if (tx) return null;
      const e = redoStack.pop();
      if (!e) return null;
      undoStack.push(e);
      return applyPatches(doc, e.patches);
    },
    /** Drop all entries (used when the document is replaced wholesale). */
    clear(): void {
      undoStack = [];
      redoStack = [];
      tx = null;
    },
    /** True between begin and commit/cancel. */
    isOpen: () => tx !== null,
    canUndo: () => undoStack.length > 0,
    canRedo: () => redoStack.length > 0,
  };
}
