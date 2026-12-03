import { create } from 'zustand';
import type { AutoRigMarkerId, AutoRigMarkers, ImportedModelFormat, Quat, Vec3 } from '../doc/types';
import type { ExportProgress } from '../export/types';
import type { ImportAnalysis } from '../import/types';
import type { HumanBone } from '../rig/humanBones';
import type { WeightBrushMode } from '../rig/weightBrush';

/** An open joint menu, anchored at client (page) px. */
export type JointMenu = { x: number; y: number; objectId: string; bone: HumanBone };

/** Top-level context-first inspector tabs: Selected | Scene | Studio. */
export type TopInspectorTab = 'selected' | 'scene' | 'studio';

/**
 * Inspector tabs accepted by `setTab` / `setActiveTab`. Legacy workflow tab ids ('pose', 'body',
 * 'hands', 'library') route cleanly into the matching sub-tab under 'selected'.
 */
export type InspectorTab = TopInspectorTab | 'pose' | 'body' | 'hands' | 'library';

/** Context-first sub-tabs inside the Selected inspector (for Figures). */
export type SelectedSubTab = 'pose' | 'shape' | 'style' | 'move';

/** Sub-pills inside the Pose view. */
export type PoseSubTab = 'controls' | 'library' | 'hands';

/** Sub-pills inside the Style view (Hair | Clothes | Wearables). */
export type StyleSubTab = 'hair' | 'clothes' | 'wearables';

/** Sub-tabs inside the Scene inspector (Layers | Add | Stage). */
export type SceneSubTab = 'layers' | 'add' | 'stage';

/** Sub-tabs inside Scene → Add (Figure | Props | Animals | Import). */
export type AddSubTab = 'figure' | 'props' | 'animals' | 'import';

/** Sub-tabs inside Studio → Light (Presets | Lights). */
export type LightSubTab = 'presets' | 'lights';

/** Sub-tabs inside Studio → Camera (Lens | Focus | Shots). */
export type CameraSubTab = 'lens' | 'focus' | 'shots';

/** Sub-tabs inside Studio → Look (Style | Tone | FX). */
export type LookSubTab = 'style' | 'tone' | 'fx';

/** At or below this width (portrait iPad, phones) the inspector is a slide-in drawer. */
export const PORTRAIT_MAX_WIDTH = 840;

/**
 * Orientation-aware portrait detection: narrow widths OR any portrait aspect. iPad Pro 12.9"/13"
 * (1024×1366) portrait is wider than 840px, so the width check alone would wrongly keep it in
 * wide docked mode underneath iPadOS 27's top status-bar blur.
 */
export function isPortraitViewport(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerWidth <= PORTRAIT_MAX_WIDTH || window.innerHeight > window.innerWidth;
}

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
  /** The Properties inspector: docked in landscape, a top-right slide-in drawer in portrait. */
  inspectorOpen: boolean;
  /** @deprecated Mirror of `inspectorOpen`, kept so older panels keep working. */
  panelOpen: boolean;
  menu: JointMenu | null;
  /** Active top-level inspector tab ('selected' | 'scene' | 'studio'). */
  tab: TopInspectorTab;
  /** @deprecated Mirror of `tab`, kept for backwards compatibility. */
  activeTab: TopInspectorTab;
  /** Sub-tab inside Selected (Figure): Pose | Shape | Style | Move. */
  selectedSubTab: SelectedSubTab;
  /** Sub-pill inside Pose: Controls | Library | Hands. */
  poseSubTab: PoseSubTab;
  /** Sub-pill inside Style: Hair | Clothes | Wearables. */
  styleSubTab: StyleSubTab;
  /** Sub-tab inside Scene: Layers | Add | Stage. */
  sceneSubTab: SceneSubTab;
  /** Sub-tab inside Scene → Add: Figure | Props | Animals | Import. */
  addSubTab: AddSubTab;
  /** Sub-tab inside Studio: Light | Camera | Look. */
  studioSubTab: StudioSubTab;
  /** Sub-tab inside Studio → Light: Presets | Lights. */
  lightSubTab: LightSubTab;
  /** Sub-tab inside Studio → Camera: Lens | Focus | Shots. */
  cameraSubTab: CameraSubTab;
  /** Sub-tab inside Studio → Look: Style | Tone | FX. */
  lookSubTab: LookSubTab;
  /** Remembered open/closed state for collapsible `Section` components across tab switches. */
  openSections: Record<string, boolean>;
  /** Last copied pose, held in memory only — never saved, never in undo history. */
  copiedPose: CopiedPose | null;
  /** Outliner rows ticked for multi-select (Group works on these). View-only, never saved. */
  selectedIds: string[];
  /** The prop waiting for a joint tap ("Attach to joint" mode); null when not attaching. */
  attachingPropId: string | null;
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
  setInspectorOpen: (open: boolean) => void;
  toggleInspector: () => void;
  setPanelOpen: (open: boolean) => void;
  openMenu: (m: JointMenu) => void;
  closeMenu: () => void;
  setTab: (tab: InspectorTab) => void;
  setActiveTab: (tab: InspectorTab) => void;
  setSelectedSubTab: (tab: SelectedSubTab) => void;
  setPoseSubTab: (tab: PoseSubTab) => void;
  setStyleSubTab: (tab: StyleSubTab) => void;
  setSceneSubTab: (tab: SceneSubTab) => void;
  setAddSubTab: (tab: AddSubTab) => void;
  setStudioSubTab: (tab: StudioSubTab) => void;
  setLightSubTab: (tab: LightSubTab) => void;
  setCameraSubTab: (tab: CameraSubTab) => void;
  setLookSubTab: (tab: LookSubTab) => void;
  setSectionOpen: (key: string, open: boolean) => void;
  setCopiedPose: (copied: CopiedPose | null) => void;
  toggleSelectedId: (id: string) => void;
  clearSelectedIds: () => void;
  setAttachingPropId: (id: string | null) => void;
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

