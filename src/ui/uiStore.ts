import { create } from 'zustand';
import type { AutoRigMarkerId, AutoRigMarkers, ImportedModelFormat, Quat, Vec3 } from '../doc/types';
import type { ExportProgress } from '../export/types';
import type { ImportAnalysis } from '../import/types';
import type { HumanBone } from '../rig/humanBones';
import type { WeightBrushMode } from '../rig/weightBrush';

export type SheetSnap = 'closed' | 'peek' | 'full';
/** Sheet heights as a share of the space above the bottom toolbar. */
export const SHEET_SNAP: Record<Exclude<SheetSnap, 'closed'>, number> = { peek: 0.35, full: 0.85 };

/** An open joint menu, anchored at client (page) px. */
export type JointMenu = { x: number; y: number; objectId: string; bone: HumanBone };

/** Sections of the shared inspector, in the right panel and the bottom sheet. */
export type InspectorTab = 'scene' | 'pose' | 'hands' | 'library' | 'body' | 'studio';

export type StudioSubTab = 'light' | 'camera' | 'look';
export type CanvasTool = 'pose' | 'dragLight' | 'tapFocus' | 'autorig-markers' | 'weight-paint';
export type CameraMode = 'shot' | 'free';

export interface ImportDraft {
  analysis: ImportAnalysis;
  assetId: string;
  rawBytes: Uint8Array;
  defaultName: string;
}

export interface AutoRigUiState {
  assetId: string;
  format: ImportedModelFormat;
  originalFilename: string;
  stepIndex: number;
  activeMarker: AutoRigMarkerId;
  mirrorX: boolean;
  markers: AutoRigMarkers;
  placed: Partial<Record<AutoRigMarkerId, boolean>>;
  building: boolean;
}

export interface WeightPaintUiState {
  objectId: string;
  activeBone: HumanBone;
  availableBones: HumanBone[];
  mode: WeightBrushMode;
  radius: number;
  strength: number;
  mirrorX: boolean;
  fingerPaint: boolean;
  testBendDeg: number;
  canUndo: boolean;
  canRedo: boolean;
}

export interface FreeCameraState {
  position: Vec3;
  target: Vec3;
  orthoHeight: number;
}

/** A pose copied in memory: bone rotations plus the hips offset that goes with them. */
export interface CopiedPose {
  pose: Partial<Record<HumanBone, Quat>>;
  rootOffset: Vec3;
}

interface UiState {
  focusMode: boolean;
  /** Landscape right panel. */
  panelOpen: boolean;
  /** Portrait / phone bottom sheet. */
  sheet: SheetSnap;
  menu: JointMenu | null;
  /** Which inspector section the panel and sheet show. */
  activeTab: InspectorTab;
  /** Last copied pose, held in memory only — never saved, never in undo history. */
  copiedPose: CopiedPose | null;
  /** Outliner rows ticked for multi-select (Group works on these). View-only, never saved. */
  selectedIds: string[];
  /** The prop waiting for a joint tap ("Attach to joint" mode); null when not attaching. */
  attachingPropId: string | null;
  /** Phase 4 Studio tab sub-section. */
  studioSubTab: StudioSubTab;
  /** Currently selected light id in the Studio Light editor. */
  selectedLightId: string | null;
  /** Active canvas interaction tool. */
  canvasTool: CanvasTool;
  /** Whether the viewport is locked to the doc's Shot camera or in Free preview mode. */
  cameraMode: CameraMode;
  /** Ephemeral Free camera pose when `cameraMode === 'free'`. */
  freeCamera: FreeCameraState | null;
  /** Phase 5 Look: export PNGs with a transparent background. View-only, never saved. */
  transparentPng: boolean;
  /** True while a Quick Save PNG export is running, for the button's busy state. */
  exportingPng: boolean;
  /** Phase 6 export dialog open. Ephemeral, never saved. */
  exportModalOpen: boolean;
  /** Phase 6 projects browser open. Ephemeral, never saved. */
  projectsModalOpen: boolean;
  /** Phase 8 settings dialog open. Ephemeral, never saved. */
  settingsModalOpen: boolean;
  /** Phase 8 gestures & shortcuts help dialog open. Ephemeral, never saved. */
  helpModalOpen: boolean;
  /** Phase 8 welcome tour dialog open. Ephemeral, never saved. */
  welcomeModalOpen: boolean;
  /** Live progress of a running Phase 6 export; null when idle. Ephemeral, never saved. */
  exportJob: ExportProgress | null;
  /** Phase 7 import dialog draft awaiting user choice; null when closed. Ephemeral, never saved. */
  importDraft: ImportDraft | null;
  /** Phase 7 auto-rig marker placement wizard state; null when inactive. Ephemeral, never saved. */
  autoRigUi: AutoRigUiState | null;
  /** Phase 7 weight painting brush/HUD state; null when inactive. Ephemeral, never saved. */
  weightPaintUi: WeightPaintUiState | null;
  setFocusMode: (on: boolean) => void;
  setPanelOpen: (open: boolean) => void;
  setSheet: (s: SheetSnap) => void;
  openMenu: (m: JointMenu) => void;
  closeMenu: () => void;
  setActiveTab: (tab: InspectorTab) => void;
  setCopiedPose: (copied: CopiedPose | null) => void;
  toggleSelectedId: (id: string) => void;
  clearSelectedIds: () => void;
  setAttachingPropId: (id: string | null) => void;
  setStudioSubTab: (tab: StudioSubTab) => void;
  setSelectedLightId: (id: string | null) => void;
  setCanvasTool: (tool: CanvasTool) => void;
  setCameraMode: (mode: CameraMode) => void;
  setFreeCamera: (cam: FreeCameraState | null) => void;
  setTransparentPng: (v: boolean) => void;
  setExportingPng: (v: boolean) => void;
  setExportModalOpen: (open: boolean) => void;
  setProjectsModalOpen: (open: boolean) => void;
  setSettingsModalOpen: (open: boolean) => void;
  setHelpModalOpen: (open: boolean) => void;
  setWelcomeModalOpen: (open: boolean) => void;
  setExportJob: (job: ExportProgress | null) => void;
  setImportDraft: (draft: ImportDraft | null) => void;
  setAutoRigUi: (ui: AutoRigUiState | null) => void;
  updateAutoRigUi: (patch: Partial<AutoRigUiState>) => void;
  setWeightPaintUi: (ui: WeightPaintUiState | null) => void;
  updateWeightPaintUi: (patch: Partial<WeightPaintUiState>) => void;
}

