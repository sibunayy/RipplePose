import { create } from 'zustand';
import { createDefaultDoc } from '../doc/defaults';
import type { CameraState, SceneDoc } from '../doc/types';
import type { HumanBone } from '../rig/humanBones';
import { createHistory } from './history';

export type Selection = { objectId: string; bone: HumanBone } | null;
export type Tool = 'select' | 'rotate';

interface SceneState {
  doc: SceneDoc;
  selection: Selection;
  tool: Tool;
  /** Increments on every doc change; autosave watches it. */
  revision: number;
  edit: (recipe: (draft: SceneDoc) => void) => void;
  beginEdit: () => void;
  commitEdit: (label: string) => void;
  cancelEdit: () => void;
  undo: () => void;
  redo: () => void;
  select: (sel: Selection) => void;
  setTool: (t: Tool) => void;
  replaceDoc: (doc: SceneDoc) => void;
  /** Saves the view: bumps `revision` for autosave but records no history entry. */
  setCamera: (cam: CameraState) => void;
}

const history = createHistory();

export const useScene = create<SceneState>((set, get) => ({
  doc: createDefaultDoc(),
  selection: null,
  tool: 'select',
  revision: 0,
  edit: (recipe) => {
    const prev = get().doc;
    const next = history.apply(prev, recipe);
    if (next !== prev) set((s) => ({ doc: next, revision: s.revision + 1 }));
  },
  beginEdit: () => history.begin(get().doc),
  commitEdit: (label) => history.commit(label),
  cancelEdit: () => {
    const start = history.cancel();
    if (start) set((s) => ({ doc: start, revision: s.revision + 1 }));
  },
  undo: () => {
    const next = history.undo(get().doc);
    if (next) set((s) => ({ doc: next, revision: s.revision + 1 }));
  },
  redo: () => {
    const next = history.redo(get().doc);
    if (next) set((s) => ({ doc: next, revision: s.revision + 1 }));
  },
  select: (selection) => set({ selection }),
  setTool: (tool) => set({ tool }),
  replaceDoc: (doc) => {
    history.clear();
    set((s) => ({ doc, selection: null, revision: s.revision + 1 }));
  },
  setCamera: (camera) =>
    set((s) => ({
      doc: { ...s.doc, camera: { position: [...camera.position], target: [...camera.target], fovDeg: camera.fovDeg } },
      revision: s.revision + 1,
    })),
}));
