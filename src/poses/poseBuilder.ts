import * as THREE from 'three';
import type { Quat, Vec3 } from '../doc/types';
import type { HumanBone } from '../rig/humanBones';
import { clampBoneRotation } from '../rig/jointLimits';
import { applyHandPose, mirrorQuat } from '../rig/poseOps';

export type EulerDeg = readonly [number, number, number];

export type SidedBoneSuffix =
  | 'Shoulder'
  | 'UpperArm'
  | 'LowerArm'
  | 'Hand'
  | 'UpperLeg'
  | 'LowerLeg'
  | 'Foot'
  | 'Toes'
  | 'ThumbMetacarpal'
  | 'ThumbProximal'
  | 'ThumbDistal'
  | 'IndexProximal'
  | 'IndexIntermediate'
  | 'IndexDistal'
  | 'MiddleProximal'
  | 'MiddleIntermediate'
  | 'MiddleDistal'
  | 'RingProximal'
  | 'RingIntermediate'
  | 'RingDistal'
  | 'LittleProximal'
  | 'LittleIntermediate'
  | 'LittleDistal';

const DEG2RAD = Math.PI / 180;
const _euler = new THREE.Euler(0, 0, 0, 'XYZ');
const _quat = new THREE.Quaternion();

const cleanZero = (n: number): number => (Math.abs(n) < 1e-12 ? 0 : n);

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

/** Converts XYZ Euler angles in degrees to a unit quaternion `[x, y, z, w]`. */
export function deg(x: number, y = 0, z = 0): Quat {
  _euler.set(x * DEG2RAD, y * DEG2RAD, z * DEG2RAD, 'XYZ');
  _quat.setFromEuler(_euler).normalize();
  return [
    cleanZero(_quat.x),
    cleanZero(_quat.y),
    cleanZero(_quat.z),
    cleanZero(_quat.w),
  ];
}

/**
 * Converts left-convention XYZ Euler degrees into a mirrored right-side quaternion.
 * Use this for asymmetric `right*` bones in `bones: { ... }` so `+Z` = abduct/up and `-Z` = down
 * stays consistent across both sides.
 */
export function right(x: number, y = 0, z = 0): Quat {
  return mirrorQuat(deg(x, y, z));
}

function isQuat(v: EulerDeg | Quat): v is Quat {
  return v.length === 4;
}

function toQuat(v: EulerDeg | Quat): Quat {
  return isQuat(v) ? normalizeQuat(v) : deg(v[0], v[1], v[2]);
}

export interface BuildPoseSpec {
  /** Optional starting pose to layer onto (cloned). */
  base?: Partial<Record<HumanBone, Quat>>;
  /** Symmetric left/right rotations (Euler deg or Quat); applied to left, mirrored to right. */
  sym?: Partial<Record<SidedBoneSuffix, EulerDeg | Quat>>;
  /** Individual per-bone rotations (Euler deg or Quat); overrides `sym` and `base`. */
  bones?: Partial<Record<HumanBone, EulerDeg | Quat>>;
  /** Canonical left* finger preset applied to both hands before `leftHand`/`rightHand`. */
  bothHands?: Partial<Record<HumanBone, Quat>>;
  /** Canonical left* finger preset applied to the left hand. */
  leftHand?: Partial<Record<HumanBone, Quat>>;
  /** Canonical left* finger preset applied to the right hand (auto-mirrored). */
  rightHand?: Partial<Record<HumanBone, Quat>>;
  /** Character-root hips translation in meters (`[x, y, z]`). */
  rootOffset?: Vec3;
  /** Clamp all bones against `JOINT_LIMITS` (default `true`). */
  clamp?: boolean;
}

/**
 * Builds a normalized, optionally joint-limit-clamped pose from readable degree tuples,
 * symmetric left/right pairs, and optional hand presets.
 */
export function buildPose(spec: BuildPoseSpec): {
  pose: Partial<Record<HumanBone, Quat>>;
  rootOffset: Vec3;
} {
  let pose: Partial<Record<HumanBone, Quat>> = {};

  if (spec.base) {
    for (const [bone, q] of Object.entries(spec.base) as [HumanBone, Quat | undefined][]) {
      if (q) pose[bone] = [q[0], q[1], q[2], q[3]];
    }
  }

  if (spec.bothHands) {
    pose = applyHandPose(pose, spec.bothHands, 'both');
  }
  if (spec.leftHand) {
    pose = applyHandPose(pose, spec.leftHand, 'left');
  }
  if (spec.rightHand) {
    pose = applyHandPose(pose, spec.rightHand, 'right');
  }

  if (spec.sym) {
    for (const [suffix, val] of Object.entries(spec.sym) as [
      SidedBoneSuffix,
      EulerDeg | Quat | undefined,
    ][]) {
      if (!val) continue;
      const q = toQuat(val);
      pose[`left${suffix}` as HumanBone] = q;
      pose[`right${suffix}` as HumanBone] = mirrorQuat(q);
    }
  }

  if (spec.bones) {
    for (const [bone, val] of Object.entries(spec.bones) as [
      HumanBone,
      EulerDeg | Quat | undefined,
    ][]) {
      if (!val) continue;
      pose[bone] = toQuat(val);
    }
  }

  const shouldClamp = spec.clamp ?? true;
  if (shouldClamp) {
    for (const [bone, q] of Object.entries(pose) as [HumanBone, Quat | undefined][]) {
      if (q) pose[bone] = clampBoneRotation(bone, q);
    }
  } else {
    for (const [bone, q] of Object.entries(pose) as [HumanBone, Quat | undefined][]) {
      if (q) pose[bone] = normalizeQuat(q);
    }
  }

  const ro = spec.rootOffset ?? [0, 0, 0];
  return {
    pose,
    rootOffset: [cleanZero(ro[0]), cleanZero(ro[1]), cleanZero(ro[2])],
  };
}
