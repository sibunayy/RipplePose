import type { LimbId, PinEffector, PinTarget, Quat, Vec3 } from '../doc/types';
import type { HumanBone } from '../rig/humanBones';
import { clampPose } from '../rig/jointLimits';
import {
  applyHandPose,
  mirrorPose,
  mirrorQuat,
  resetFullPose,
  resetJoint,
  resetLimb,
} from '../rig/poseOps';
import { useScene } from '../store/sceneStore';
import { getViewportBridge } from '../viewport/viewportBridge';
import { notify } from './notify';
import { useUi } from './uiStore';

/** Shared by the tool rail, bottom toolbar and keyboard shortcuts. */
export const frameCharacter = (): boolean => getViewportBridge()?.frame() ?? false;
export const undo = () => useScene.getState().undo();
export const redo = () => useScene.getState().redo();

const isApple = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);
/** Shortcut hint for tooltips, e.g. mod('Z') → "⌘Z" or "Ctrl+Z". */
export const mod = (key: string, shift = false) =>
  isApple ? `${shift ? '⇧' : ''}⌘${key}` : `Ctrl+${shift ? 'Shift+' : ''}${key}`;

const cleanZero = (n: number): number => (n === 0 ? 0 : n);

const MIRROR_PIN: Record<PinEffector, PinEffector> = {
  leftHand: 'rightHand',
  rightHand: 'leftHand',
  leftFoot: 'rightFoot',
  rightFoot: 'leftFoot',
};

const MIRROR_LIMB: Record<LimbId, LimbId> = {
  leftArm: 'rightArm',
  rightArm: 'leftArm',
  leftLeg: 'rightLeg',
  rightLeg: 'leftLeg',
};

function resolveCharacterId(objectId?: string): string | undefined {
  if (objectId) return objectId;
  const s = useScene.getState();
  return s.selection?.objectId ?? s.doc.order[0];
}

/** Mirrors pose, root offset, pins, and IK poles across X=0 in a single undo step. */
export function mirrorCharacterPose(objectId?: string): void {
  const id = resolveCharacterId(objectId);
  if (!id) return;
  useScene.getState().edit((d) => {
    const o = d.objects[id];
    if (!o) return;
    const mirrored = mirrorPose(o.pose, o.poseRootOffset);
    o.pose = mirrored.pose;
    o.poseRootOffset = mirrored.rootOffset;

    const nextPins: Partial<Record<PinEffector, PinTarget>> = {};
    for (const eff of ['leftHand', 'rightHand', 'leftFoot', 'rightFoot'] as const) {
      const p = o.pins[eff];
      if (!p) continue;
      nextPins[MIRROR_PIN[eff]] = {
        position: [cleanZero(-p.position[0]), cleanZero(p.position[1]), cleanZero(p.position[2])],
        ...(p.rotation ? { rotation: mirrorQuat(p.rotation) } : {}),
        pinned: p.pinned,
      };
    }
    o.pins = nextPins;

    const nextPoles: Partial<Record<LimbId, Vec3>> = {};
    for (const limb of ['leftArm', 'rightArm', 'leftLeg', 'rightLeg'] as const) {
      const v = o.ikPoles[limb];
      if (!v) continue;
      nextPoles[MIRROR_LIMB[limb]] = [cleanZero(-v[0]), cleanZero(v[1]), cleanZero(v[2])];
    }
    o.ikPoles = nextPoles;
  });
}

/** Copies the active character's pose and root offset into memory. */
export function copyCharacterPose(objectId?: string): void {
  const id = resolveCharacterId(objectId);
  if (!id) return;
  const o = useScene.getState().doc.objects[id];
  if (!o) return;
  const pose: Partial<Record<HumanBone, Quat>> = {};
  for (const [bone, q] of Object.entries(o.pose) as [HumanBone, Quat | undefined][]) {
    if (q) pose[bone] = [q[0], q[1], q[2], q[3]];
  }
  useUi.getState().setCopiedPose({
    pose,
    rootOffset: [o.poseRootOffset[0], o.poseRootOffset[1], o.poseRootOffset[2]],
  });
  notify('Pose copied');
}

/** Pastes the copied pose onto the active character in a single undo step. */
export function pasteCharacterPose(objectId?: string): void {
  const copied = useUi.getState().copiedPose;
  if (!copied) return;
  const id = resolveCharacterId(objectId);
  if (!id) return;
  useScene.getState().edit((d) => {
    const o = d.objects[id];
    if (!o) return;
    const cloned: Partial<Record<HumanBone, Quat>> = {};
    for (const [bone, q] of Object.entries(copied.pose) as [HumanBone, Quat | undefined][]) {
      if (q) cloned[bone] = [q[0], q[1], q[2], q[3]];
    }
    o.pose = d.posing.jointLimits ? clampPose(cloned) : cloned;
    o.poseRootOffset = [copied.rootOffset[0], copied.rootOffset[1], copied.rootOffset[2]];
  });
  notify('Pose pasted');
}

/** Resets a single joint back to the relaxed starting pose in a single undo step. */
export function resetCharacterJoint(objectId: string, bone: HumanBone): void {
  useScene.getState().edit((d) => {
    const o = d.objects[objectId];
    if (!o) return;
    o.pose = resetJoint(o.pose, bone);
  });
}

/** Resets all joints in `bone`'s limb back to the relaxed starting pose in a single undo step. */
export function resetCharacterLimb(objectId: string, bone: HumanBone): void {
  useScene.getState().edit((d) => {
    const o = d.objects[objectId];
    if (!o) return;
    o.pose = resetLimb(o.pose, bone);
  });
}

/** Resets the full pose, root offset, pins, and IK poles in a single undo step. */
export function resetCharacterPose(objectId?: string): void {
  const id = resolveCharacterId(objectId);
  if (!id) return;
  useScene.getState().edit((d) => {
    const o = d.objects[id];
    if (!o) return;
    const { pose, rootOffset } = resetFullPose();
    o.pose = pose;
    o.poseRootOffset = rootOffset;
    o.pins = {};
    o.ikPoles = {};
  });
}

/** Toggles anatomical joint limits in a single undo step. */
export function toggleJointLimits(): void {
  useScene.getState().edit((d) => {
    d.posing.jointLimits = !d.posing.jointLimits;
  });
}

/** Toggles floor contact in a single undo step. */
export function toggleGroundContact(): void {
  useScene.getState().edit((d) => {
    d.posing.groundContact = !d.posing.groundContact;
  });
}

/** Applies a canonical `left*` finger pose map to the left, right, or both hands in a single undo step. */
export function applyHandPresetToCharacter(
  leftFingers: Partial<Record<HumanBone, Quat>>,
  side: 'left' | 'right' | 'both',
  objectId?: string,
): void {
  const id = resolveCharacterId(objectId);
  if (!id) return;
  useScene.getState().edit((d) => {
    const o = d.objects[id];
    if (!o) return;
    o.pose = applyHandPose(o.pose, leftFingers, side);
  });
}
