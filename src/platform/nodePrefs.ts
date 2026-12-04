import { create } from 'zustand';

export const NODE_OPACITY_STORAGE_KEY = 'ripplepose:node-opacity:v1';
export const NODE_OPACITY_DEFAULT = 0.5;
export const NODE_OPACITY_MIN = 0.1;

const clamp = (v: number): number =>
  Number.isFinite(v) ? Math.min(1, Math.max(NODE_OPACITY_MIN, v)) : NODE_OPACITY_DEFAULT;

function readStoredNodeOpacity(): number {
  try {
    if (typeof localStorage === 'undefined') return NODE_OPACITY_DEFAULT;
    const raw = localStorage.getItem(NODE_OPACITY_STORAGE_KEY);
    return raw === null ? NODE_OPACITY_DEFAULT : clamp(Number(raw));
  } catch {
    return NODE_OPACITY_DEFAULT;
  }
}

function writeStoredNodeOpacity(value: number): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(NODE_OPACITY_STORAGE_KEY, String(value));
  } catch {
    // Safari Private Mode or blocked storage: keep the preference in memory for this session.
  }
}

interface NodePrefsState {
  /** How solid the joint nodes (dots and IK diamonds) are drawn on the canvas, 0.1–1. */
  nodeOpacity: number;
  setNodeOpacity: (value: number) => void;
}

export const useNodePrefs = create<NodePrefsState>((set) => ({
  nodeOpacity: readStoredNodeOpacity(),
  setNodeOpacity: (value) => {
    const nodeOpacity = clamp(value);
    writeStoredNodeOpacity(nodeOpacity);
    set({ nodeOpacity });
  },
}));
