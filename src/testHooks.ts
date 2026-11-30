import type { Quat, SceneDoc, CameraState } from './doc/types';
import type { HumanBone } from './rig/humanBones';
import { useScene, type Selection } from './store/sceneStore';
import { getJointScreenPoints } from './character/Mannequin';
import { getViewportBridge } from './viewport/viewportBridge';
import { computeGizmoLayout } from './viewport/RotateGizmo';
import { GIZMO_RADIUS_PX } from './viewport/gizmoMath';

export interface RippleHooks {
  getDoc(): SceneDoc;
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
  getGizmoScreen(): {
    center: [number, number];
    radius: number;
    axes: Record<'x' | 'y' | 'z', { screenPoints: [number, number][] }>;
  } | null;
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

export function installTestHooks(): void {
  window.__ripple = {
    getDoc: () => useScene.getState().doc,
    rotateBone: (objectId, bone, quat) =>
      useScene.getState().edit((d) => {
        const o = d.objects[objectId];
        if (o) o.pose[bone] = [...quat];
      }),
    select: (sel) => useScene.getState().select(sel),
    undo: () => useScene.getState().undo(),
    redo: () => useScene.getState().redo(),
    getCameraState: () => useScene.getState().doc.camera,
    getSelection: () => useScene.getState().selection,
    jointScreenPoint,
    getJointScreenPoint: jointScreenPoint,
    getGizmoScreen: () => {
      const vp = getViewportBridge();
      const g = vp && computeGizmoLayout(vp.getCamera(), vp.getSize());
      if (!g) return null;
      const axis = (a: 'x' | 'y' | 'z') => ({ screenPoints: g.axes[a].map((p): [number, number] => [p[0], p[1]]) });
      return { center: [g.center[0], g.center[1]], radius: GIZMO_RADIUS_PX, axes: { x: axis('x'), y: axis('y'), z: axis('z') } };
    },
  };
}
