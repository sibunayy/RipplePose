import * as THREE from 'three';
import { RELAXED_POSE } from '../doc/defaults';
import type { Quat, Vec3 } from '../doc/types';
import { MIRROR, type HumanBone } from './humanBones';
import { clampBoneRotation } from './jointLimits';

export interface PoseSnapshot {
  pose: Partial<Record<HumanBone, Quat>>;
  rootOffset?: Vec3;
}

export type LimbGroup =
  | 'leftArm'
  | 'rightArm'
  | 'leftLeg'
  | 'rightLeg'
  | 'leftHand'
  | 'rightHand'
  | 'spine'
  | 'head';

const LEFT_FINGERS = [
  'leftThumbMetacarpal',
  'leftThumbProximal',
  'leftThumbDistal',
  'leftIndexProximal',
  'leftIndexIntermediate',
  'leftIndexDistal',
  'leftMiddleProximal',
  'leftMiddleIntermediate',
  'leftMiddleDistal',
  'leftRingProximal',
  'leftRingIntermediate',
  'leftRingDistal',
  'leftLittleProximal',
  'leftLittleIntermediate',
  'leftLittleDistal',
] as const satisfies readonly HumanBone[];

const RIGHT_FINGERS = [
  'rightThumbMetacarpal',
  'rightThumbProximal',
  'rightThumbDistal',
  'rightIndexProximal',
  'rightIndexIntermediate',
  'rightIndexDistal',
  'rightMiddleProximal',
  'rightMiddleIntermediate',
  'rightMiddleDistal',
  'rightRingProximal',
  'rightRingIntermediate',
  'rightRingDistal',
  'rightLittleProximal',
  'rightLittleIntermediate',
  'rightLittleDistal',
] as const satisfies readonly HumanBone[];

export const HAND_FINGER_BONES: Record<'left' | 'right', readonly HumanBone[]> = {
  left: LEFT_FINGERS,
  right: RIGHT_FINGERS,
};

