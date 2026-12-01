import { create } from 'zustand';
import { createDefaultDoc } from '../doc/defaults';
import type { CameraState, SceneDoc } from '../doc/types';
import { createHistory } from './history';

export type Selection = { objectId: string; bone: string } | null;
export type Tool = 'select' | 'rotate';
export type PoseMode = 'ik' | 'fk';

interface SceneState {
  doc: SceneDoc;
  selection: Selection;
  /** The figure the panels act on, even after the joint selection is cleared. Never in the doc. */
  activeObjectId: string | null;
  tool: Tool;
  poseMode: PoseMode;
  /** Increments on every doc change; autosave watches it. */
  revision: number;
  /** Whether undo / redo would do anything right now (false while a transaction is open). */
  canUndo: boolean;
  canRedo: boolean;
  /** True while a history transaction (a drag) is open. */
  editing: boolean;
  edit: (recipe: (draft: SceneDoc) => void) => void;
  beginEdit: () => void;
  commitEdit: (label: string) => void;
  cancelEdit: () => void;
  undo: () => void;
  redo: () => void;
  select: (sel: Selection) => void;
  setActiveObject: (id: string | null) => void;
  setTool: (t: Tool) => void;
  setPoseMode: (mode: PoseMode) => void;
  replaceDoc: (doc: SceneDoc) => void;
  /** Saves the view: bumps `revision` for autosave but records no history entry. */
  setCamera: (
    cam: Partial<Pick<CameraState, 'position' | 'target' | 'orthoHeight' | 'focalLengthMm'>> | CameraState,
  ) => void;
}

const history = createHistory();

/** History availability, recomputed after every history operation. */
const avail = () => {
  const open = history.isOpen();
  return { canUndo: !open && history.canUndo(), canRedo: !open && history.canRedo(), editing: open };
};

export const useScene = create<SceneState>((set, get) => ({
  doc: createDefaultDoc(),
  selection: null,
  activeObjectId: null,
  tool: 'select',
  poseMode: 'ik',
  revision: 0,
  canUndo: false,
  canRedo: false,
  editing: false,
  edit: (recipe) => {
    const prev = get().doc;
    let next: SceneDoc;
    try {
      next = history.apply(prev, recipe);
    } catch (err) {
      if (history.isOpen()) {
        const start = history.cancel();
        if (start) set((s) => ({ doc: start, revision: s.revision + 1, ...avail() }));
        else set(avail());
      }
      throw err;
    }
    if (next !== prev) set((s) => ({ doc: next, revision: s.revision + 1, ...avail() }));
  },
  beginEdit: () => {
    history.begin(get().doc);
    set(avail());
  },
  commitEdit: (label) => {
    history.commit(label);
    set(avail());
  },
  cancelEdit: () => {
    const start = history.cancel();
    if (start) set((s) => ({ doc: start, revision: s.revision + 1, ...avail() }));
    else set(avail());
  },
  undo: () => {
    const next = history.undo(get().doc);
    if (next) set((s) => ({ doc: next, revision: s.revision + 1, ...avail() }));
  },
  redo: () => {
    const next = history.redo(get().doc);
    if (next) set((s) => ({ doc: next, revision: s.revision + 1, ...avail() }));
  },
  select: (selection) => set((s) => ({ selection, activeObjectId: selection?.objectId ?? s.activeObjectId })),
  setActiveObject: (activeObjectId) => set({ activeObjectId }),
  setTool: (tool) => set({ tool }),
  setPoseMode: (poseMode) => set({ poseMode }),
  replaceDoc: (doc) => {
    history.clear();
    set((s) => ({ doc, selection: null, activeObjectId: null, revision: s.revision + 1, ...avail() }));
  },
  setCamera: (camera) =>
    set((s) => {
      const prev = s.doc.camera;
      return {
        doc: {
          ...s.doc,
          camera: {
            ...prev,
            ...camera,
            position: camera.position ? [...camera.position] : prev.position,
            target: camera.target ? [...camera.target] : prev.target,
          },
        },
        revision: s.revision + 1,
      };
    }),
}));
