import { create } from 'zustand';
import type { HumanBone } from '../rig/humanBones';

export type SheetSnap = 'closed' | 'peek' | 'full';
/** Sheet heights as a share of the space above the bottom toolbar. */
export const SHEET_SNAP: Record<Exclude<SheetSnap, 'closed'>, number> = { peek: 0.35, full: 0.85 };

/** An open joint menu, anchored at client (page) px. */
export type JointMenu = { x: number; y: number; objectId: string; bone: HumanBone };

interface UiState {
  focusMode: boolean;
  /** Landscape right panel. */
  panelOpen: boolean;
  /** Portrait / phone bottom sheet. */
  sheet: SheetSnap;
  menu: JointMenu | null;
  setFocusMode: (on: boolean) => void;
  setPanelOpen: (open: boolean) => void;
  setSheet: (s: SheetSnap) => void;
  openMenu: (m: JointMenu) => void;
  closeMenu: () => void;
}

/** View-only UI state: never saved, never in undo history. */
export const useUi = create<UiState>((set) => ({
  focusMode: false,
  panelOpen: true,
  sheet: 'closed',
  menu: null,
  setFocusMode: (focusMode) => set({ focusMode, menu: null }),
  setPanelOpen: (panelOpen) => set({ panelOpen }),
  setSheet: (sheet) => set({ sheet }),
  openMenu: (menu) => set({ menu }),
  closeMenu: () => set({ menu: null }),
}));
