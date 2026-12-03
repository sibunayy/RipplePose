import { get } from 'idb-keyval';
import * as THREE from 'three';
import type {
  AnimalSpecies,
  AutoRigMarkerId,
  CameraProjection,
  CameraState,
  CharacterObject,
  DofState,
  EnvironmentId,
  FrameSpec,
  HdriState,
  LightingPresetId,
  LightingState,
  LimbId,
  LookPresetId,
  LookState,
  OverlayState,
  PinEffector,
  PosingSettings,
  PropKind,
  Quat,
  SceneDoc,
  Vec3,
  ViewportStyle,
} from './doc/types';
import { parseSceneDoc } from './doc/schema';
import { characterIn, type BodyParams } from './doc/types';
import { makeHumanIdle, mhPerf } from './makehuman/client';
import { makeExportFilename } from './export/shareFile';
import type { ColourIdLegendEntry, ExportOptions } from './export/types';
import type { ImportAnalysis } from './import/types';
import {
  clearAssetCache,
  deleteAssetBlob,
  listAssets,
  type AssetMeta,
} from './persist/assetStore';
import { packProjectFile, unpackProjectFile } from './persist/projectFile';
import {
  createProject,
  importProject,
  projectDocKey,
  switchProject,
  useProjects,
  type ProjectMeta,
} from './persist/projects';
import {
  addAnimal,
  addProp,
  attachPropToBone,
  setGridVisible,
  setObjectTransform,
  treeRows,
  worldPosition,
  type TreeRow,
} from './doc/objectOps';
import { applyLightingPreset, setHdri as applyHdriPatch } from './lighting/lightOps';
import { applyLookPreset, setViewportStyle, updateLook } from './look/lookOps';
import { selectShadowCasterIds } from './lighting/presets';
import {
  addAnimalToScene,
  addCharacterToScene,
  addPropToScene,
  deleteActiveCharacter,
  detachPropById,
  duplicateActiveCharacter,
  frameAll,
  setSceneEnvironment,
} from './ui/actions';
import {
  cancelImportDialogAction,
  cancelWeightPaintAction,
  commitWeightPaintAction,
  confirmImportAsCharacterAction,
  confirmImportAsPropAction,
  enterWeightPaintAction,
  finishAutoRigAction,
  importModelBytesAction,
  openImportDialogForBytes,
  setWeightPaintBoneAction,
  setWeightPaintMirrorAction,
  setWeightPaintModeAction,
  startAutoRigFromDraftAction,
} from './ui/importActions';
import {
  useUi,
  type AddSubTab,
  type AutoRigUiState,
  type CameraMode,
  type CameraSubTab,
  type CanvasTool,
  type InspectorTab,
  type LightSubTab,
  type LookSubTab,
  type PoseSubTab,
  type SceneSubTab,
  type SelectedSubTab,
  type StudioSubTab,
  type StyleSubTab,
  type TopInspectorTab,
  type WeightPaintUiState,
} from './ui/uiStore';
import {
  collectProjectAssetFiles,
  flushActiveProjectWithThumbnail,
  hydrateProjectAssetFiles,
  resetUiForSceneSwitch,
} from './ui/projectActions';
import { AUTO_RIG_MARKER_META, resolveMirroredMarkerPlacement } from './rig/autoRig';
import type { HumanBone } from './rig/humanBones';
import type { WeightBrushMode } from './rig/weightBrush';
import { getActiveWeightPaintSession } from './rig/weightPaintSession';
import { useScene, type PoseMode, type Selection } from './store/sceneStore';
import { getAnimalJointScreenPoints } from './character/AnimalFigure';
import { getCharacterRig, getJointScreenPoints } from './character/Mannequin';
import { MAX_FOCAL_MM, MIN_FOCAL_MM, type ViewfinderRect } from './viewport/cameraMath';
import {
  getQuality,
  getViewportBridge,
  setQuality,
  type LookPipelineState,
  type RendererInfo,
} from './viewport/viewportBridge';
import { resetOnboardingSeen } from './platform/onboarding';
import { useQuality, type Level } from './platform/quality';
import { useTheme, type ResolvedTheme, type ThemePreference } from './platform/theme';
import { computeGizmoLayout } from './viewport/RotateGizmo';
import { GIZMO_RADIUS_PX } from './viewport/gizmoMath';
import {
  getActivePoleScreenPoint,
  getIkHandleScreenPoints,
  togglePinEffector,
  type IkHandleEffector,
} from './viewport/ikDrag';

