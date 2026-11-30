import type { Quat, SceneDoc, CameraState } from './doc/types';
import type { HumanBone } from './rig/humanBones';
import { useScene, type Selection } from './store/sceneStore';

export interface RippleHooks {
  getDoc(): SceneDoc;
  rotateBone(objectId: string, bone: HumanBone, quat: Quat): void;
  select(sel: Selection): void;
  undo(): void;
  redo(): void;
  getCameraState(): CameraState;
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
  };
}
