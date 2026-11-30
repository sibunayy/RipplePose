import type { Quat, SceneDoc, CameraState } from './doc/types';
import type { HumanBone } from './rig/humanBones';
import { useScene, type Selection } from './store/sceneStore';
import { getJointScreenPoints } from './character/Mannequin';
import { getViewportBridge } from './viewport/viewportBridge';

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
}

declare global {
  interface Window {
    __ripple?: RippleHooks;
  }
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
    jointScreenPoint: (objectId, bone) => {
      const vp = getViewportBridge();
      if (!vp) return null;
      const p = getJointScreenPoints(objectId, vp.getCamera(), vp.getSize()).find((j) => j.bone === bone);
      return p ? { x: p.x, y: p.y } : null;
    },
  };
}