/** Open and docked in landscape; collapsed in portrait so a closed drawer never covers the model. */
const INITIAL_INSPECTOR_OPEN = typeof window !== 'undefined' ? !isPortraitViewport() : true;

function resolveTabPatch(tab: InspectorTab): Partial<UiState> {
  switch (tab) {
    case 'selected':
      return { tab: 'selected', activeTab: 'selected' };
    case 'pose':
      return { tab: 'selected', activeTab: 'selected', selectedSubTab: 'pose', poseSubTab: 'controls' };
    case 'hands':
      return { tab: 'selected', activeTab: 'selected', selectedSubTab: 'pose', poseSubTab: 'hands' };
    case 'library':
      return { tab: 'selected', activeTab: 'selected', selectedSubTab: 'pose', poseSubTab: 'library' };
    case 'body':
      return { tab: 'selected', activeTab: 'selected', selectedSubTab: 'shape' };
    case 'scene':
      return { tab: 'scene', activeTab: 'scene' };
    case 'studio':
      return { tab: 'studio', activeTab: 'studio' };
  }
}

/** View-only UI state: never saved, never in undo history. */
export const useUi = create<UiState>((set, get) => ({
  focusMode: false,
  inspectorOpen: INITIAL_INSPECTOR_OPEN,
  panelOpen: INITIAL_INSPECTOR_OPEN,
  menu: null,
  tab: 'selected',
  activeTab: 'selected',
  selectedSubTab: 'pose',
  poseSubTab: 'controls',
  styleSubTab: 'clothes',
  sceneSubTab: 'layers',
  addSubTab: 'props',
  studioSubTab: 'light',
  lightSubTab: 'presets',
  cameraSubTab: 'lens',
  lookSubTab: 'style',
  openSections: {},
  copiedPose: null,
  selectedIds: [],
  attachingPropId: null,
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
  setInspectorOpen: (inspectorOpen) => set({ inspectorOpen, panelOpen: inspectorOpen }),
  toggleInspector: () => get().setInspectorOpen(!get().inspectorOpen),
  setPanelOpen: (panelOpen) => set({ inspectorOpen: panelOpen, panelOpen }),
  openMenu: (menu) => set({ menu }),
  closeMenu: () => set({ menu: null }),
  setTab: (tab) => set(resolveTabPatch(tab)),
  setActiveTab: (tab) => set(resolveTabPatch(tab)),
  setSelectedSubTab: (selectedSubTab) => set({ selectedSubTab }),
  setPoseSubTab: (poseSubTab) => set({ poseSubTab }),
  setStyleSubTab: (styleSubTab) => set({ styleSubTab }),
  setSceneSubTab: (sceneSubTab) => set({ sceneSubTab }),
  setAddSubTab: (addSubTab) => set({ addSubTab }),
  setStudioSubTab: (studioSubTab) => set({ studioSubTab }),
  setLightSubTab: (lightSubTab) => set({ lightSubTab }),
  setCameraSubTab: (cameraSubTab) => set({ cameraSubTab }),
  setLookSubTab: (lookSubTab) => set({ lookSubTab }),
  setSectionOpen: (key, open) =>
    set((s) => ({
      openSections: { ...s.openSections, [key]: open },
    })),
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