export type IkEffectorName = IkHandleEffector;

export interface RippleHooks {
  getDoc(): SceneDoc;
  /** Sets body values on a character as one undoable edit (MakeHuman sliders, style layer). */
  setBody(objectId: string, patch: Partial<BodyParams>): void;
  /** Live MakeHuman engine numbers (engine/main-thread ms, cache, bytes fetched). */
  getMakeHumanPerf(): typeof mhPerf;
  /** Resolves once the figure shows the engine's body for its current settings. */
  makeHumanIdle(): Promise<void>;
  /** The character at `objectId` (pose, body, pins) or null when the id names another kind. */
  getCharacter(objectId: string): CharacterObject | null;
  /** Adds a character through the app action (respects the scene cap). Returns its id. */
  addCharacter(): string | null;
  duplicateSelected(): string | null;
  deleteSelected(): boolean;
  /** Outliner rows in draw order, children nested under their parent. */
  getOutlinerRows(): TreeRow[];
  getWorldPosition(objectId: string): Vec3 | null;
  getActiveObjectId(): string | null;
  setActiveObject(objectId: string | null): void;
  /** Frames every character; false until they are mounted. */
  frameAll(): boolean;
  rotateBone(objectId: string, bone: HumanBone, quat: Quat): void;
  select(sel: Selection): void;
  undo(): void;
  redo(): void;
  getCameraState(): CameraState;
  getSelection(): Selection;
  /** A mounted joint's position in canvas CSS px, or null before the viewport/character is ready. */
  jointScreenPoint(objectId: string, bone: HumanBone): { x: number; y: number } | null;
  /** Same as jointScreenPoint. */
  getJointScreenPoint(objectId: string, bone: HumanBone): { x: number; y: number } | null;
  /** The selected joint's rotate gizmo in canvas CSS px (ring samples to aim at), or null. */
  getQuality(): Level;
  setQuality(level: Level): void;
  getRendererInfo(): RendererInfo;
  /** Draws a frame and counts the pixels that aren't the clear colour. */
  countPaintedPixels(): number;
  /** Loses the viewport's GL context through WEBGL_lose_context. */
  loseContext(): void;
  /** Gives the context back (only after loseContext). */
  restoreContext(): void;
  getGizmoScreen(): {
    center: [number, number];
    radius: number;
    axes: Record<'x' | 'y' | 'z', { screenPoints: [number, number][] }>;
  } | null;
  getPoseMode(): PoseMode;
  setPoseMode(mode: PoseMode): void;
  getIkHandlePoint(objectId: string, effector: IkEffectorName): { x: number; y: number } | null;
  getPoleHandlePoint(objectId: string, limb: LimbId): { x: number; y: number } | null;
  togglePin(objectId: string, effector: PinEffector): void;
  setPosingSettings(patch: Partial<PosingSettings>): void;
  addProp(kind: PropKind, position?: Vec3): string | null;
  addAnimal(species: AnimalSpecies, position?: Vec3): string | null;
  attachProp(propId: string, characterId: string, bone: HumanBone): boolean;
  detachProp(propId: string): boolean;
  setEnvironment(env: EnvironmentId): void;
  setGridVisible(visible: boolean): void;
  setObjectTransform(id: string, patch: { position?: Vec3; rotation?: Vec3; scale?: Vec3 }): boolean;
  getObjectScreenPoint(id: string): { x: number; y: number } | null;
  getAnimalJointScreenPoint(objectId: string, bone: string): { x: number; y: number } | null;
  setLightingPreset(id: LightingPresetId): void;
  setHdri(patch: Partial<HdriState>): void;
  getLighting(): LightingState;
  getActiveShadowCasters(): string[];
  setFocalLength(mm: number): void;
  setCameraProjection(p: CameraProjection): void;
  setCameraFrame(frame: Partial<FrameSpec>): void;
  setCameraOverlays(overlays: Partial<OverlayState>): void;
  setDof(dof: Partial<DofState>): void;
  setCameraMode(mode: CameraMode): void;
  setCanvasTool(tool: CanvasTool): void;
  getViewfinderRect(): ViewfinderRect | null;
  getLook(): LookState;
  setViewportStyle(style: ViewportStyle): void;
  applyLookPreset(id: LookPresetId): void;
  updateLook(patch: Partial<LookState>): void;
  getLookPipelineState(): LookPipelineState | null;
  capturePngData(opts?: { transparent?: boolean }): Promise<{
    width: number;
    height: number;
    byteLength: number;
    hasTransparentPixels: boolean;
    headerHex: string;
  } | null>;
  /** The pure 3D viewfinder render as a PNG data URL (no UI chrome), or null before the viewport is ready. */
  capturePngDataUrl(opts?: { transparent?: boolean }): Promise<string | null>;
  runExportData(options: ExportOptions): Promise<{
    width: number;
    height: number;
    layerCount: number;
    byteLength: number;
    filename: string;
    mimeType: string;
    bytes: number[];
    colourIdLegend?: ColourIdLegendEntry[];
  } | null>;
  listProjects(): ProjectMeta[];
  getActiveProjectId(): string | null;
  createProject(name?: string): Promise<ProjectMeta>;
  switchProject(id: string): Promise<boolean>;
  exportProjectFileBytes(id?: string): Promise<{ filename: string; bytes: number[] } | null>;
  importProjectFileBytes(bytes: number[]): Promise<{ ok: boolean; reason?: string; projectId?: string }>;
  importModelBytes(
    filename: string,
    bytes: number[],
    forceDialog?: boolean,
  ): Promise<{ ok: boolean; analysis?: ImportAnalysis; reason?: string }>;
  getImportDraft(): ImportAnalysis | null;
  confirmImportAsCharacter(): Promise<string | null>;
  confirmImportAsProp(): Promise<string | null>;
  startAutoRigFromDraft(): Promise<boolean>;
  cancelImportDialog(): void;
  getAutoRigState(): AutoRigUiState | null;
  placeAutoRigMarker(markerId: AutoRigMarkerId, pos: Vec3): void;
  finishAutoRig(): Promise<string | null>;
  enterWeightPaint(objectId: string): boolean;
  getWeightPaintState(): WeightPaintUiState | null;
  applyWeightTestStroke(params: {
    bone?: HumanBone;
    mode?: WeightBrushMode;
    mirrorX?: boolean;
    /** Brush radius in metres; defaults to the session's current (precise 0.035) radius. */
    radius?: number;
    hitLocal: Vec3;
    pressure?: number;
    pointerType?: string;
  }): { changedVertices: number; weightsSnapshot: number[] } | null;
  commitWeightPaint(): Promise<boolean>;
  cancelWeightPaint(): void;
  listStoredAssets(): Promise<AssetMeta[]>;
  deleteStoredAsset(id: string): Promise<void>;
  clearAllIndexedDbAssets(): Promise<void>;
  openSettings(): void;
  openHelp(): void;
  openWelcome(): void;
  resetOnboarding(): void;
  getTheme(): { preference: ThemePreference; resolved: ResolvedTheme; domTheme: string | null };
  setTheme(pref: ThemePreference): void;
  /** Whether Fast Work mode (temporary Low quality) is on. */
  getWorkMode(): boolean;
  setWorkMode(on: boolean): void;
  /** Opens or closes the Properties inspector (docked in landscape, drawer in portrait). */
  setInspectorOpen(open: boolean): void;
  /** Switches the inspector tab (supports top tabs and legacy shortcuts like 'pose', 'body', 'hands', 'library'). */
  setTab(tab: InspectorTab): void;
  /** Reads the current context-first inspector tab, sub-tabs, and remembered section open states. */
  getTabState(): {
    tab: TopInspectorTab;
    selectedSubTab: SelectedSubTab;
    poseSubTab: PoseSubTab;
    styleSubTab: StyleSubTab;
    sceneSubTab: SceneSubTab;
    addSubTab: AddSubTab;
    studioSubTab: StudioSubTab;
    lightSubTab: LightSubTab;
    cameraSubTab: CameraSubTab;
    lookSubTab: LookSubTab;
    openSections: Record<string, boolean>;
  };
}

