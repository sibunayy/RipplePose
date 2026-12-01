import type { Quat, SceneDoc, CameraState, LimbId, PinEffector, PosingSettings, CharacterObject, Vec3 } from './doc/types';
import { characterIn } from './doc/types';
import { treeRows, worldPosition, type TreeRow } from './doc/objectOps';
import { addCharacterToScene, deleteActiveCharacter, duplicateActiveCharacter, frameAll } from './ui/actions';
import type { HumanBone } from './rig/humanBones';
import { useScene, type PoseMode, type Selection } from './store/sceneStore';
import { getJointScreenPoints } from './character/Mannequin';
import { getQuality, getViewportBridge, setQuality, type RendererInfo } from './viewport/viewportBridge';
import type { Level } from './platform/quality';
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
  };
}