export const LIMB_GROUPS: Record<LimbGroup, readonly HumanBone[]> = {
  spine: ['hips', 'spine', 'chest', 'upperChest'],
  head: ['neck', 'head'],
  leftArm: ['leftShoulder', 'leftUpperArm', 'leftLowerArm', 'leftHand'],
  rightArm: ['rightShoulder', 'rightUpperArm', 'rightLowerArm', 'rightHand'],
  leftLeg: ['leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'leftToes'],
  rightLeg: ['rightUpperLeg', 'rightLowerLeg', 'rightFoot', 'rightToes'],
  leftHand: LEFT_FINGERS,
  rightHand: RIGHT_FINGERS,
};

const BONE_TO_LIMB: Record<HumanBone, LimbGroup> = (() => {
  const map = {} as Record<HumanBone, LimbGroup>;
  for (const [group, bones] of Object.entries(LIMB_GROUPS) as [LimbGroup, readonly HumanBone[]][]) {
    for (const bone of bones) map[bone] = group;
  }
  return map;
})();

export function limbOfBone(bone: HumanBone): LimbGroup {
  return BONE_TO_LIMB[bone];
}

const IDENTITY: Quat = [0, 0, 0, 1];
const cleanZero = (n: number): number => (n === 0 ? 0 : n);

function clonePose(pose: Partial<Record<HumanBone, Quat>>): Partial<Record<HumanBone, Quat>> {
  const out: Partial<Record<HumanBone, Quat>> = {};
  for (const [bone, q] of Object.entries(pose) as [HumanBone, Quat | undefined][]) {
    if (q) out[bone] = [q[0], q[1], q[2], q[3]];
  }
  return out;
}

function normalizeQuat(q: Quat): Quat {
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  if (!Number.isFinite(len) || len < 1e-12) return [0, 0, 0, 1];
  const inv = 1 / len;
  return [
    cleanZero(q[0] * inv),
    cleanZero(q[1] * inv),
    cleanZero(q[2] * inv),
    cleanZero(q[3] * inv),
  ];
}

/**
 * Mirrors a local bone quaternion across the character's sagittal (YZ) plane.
 * Matches `mannequin.glb`'s mirrored bone frames and `RELAXED_POSE`: `[x, -y, -z, w]`.
 */
export function mirrorQuat(q: Quat): Quat {
  return [
    cleanZero(q[0]),
    cleanZero(-q[1]),
    cleanZero(-q[2]),
    cleanZero(q[3]),
  ];
}

/**
 * Mirrors a full pose across X=0: swaps `left* <-> right*` via `MIRROR`,
 * applies `mirrorQuat` to every bone (including center bones), and negates `rootOffset[0]`.
 */
export function mirrorPose(
  pose: Partial<Record<HumanBone, Quat>>,
  rootOffset: Vec3 = [0, 0, 0],
): { pose: Partial<Record<HumanBone, Quat>>; rootOffset: Vec3 } {
  const out: Partial<Record<HumanBone, Quat>> = {};
  for (const [bone, q] of Object.entries(pose) as [HumanBone, Quat | undefined][]) {
    if (!q) continue;
    out[MIRROR[bone]] = mirrorQuat(q);
  }
  return {
    pose: out,
    rootOffset: [cleanZero(-rootOffset[0]), cleanZero(rootOffset[1]), cleanZero(rootOffset[2])],
  };
}

const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _qr = new THREE.Quaternion();

/** Shortest-path normalized slerp between `a` and `b`. Exact (normalized) at `t <= 0` and `t >= 1`. */
export function slerpQuat(a: Quat, b: Quat, t: number): Quat {
  if (t <= 0) return normalizeQuat(a);
  if (t >= 1) return normalizeQuat(b);
  const na = normalizeQuat(a);
  const nb = normalizeQuat(b);
  _qa.set(na[0], na[1], na[2], na[3]);
  _qb.set(nb[0], nb[1], nb[2], nb[3]);
  // THREE.Quaternion.slerpQuaternions takes shortest path when dot < 0.
  _qr.slerpQuaternions(_qa, _qb, t).normalize();
  return [cleanZero(_qr.x), cleanZero(_qr.y), cleanZero(_qr.z), cleanZero(_qr.w)];
}

/**
 * Blends two pose snapshots by `t` in `[0, 1]`.
 * Uses shortest-path slerp over the union of bones (missing bone = identity),
 * linear lerp on `rootOffset`, and optional joint-limit clamping.
 */
export function blendPoses(
  a: PoseSnapshot,
  b: PoseSnapshot,
  t: number,
  options?: { clampLimits?: boolean },
): { pose: Partial<Record<HumanBone, Quat>>; rootOffset: Vec3 } {
  const alpha = Math.max(0, Math.min(1, t));
  const bones = new Set<HumanBone>([
    ...(Object.keys(a.pose) as HumanBone[]),
    ...(Object.keys(b.pose) as HumanBone[]),
  ]);
  const outPose: Partial<Record<HumanBone, Quat>> = {};
  const clampLimits = options?.clampLimits ?? false;

  for (const bone of bones) {
    const qa = a.pose[bone] ?? IDENTITY;
    const qb = b.pose[bone] ?? IDENTITY;
    const blended = slerpQuat(qa, qb, alpha);
    outPose[bone] = clampLimits ? clampBoneRotation(bone, blended) : blended;
  }

  const oa = a.rootOffset ?? [0, 0, 0];
  const ob = b.rootOffset ?? [0, 0, 0];
  const rootOffset: Vec3 = [
    cleanZero(oa[0] + (ob[0] - oa[0]) * alpha),
    cleanZero(oa[1] + (ob[1] - oa[1]) * alpha),
    cleanZero(oa[2] + (ob[2] - oa[2]) * alpha),
  ];

  return { pose: outPose, rootOffset };
}

/** Returns a new pose with `bone` reset to `RELAXED_POSE[bone]` (or deleted if unposed in `RELAXED_POSE`). */
export function resetJoint(
  pose: Partial<Record<HumanBone, Quat>>,
  bone: HumanBone,
): Partial<Record<HumanBone, Quat>> {
  const out = clonePose(pose);
  const def = RELAXED_POSE[bone];
  if (def) out[bone] = [def[0], def[1], def[2], def[3]];
  else delete out[bone];
  return out;
}

/** Returns a new pose with every bone in the target limb group reset to `RELAXED_POSE`. */
export function resetLimb(
  pose: Partial<Record<HumanBone, Quat>>,
  boneOrLimb: HumanBone | LimbGroup,
): Partial<Record<HumanBone, Quat>> {
  const group: LimbGroup =
    boneOrLimb in LIMB_GROUPS
      ? (boneOrLimb as LimbGroup)
      : limbOfBone(boneOrLimb as HumanBone);
  const out = clonePose(pose);
  for (const bone of LIMB_GROUPS[group]) {
    const def = RELAXED_POSE[bone];
    if (def) out[bone] = [def[0], def[1], def[2], def[3]];
    else delete out[bone];
  }
  return out;
}

/** Returns a fresh clone of `RELAXED_POSE` and a zero `rootOffset`. */
export function resetFullPose(): { pose: Partial<Record<HumanBone, Quat>>; rootOffset: Vec3 } {
  return {
    pose: clonePose(RELAXED_POSE),
    rootOffset: [0, 0, 0],
  };
}

/**
 * Extracts a hand's finger rotations in canonical `left*` bone keys.
 * When `side === 'right'`, each right-hand finger rotation is mirrored to its `left*` counterpart
 * so the returned map can be passed directly to `applyHandPose(..., 'left' | 'right' | 'both')`.
 */
export function extractHandPose(
  pose: Partial<Record<HumanBone, Quat>>,
  side: 'left' | 'right',
): Partial<Record<HumanBone, Quat>> {
  const out: Partial<Record<HumanBone, Quat>> = {};
  for (const bone of HAND_FINGER_BONES[side]) {
    const q = pose[bone];
    if (!q) continue;
    if (side === 'left') {
      out[bone] = [q[0], q[1], q[2], q[3]];
    } else {
      out[MIRROR[bone]] = mirrorQuat(q);
    }
  }
  return out;
}

/**
 * Applies a canonical `left*` finger pose map to `'left'`, `'right'` (mirrored), or `'both'` hands.
 * Replaces all finger bones on the targeted side(s), clearing any fingers omitted from `leftHandFingers`.
 */
export function applyHandPose(
  pose: Partial<Record<HumanBone, Quat>>,
  leftHandFingers: Partial<Record<HumanBone, Quat>>,
  target: 'left' | 'right' | 'both',
): Partial<Record<HumanBone, Quat>> {
  const out = clonePose(pose);

  if (target === 'left' || target === 'both') {
    for (const bone of HAND_FINGER_BONES.left) {
      const q = leftHandFingers[bone];
      if (q) out[bone] = [q[0], q[1], q[2], q[3]];
      else delete out[bone];
    }
  }

  if (target === 'right' || target === 'both') {
    for (const leftBone of HAND_FINGER_BONES.left) {
      const rightBone = MIRROR[leftBone];
      const q = leftHandFingers[leftBone];
      if (q) out[rightBone] = mirrorQuat(q);
      else delete out[rightBone];
    }
  }

  return out;
}