/** View-only UI state: never saved, never in undo history. */
export const useUi = create<UiState>((set) => ({
  focusMode: false,
  panelOpen: true,
  sheet: 'closed',
  menu: null,
  activeTab: 'pose',
  copiedPose: null,
  selectedIds: [],
  attachingPropId: null,
  studioSubTab: 'light',
  selectedLightId: 'key',
  canvasTool: 'pose',
  cameraMode: 'shot',
  freeCamera: null,
  transparentPng: false,
  exportingPng: false,
  exportModalOpen: false,
  projectsModalOpen: false,
  settingsModalOpen: false,
  helpModalOpen: false,
  welcomeModalOpen: false,
  exportJob: null,
  importDraft: null,
  autoRigUi: null,
  weightPaintUi: null,
  setFocusMode: (focusMode) => set({ focusMode, menu: null }),
  setPanelOpen: (panelOpen) => set({ panelOpen }),
  setSheet: (sheet) => set({ sheet }),
  openMenu: (menu) => set({ menu }),
  closeMenu: () => set({ menu: null }),
  setActiveTab: (activeTab) => set({ activeTab }),
  setCopiedPose: (copiedPose) => set({ copiedPose }),
  toggleSelectedId: (id) =>
    set((s) => ({
      selectedIds: s.selectedIds.includes(id)
        ? s.selectedIds.filter((other) => other !== id)
        : [...s.selectedIds, id],
    })),
  clearSelectedIds: () => set({ selectedIds: [] }),
  setAttachingPropId: (attachingPropId) =>
    set((s) => ({
      attachingPropId,
      canvasTool: attachingPropId !== null ? 'pose' : s.canvasTool,
    })),
  setStudioSubTab: (studioSubTab) => set({ studioSubTab }),
  setSelectedLightId: (selectedLightId) => set({ selectedLightId }),
  setCanvasTool: (canvasTool) =>
    set((s) => ({
      canvasTool,
      attachingPropId: canvasTool !== 'pose' ? null : s.attachingPropId,
      menu: canvasTool !== 'pose' ? null : s.menu,
      autoRigUi: canvasTool === 'weight-paint' ? null : s.autoRigUi,
      weightPaintUi: canvasTool === 'autorig-markers' ? null : s.weightPaintUi,
    })),
  setCameraMode: (cameraMode) => set({ cameraMode }),
  setFreeCamera: (freeCamera) => set({ freeCamera }),
  setTransparentPng: (transparentPng) => set({ transparentPng }),
  setExportingPng: (exportingPng) => set({ exportingPng }),
  setExportModalOpen: (exportModalOpen) =>
    set(
      exportModalOpen
        ? {
            exportModalOpen: true,
            projectsModalOpen: false,
            settingsModalOpen: false,
            helpModalOpen: false,
            welcomeModalOpen: false,
          }
        : { exportModalOpen: false },
    ),
  setProjectsModalOpen: (projectsModalOpen) =>
    set(
      projectsModalOpen
        ? {
            projectsModalOpen: true,
            exportModalOpen: false,
            settingsModalOpen: false,
            helpModalOpen: false,
            welcomeModalOpen: false,
          }
        : { projectsModalOpen: false },
    ),
  setSettingsModalOpen: (settingsModalOpen) =>
    set(
      settingsModalOpen
        ? {
            settingsModalOpen: true,
            exportModalOpen: false,
            projectsModalOpen: false,
            helpModalOpen: false,
            welcomeModalOpen: false,
          }
        : { settingsModalOpen: false },
    ),
  setHelpModalOpen: (helpModalOpen) =>
    set(
      helpModalOpen
        ? {
            helpModalOpen: true,
            exportModalOpen: false,
            projectsModalOpen: false,
            settingsModalOpen: false,
            welcomeModalOpen: false,
          }
        : { helpModalOpen: false },
    ),
  setWelcomeModalOpen: (welcomeModalOpen) =>
    set(
      welcomeModalOpen
        ? {
            welcomeModalOpen: true,
            exportModalOpen: false,
            projectsModalOpen: false,
            settingsModalOpen: false,
            helpModalOpen: false,
          }
        : { welcomeModalOpen: false },
    ),
  setExportJob: (exportJob) => set({ exportJob }),
  setImportDraft: (importDraft) => set({ importDraft }),
  setAutoRigUi: (autoRigUi) => set({ autoRigUi }),
  updateAutoRigUi: (patch) =>
    set((s) => (s.autoRigUi ? { autoRigUi: { ...s.autoRigUi, ...patch } } : s)),
  setWeightPaintUi: (weightPaintUi) => set({ weightPaintUi }),
  updateWeightPaintUi: (patch) =>
    set((s) => (s.weightPaintUi ? { weightPaintUi: { ...s.weightPaintUi, ...patch } } : s)),
}));