declare global {
  interface Window {
    __ripple?: RippleHooks;
  }
}

function jointScreenPoint(objectId: string, bone: HumanBone): { x: number; y: number } | null {
  const vp = getViewportBridge();
  if (!vp) return null;
  const p = getJointScreenPoints(objectId, vp.getCamera(), vp.getSize()).find((j) => j.bone === bone);
  return p ? { x: p.x, y: p.y } : null;
}

let loseExt: WEBGL_lose_context | null = null;

export function installTestHooks(): void {
  window.__ripple = {
    getDoc: () => useScene.getState().doc,
    setBody: (objectId, patch) =>
      useScene.getState().edit((d) => {
        const o = characterIn(d, objectId);
        if (o) Object.assign(o.body, patch);
      }),
    getMakeHumanPerf: () => ({ ...mhPerf }),
    makeHumanIdle: () => makeHumanIdle(),
    getCharacter: (objectId) => characterIn(useScene.getState().doc, objectId) ?? null,
    addCharacter: () => addCharacterToScene(),
    duplicateSelected: () => duplicateActiveCharacter(),
    deleteSelected: () => deleteActiveCharacter(),
    getOutlinerRows: () => treeRows(useScene.getState().doc),
    getWorldPosition: (objectId) => worldPosition(useScene.getState().doc, objectId),
    getActiveObjectId: () => {
      const s = useScene.getState();
      return s.selection?.objectId ?? s.activeObjectId ?? s.doc.order[0] ?? null;
    },
    setActiveObject: (objectId) => useScene.getState().setActiveObject(objectId),
    frameAll: () => frameAll(),
    rotateBone: (objectId, bone, quat) =>
      useScene.getState().edit((d) => {
        const o = characterIn(d, objectId);
        if (o) o.pose[bone] = [...quat];
      }),
    select: (sel) => useScene.getState().select(sel),
    undo: () => useScene.getState().undo(),
    redo: () => useScene.getState().redo(),
    getCameraState: () => useScene.getState().doc.camera,
    getSelection: () => useScene.getState().selection,
    jointScreenPoint,
    getJointScreenPoint: jointScreenPoint,
    getQuality,
    setQuality,
    getRendererInfo: () => getViewportBridge()?.getRendererInfo() ?? { geometries: 0, textures: 0, programs: 0, calls: 0 },
    countPaintedPixels: () => getViewportBridge()?.countPaintedPixels() ?? 0,
    loseContext: () => {
      const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="viewport"] canvas');
      const gl = (canvas?.getContext('webgl2') ?? canvas?.getContext('webgl')) as WebGL2RenderingContext | null | undefined;
      loseExt = gl?.getExtension('WEBGL_lose_context') ?? null;
      loseExt?.loseContext();
    },
    restoreContext: () => loseExt?.restoreContext(),
    getGizmoScreen: () => {
      const vp = getViewportBridge();
      const g = vp && computeGizmoLayout(vp.getCamera(), vp.getSize());
      if (!g) return null;
      const axis = (a: 'x' | 'y' | 'z') => ({ screenPoints: g.axes[a].map((p): [number, number] => [p[0], p[1]]) });
      return { center: [g.center[0], g.center[1]], radius: GIZMO_RADIUS_PX, axes: { x: axis('x'), y: axis('y'), z: axis('z') } };
    },
    getPoseMode: () => useScene.getState().poseMode,
    setPoseMode: (mode) => useScene.getState().setPoseMode(mode),
    getIkHandlePoint: (objectId, effector) => {
      const vp = getViewportBridge();
      if (!vp) return null;
      const p = getIkHandleScreenPoints(objectId, vp.getCamera(), vp.getSize()).find((h) => h.effector === effector);
      return p && p.depth > 0 ? { x: p.x, y: p.y } : null;
    },
    getPoleHandlePoint: (objectId, limb) => {
      const vp = getViewportBridge();
      if (!vp) return null;
      const p = getActivePoleScreenPoint(objectId, useScene.getState().selection, vp.getCamera(), vp.getSize());
      return p && p.limb === limb && p.depth > 0 ? { x: p.x, y: p.y } : null;
    },
    togglePin: (objectId, effector) => togglePinEffector(objectId, effector),
    setPosingSettings: (patch) =>
      useScene.getState().edit((d) => {
        Object.assign(d.posing, patch);
      }),
    addProp: (kind, position) => {
      if (position === undefined) return addPropToScene(kind);
      let id: string | null = null;
      useScene.getState().edit((d) => {
        id = addProp(d, kind, position).id;
      });
      if (id) {
        const next = useScene.getState();
        next.select(null);
        next.setActiveObject(id);
      }
      return id;
    },
    addAnimal: (species, position) => {
      if (position === undefined) return addAnimalToScene(species);
      let id: string | null = null;
      useScene.getState().edit((d) => {
        id = addAnimal(d, species, position).id;
      });
      if (id) {
        const next = useScene.getState();
        next.select(null);
        next.setActiveObject(id);
      }
      return id;
    },
    attachProp: (propId, characterId, bone) => {
      let ok = false;
      useScene.getState().edit((d) => {
        ok = attachPropToBone(d, propId, characterId, bone);
      });
      return ok;
    },
    detachProp: (propId) => detachPropById(propId),
    setEnvironment: (env) => setSceneEnvironment(env),
    setGridVisible: (visible) =>
      useScene.getState().edit((d) => {
        setGridVisible(d, visible);
      }),
    setObjectTransform: (id, patch) => {
      let ok = false;
      useScene.getState().edit((d) => {
        ok = setObjectTransform(d, id, patch);
      });
      return ok;
    },
    getObjectScreenPoint: (id) => getViewportBridge()?.getObjectScreenPoint(id) ?? null,
    getAnimalJointScreenPoint: (objectId, bone) => {
      const vp = getViewportBridge();
      if (!vp) return null;
      const p = getAnimalJointScreenPoints(objectId, vp.getCamera(), vp.getSize()).find((j) => j.bone === bone);
      return p && p.depth > 0 ? { x: p.x, y: p.y } : null;
    },
    setLightingPreset: (id) =>
      useScene.getState().edit((d) => {
        applyLightingPreset(d, id);
      }),
    setHdri: (patch) =>
      useScene.getState().edit((d) => {
        applyHdriPatch(d, patch);
      }),
    getLighting: () => useScene.getState().doc.lighting,
    getActiveShadowCasters: () =>
      Array.from(selectShadowCasterIds(useScene.getState().doc.lighting.lights, getQuality())),
    setFocalLength: (mm) =>
      useScene.getState().edit((d) => {
        if (Number.isFinite(mm)) {
          d.camera.focalLengthMm = Math.min(MAX_FOCAL_MM, Math.max(MIN_FOCAL_MM, mm));
        }
      }),
    setCameraProjection: (p) =>
      useScene.getState().edit((d) => {
        d.camera.projection = p;
      }),
    setCameraFrame: (frame) =>
      useScene.getState().edit((d) => {
        Object.assign(d.camera.frame, frame);
      }),
    setCameraOverlays: (overlays) =>
      useScene.getState().edit((d) => {
        Object.assign(d.camera.overlays, overlays);
      }),
    setDof: (dof) =>
      useScene.getState().edit((d) => {
        Object.assign(d.camera.dof, dof);
      }),
    setCameraMode: (mode) => useUi.getState().setCameraMode(mode),
    setCanvasTool: (tool) => useUi.getState().setCanvasTool(tool),
    getViewfinderRect: () => getViewportBridge()?.getViewfinderRect() ?? null,
    getLook: () => useScene.getState().doc.look,
    setViewportStyle: (style) =>
      useScene.getState().edit((d) => {
        setViewportStyle(d, style);
      }),
    applyLookPreset: (id) =>
      useScene.getState().edit((d) => {
        applyLookPreset(d, id);
      }),
    updateLook: (patch) =>
      useScene.getState().edit((d) => {
        updateLook(d, patch);
      }),
    getLookPipelineState: () => getViewportBridge()?.getLookPipelineState?.() ?? null,
    capturePngData: async (opts) => {
      const res = await getViewportBridge()?.capturePng?.(opts);
      if (!res) return null;
      const buf = await res.blob.arrayBuffer();
      const bytes = new Uint8Array(buf);
      const headerHex = Array.from(bytes.slice(0, 4))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      return {
        width: res.width,
        height: res.height,
        byteLength: bytes.byteLength,
        hasTransparentPixels: res.hasTransparentPixels,
        headerHex,
      };
    },
    capturePngDataUrl: async (opts) => {
      const res = await getViewportBridge()?.capturePng?.(opts);
      if (!res) return null;
      return new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(res.blob);
      });
    },
    runExportData: async (options) => {
      const res = await getViewportBridge()?.runExport?.(options);
      if (!res) return null;
      const buf = await res.blob.arrayBuffer();
      const u8 = new Uint8Array(buf);
      return {
        width: res.width,
        height: res.height,
        layerCount: res.layerCount,
        byteLength: u8.byteLength,
        filename: res.filename,
        mimeType: res.mimeType,
        bytes: Array.from(u8),
        colourIdLegend: res.colourIdLegend,
      };
    },
    listProjects: () => useProjects.getState().projects,
    getActiveProjectId: () => useProjects.getState().activeId,
    createProject: async (name) => {
      await flushActiveProjectWithThumbnail();
      const { meta, doc } = await createProject(name);
      useScene.getState().replaceDoc(doc);
      resetUiForSceneSwitch();
      return meta;
    },
    switchProject: async (id) => {
      if (id === useProjects.getState().activeId) return true;
      await flushActiveProjectWithThumbnail();
      const doc = await switchProject(id);
      if (!doc) return false;
      useScene.getState().replaceDoc(doc);
      resetUiForSceneSwitch();
      return true;
    },
    exportProjectFileBytes: async (id) => {
      const { activeId, projects } = useProjects.getState();
      const targetId = id ?? activeId;
      if (!targetId) return null;
      const isActive = targetId === activeId;
      if (isActive) {
        await flushActiveProjectWithThumbnail();
      }
      const meta = projects.find((p) => p.id === targetId);
      let doc = isActive ? useScene.getState().doc : null;
      if (!doc) {
        try {
          const raw = await get<unknown>(projectDocKey(targetId));
          const parsed = raw !== undefined ? parseSceneDoc(raw) : null;
          if (parsed && parsed.ok) doc = parsed.doc;
        } catch {
          doc = null;
        }
      }
      if (!doc) return null;
      const assets = await collectProjectAssetFiles(doc);
      const blob = await packProjectFile({
        doc,
        projectName: meta?.name ?? 'Untitled Scene',
        thumbnailDataUrl: meta?.thumbnail ?? null,
        createdAt: meta?.createdAt,
        updatedAt: meta?.updatedAt,
        assets,
      });
      const buf = await blob.arrayBuffer();
      return {
        filename: makeExportFilename('ripplepose', meta?.name),
        bytes: Array.from(new Uint8Array(buf)),
      };
    },
    importProjectFileBytes: async (bytes) => {
      const result = await unpackProjectFile(new Uint8Array(bytes));
      if (!result.ok) {
        return { ok: false, reason: result.reason };
      }
      await hydrateProjectAssetFiles(result.assets);
      await flushActiveProjectWithThumbnail();
      const { meta, doc } = await importProject({
        doc: result.doc,
        name: result.manifest.projectName,
        thumbnail: result.thumbnailDataUrl,
      });
      useScene.getState().replaceDoc(doc);
      resetUiForSceneSwitch();
      return { ok: true, projectId: meta.id };
    },
    importModelBytes: (filename, bytes, forceDialog = false) =>
      forceDialog
        ? openImportDialogForBytes(filename, new Uint8Array(bytes), true)
        : importModelBytesAction(filename, new Uint8Array(bytes)),
    getImportDraft: () => useUi.getState().importDraft?.analysis ?? null,
    confirmImportAsCharacter: () => confirmImportAsCharacterAction(),
    confirmImportAsProp: () => confirmImportAsPropAction(),
    startAutoRigFromDraft: () => startAutoRigFromDraftAction(),
    cancelImportDialog: () => cancelImportDialogAction(),
    getAutoRigState: () => useUi.getState().autoRigUi,
    placeAutoRigMarker: (markerId, pos) => {
      const ui = useUi.getState().autoRigUi;
      if (!ui) return;
      const nextMarkers = resolveMirroredMarkerPlacement(markerId, pos, ui.mirrorX, ui.markers);
      const nextPlaced = { ...ui.placed, [markerId]: true };
      const mirrorId = AUTO_RIG_MARKER_META[markerId].mirror;
      if (ui.mirrorX && mirrorId) {
        nextPlaced[mirrorId] = true;
      }
      useUi.getState().updateAutoRigUi({
        markers: nextMarkers,
        placed: nextPlaced,
      });
    },
    finishAutoRig: () => finishAutoRigAction(),
    enterWeightPaint: (objectId) => enterWeightPaintAction(objectId),
    getWeightPaintState: () => useUi.getState().weightPaintUi,
    applyWeightTestStroke: (params) => {
      const session = getActiveWeightPaintSession();
      if (!session) return null;
      if (params.bone) setWeightPaintBoneAction(params.bone);
      if (params.mode) setWeightPaintModeAction(params.mode);
      if (params.mirrorX !== undefined) setWeightPaintMirrorAction(params.mirrorX);
      if (params.radius !== undefined) session.setRadius(params.radius);

      const geom = session.skinnedMesh.geometry;
      const posAttr = geom.getAttribute('position');
      const skinIdxAttr = geom.getAttribute('skinIndex') as THREE.BufferAttribute | undefined;
      const skinWAttr = geom.getAttribute('skinWeight') as THREE.BufferAttribute | undefined;
      const vertexCount = posAttr ? posAttr.count : 0;

      const beforeW = new Float32Array(vertexCount * 4);
      const beforeI = new Uint16Array(vertexCount * 4);
      if (skinIdxAttr && skinWAttr) {
        for (let v = 0; v < vertexCount; v += 1) {
          const b = v * 4;
          beforeI[b] = skinIdxAttr.getX(v);
          beforeI[b + 1] = skinIdxAttr.getY(v);
          beforeI[b + 2] = skinIdxAttr.getZ(v);
          beforeI[b + 3] = skinIdxAttr.getW(v);
          beforeW[b] = skinWAttr.getX(v);
          beforeW[b + 1] = skinWAttr.getY(v);
          beforeW[b + 2] = skinWAttr.getZ(v);
          beforeW[b + 3] = skinWAttr.getW(v);
        }
      }

      session.skinnedMesh.updateWorldMatrix(true, false);
      const hitWorld = session.skinnedMesh.localToWorld(
        new THREE.Vector3(params.hitLocal[0], params.hitLocal[1], params.hitLocal[2]),
      );

      session.beginStroke();
      session.dab(hitWorld, undefined, params.pressure ?? 1, params.pointerType ?? 'pen');
      session.endStroke();

      const snap = session.getSnapshot();
      useUi.getState().setWeightPaintUi({
        objectId: snap.objectId,
        activeBone: snap.activeBone,
        availableBones: snap.availableBones,
        mode: snap.mode,
        radius: snap.radius,
        strength: snap.strength,
        mirrorX: snap.mirrorX,
        fingerPaint: snap.fingerPaint,
        testBendDeg: snap.testBendDeg,
        canUndo: snap.canUndo,
        canRedo: snap.canRedo,
      });

      let changedVertices = 0;
      const weightsSnapshot: number[] = [];
      const rig = getCharacterRig(session.objectId);
      const boneObj = rig?.boneByHuman[snap.activeBone];
      const activeBoneIdx =
        boneObj && session.skinnedMesh.skeleton
          ? session.skinnedMesh.skeleton.bones.indexOf(boneObj)
          : -1;

      if (skinIdxAttr && skinWAttr) {
        for (let v = 0; v < vertexCount; v += 1) {
          const b = v * 4;
          const idx = [
            skinIdxAttr.getX(v),
            skinIdxAttr.getY(v),
            skinIdxAttr.getZ(v),
            skinIdxAttr.getW(v),
          ];
          const w = [
            skinWAttr.getX(v),
            skinWAttr.getY(v),
            skinWAttr.getZ(v),
            skinWAttr.getW(v),
          ];
          if (
            idx[0] !== beforeI[b] ||
            idx[1] !== beforeI[b + 1] ||
            idx[2] !== beforeI[b + 2] ||
            idx[3] !== beforeI[b + 3] ||
            Math.abs(w[0]! - beforeW[b]!) > 1e-6 ||
            Math.abs(w[1]! - beforeW[b + 1]!) > 1e-6 ||
            Math.abs(w[2]! - beforeW[b + 2]!) > 1e-6 ||
            Math.abs(w[3]! - beforeW[b + 3]!) > 1e-6
          ) {
            changedVertices += 1;
          }
          let boneWeight = 0;
          if (activeBoneIdx >= 0) {
            for (let slot = 0; slot < 4; slot += 1) {
              if (idx[slot] === activeBoneIdx) boneWeight += w[slot]!;
            }
          }
          weightsSnapshot.push(boneWeight);
        }
      }

      return { changedVertices, weightsSnapshot };
    },
    commitWeightPaint: () => commitWeightPaintAction(),
    cancelWeightPaint: () => cancelWeightPaintAction(),
    listStoredAssets: () => listAssets(),
    deleteStoredAsset: (id) => deleteAssetBlob(id),
    clearAllIndexedDbAssets: async () => {
      const assets = await listAssets();
      for (const m of assets) {
        await deleteAssetBlob(m.assetId);
      }
      clearAssetCache();
    },
    openSettings: () => useUi.getState().setSettingsModalOpen(true),
    openHelp: () => useUi.getState().setHelpModalOpen(true),
    openWelcome: () => useUi.getState().setWelcomeModalOpen(true),
    resetOnboarding: () => resetOnboardingSeen(),
    getTheme: () => {
      const { preference, resolved } = useTheme.getState();
      return {
        preference,
        resolved,
        domTheme: document.documentElement.getAttribute('data-theme'),
      };
    },
    setTheme: (pref) => useTheme.getState().setPreference(pref),
    getWorkMode: () => useQuality.getState().workMode,
    setWorkMode: (on) => useQuality.getState().setWorkMode(on),
    setInspectorOpen: (open) => useUi.getState().setInspectorOpen(open),
    setTab: (tab) => useUi.getState().setTab(tab),
    getTabState: () => {
      const ui = useUi.getState();
      return {
        tab: ui.tab,
        selectedSubTab: ui.selectedSubTab,
        poseSubTab: ui.poseSubTab,
        styleSubTab: ui.styleSubTab,
        sceneSubTab: ui.sceneSubTab,
        addSubTab: ui.addSubTab,
        studioSubTab: ui.studioSubTab,
        lightSubTab: ui.lightSubTab,
        cameraSubTab: ui.cameraSubTab,
        lookSubTab: ui.lookSubTab,
        openSections: { ...ui.openSections },
      };
    },
  };
}
