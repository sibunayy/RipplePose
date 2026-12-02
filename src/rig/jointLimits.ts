import * as THREE from 'three';
import type { Quat, Vec3 } from '../doc/types';
import { HUMAN_BONES, MIRROR, type HumanBone } from './humanBones';

export interface BoneLimit {
  /** Max swing angle (radians, >= 0) tipping local +Y toward local +X. */
  swingPosX: number;
  /** Max swing angle (radians, >= 0) tipping local +Y toward local -X. */
  swingNegX: number;
  /** Max swing angle (radians, >= 0) tipping local +Y toward local +Z. */
  swingPosZ: number;
  /** Max swing angle (radians, >= 0) tipping local +Y toward local -Z. */
  swingNegZ: number;
  /** Min twist angle (radians, <= 0) around local +Y. */
  twistMin: number;
  /** Max twist angle (radians, >= 0) around local +Y. */
  twistMax: number;
  /** True for unconstrained joints such as `hips`. */
  unconstrained?: boolean;
}

const deg = (d: number): number => (d * Math.PI) / 180;
const cleanZero = (n: number): number => (n === 0 ? 0 : n);

function mirrorLimit(l: BoneLimit): BoneLimit {
  return {
    swingPosX: l.swingNegX,
    swingNegX: l.swingPosX,
    swingPosZ: l.swingPosZ,
    swingNegZ: l.swingNegZ,
    twistMin: cleanZero(-l.twistMax),
    twistMax: cleanZero(-l.twistMin),
    ...(l.unconstrained ? { unconstrained: true } : {}),
  };
}

/**
 * Anatomical joint limits aligned to `public/models/mannequin.glb` rest bone frames:
 * - Every bone runs along its local +Y axis; right-side frames mirror left-side frames via
 *   `mirrorQuat(q) = [x, -y, -z, w]`.
 * - Center bones (spine..head): +X = left, +Y = up, +Z = forward.
 * - Left upper arm (A-pose rest, 48 deg below horizontal): +Z = forward, +X = inward-down.
 * - Left forearm / elbow (rest bend 43.0 deg forward): +Z = flexion, -Z = extension to straight.
 * - Left thigh / hip: +Z = BACKWARD, -Z = FORWARD (hip flexion), +X = outward (abduction).
 * - Left calf / knee (rest bend 6.8 deg backward): +Z = flexion backward, -Z = extension to straight.
 * - Left fingers (index..little): +Z = curl inward toward palm.
 */
const LEFT_AND_CENTER_LIMITS: Partial<Record<HumanBone, BoneLimit>> = {
  // Center
  hips: {
    swingPosX: Math.PI,
    swingNegX: Math.PI,
    swingPosZ: Math.PI,
    swingNegZ: Math.PI,
    twistMin: -Math.PI,
    twistMax: Math.PI,
    unconstrained: true,
  },
  spine: {
    swingPosX: deg(25),
    swingNegX: deg(25),
    swingPosZ: deg(45),
    swingNegZ: deg(25),
    twistMin: -deg(30),
    twistMax: deg(30),
  },
  chest: {
    swingPosX: deg(20),
    swingNegX: deg(20),
    swingPosZ: deg(35),
    swingNegZ: deg(20),
    twistMin: -deg(25),
    twistMax: deg(25),
  },
  upperChest: {
    swingPosX: deg(15),
    swingNegX: deg(15),
    swingPosZ: deg(25),
    swingNegZ: deg(15),
    twistMin: -deg(20),
    twistMax: deg(20),
  },
  neck: {
    swingPosX: deg(35),
    swingNegX: deg(35),
    swingPosZ: deg(45),
    swingNegZ: deg(40),
    twistMin: -deg(45),
    twistMax: deg(45),
  },
  head: {
    swingPosX: deg(25),
    swingNegX: deg(25),
    swingPosZ: deg(35),
    swingNegZ: deg(35),
    twistMin: -deg(45),
    twistMax: deg(45),
  },

  // Left arm
  leftShoulder: {
    swingPosX: deg(12), // depress down
    swingNegX: deg(35), // elevate / shrug up
    swingPosZ: deg(30), // protract forward
    swingNegZ: deg(20), // retract backward
    twistMin: -deg(15),
    twistMax: deg(15),
  },
  leftUpperArm: {
    swingPosX: deg(85),  // adduct inward / across chest
    swingNegX: deg(135), // abduct outward / overhead
    swingPosZ: deg(145), // forward flexion
    swingNegZ: deg(55),  // backward extension
    twistMin: -deg(95),
    twistMax: deg(95),
  },
  leftLowerArm: {
    swingPosX: deg(5),
    swingNegX: deg(5),
    swingPosZ: deg(110),  // flexion beyond 43 deg rest bend (up to ~153 deg total)
    swingNegZ: deg(43.5), // extension back to ~0 deg straight (blocks hyperextension)
    twistMin: -deg(85),   // pronation / supination
    twistMax: deg(85),
  },
  leftHand: {
    swingPosX: deg(35), // ulnar deviation (pinky side)
    swingNegX: deg(25), // radial deviation (thumb side)
    swingPosZ: deg(80), // palmar flexion
    swingNegZ: deg(70), // dorsal extension
    twistMin: -deg(15),
    twistMax: deg(15),
  },

  // Left leg
  leftUpperLeg: {
    swingPosX: deg(60),  // abduction outward
    swingNegX: deg(45),  // adduction inward
    swingPosZ: deg(40),  // extension backward (+Z points backward on thigh)
    swingNegZ: deg(125), // flexion forward (-Z points forward on thigh)
    twistMin: -deg(45),
    twistMax: deg(45),
  },
  leftLowerLeg: {
    swingPosX: deg(3),
    swingNegX: deg(3),
    swingPosZ: deg(143), // flexion backward beyond 6.8 deg rest bend (up to ~150 deg total)
    swingNegZ: deg(7),   // extension forward back to ~0 deg straight (blocks hyperextension)
    twistMin: -deg(10),
    twistMax: deg(10),
  },
  leftFoot: {
    swingPosX: deg(25), // eversion / abduction
    swingNegX: deg(30), // inversion / adduction
    swingPosZ: deg(55), // plantarflexion (toes down)
    swingNegZ: deg(45), // dorsiflexion (toes up)
    twistMin: -deg(25),
    twistMax: deg(25),
  },
  leftToes: {
    swingPosX: deg(10),
    swingNegX: deg(10),
    swingPosZ: deg(45), // curl down
    swingNegZ: deg(65), // extend up
    twistMin: -deg(5),
    twistMax: deg(5),
  },

  // Left hand fingers
  leftThumbMetacarpal: {
    swingPosX: deg(55), // opposition across palm
    swingNegX: deg(45), // abduct away from palm
    swingPosZ: deg(45), // flexion
    swingNegZ: deg(35), // extension
    twistMin: -deg(45),
    twistMax: deg(45),
  },
  leftThumbProximal: {
    swingPosX: deg(15),
    swingNegX: deg(15),
    swingPosZ: deg(65),
    swingNegZ: deg(15),
    twistMin: -deg(15),
    twistMax: deg(15),
  },
  leftThumbDistal: {
    swingPosX: deg(3),
    swingNegX: deg(3),
    swingPosZ: deg(85),
    swingNegZ: deg(20),
    twistMin: -deg(3),
    twistMax: deg(3),
  },
  leftIndexProximal: {
    swingPosX: deg(22),
    swingNegX: deg(22),
    swingPosZ: deg(90),
    swingNegZ: deg(25),
    twistMin: -deg(10),
    twistMax: deg(10),
  },
  leftIndexIntermediate: {
    swingPosX: deg(3),
    swingNegX: deg(3),
    swingPosZ: deg(105),
    swingNegZ: deg(5),
    twistMin: -deg(3),
    twistMax: deg(3),
  },
  leftIndexDistal: {
    swingPosX: deg(3),
    swingNegX: deg(3),
    swingPosZ: deg(80),
    swingNegZ: deg(10),
    twistMin: -deg(3),
    twistMax: deg(3),
  },
  leftMiddleProximal: {
    swingPosX: deg(22),
    swingNegX: deg(22),
    swingPosZ: deg(90),
    swingNegZ: deg(25),
    twistMin: -deg(10),
    twistMax: deg(10),
  },
  leftMiddleIntermediate: {
    swingPosX: deg(3),
    swingNegX: deg(3),
    swingPosZ: deg(105),
    swingNegZ: deg(5),
    twistMin: -deg(3),
    twistMax: deg(3),
  },
  leftMiddleDistal: {
    swingPosX: deg(3),
    swingNegX: deg(3),
    swingPosZ: deg(80),
    swingNegZ: deg(10),
    twistMin: -deg(3),
    twistMax: deg(3),
  },
  leftRingProximal: {
    swingPosX: deg(22),
    swingNegX: deg(22),
    swingPosZ: deg(90),
    swingNegZ: deg(25),
    twistMin: -deg(10),
    twistMax: deg(10),
  },
  leftRingIntermediate: {
    swingPosX: deg(3),
    swingNegX: deg(3),
    swingPosZ: deg(105),
    swingNegZ: deg(5),
    twistMin: -deg(3),
    twistMax: deg(3),
  },
  leftRingDistal: {
    swingPosX: deg(3),
    swingNegX: deg(3),
    swingPosZ: deg(80),
    swingNegZ: deg(10),
    twistMin: -deg(3),
    twistMax: deg(3),
  },
  leftLittleProximal: {
    swingPosX: deg(22),
    swingNegX: deg(22),
    swingPosZ: deg(90),
    swingNegZ: deg(25),
    twistMin: -deg(10),
    twistMax: deg(10),
  },
  leftLittleIntermediate: {
    swingPosX: deg(3),
    swingNegX: deg(3),
    swingPosZ: deg(105),
    swingNegZ: deg(5),
    twistMin: -deg(3),
    twistMax: deg(3),
  },
  leftLittleDistal: {
    swingPosX: deg(3),
    swingNegX: deg(3),
    swingPosZ: deg(80),
    swingNegZ: deg(10),
    twistMin: -deg(3),
    twistMax: deg(3),
  },
};

export const JOINT_LIMITS: Record<HumanBone, BoneLimit> = (() => {
  const out: Partial<Record<HumanBone, BoneLimit>> = {};
  for (const bone of HUMAN_BONES) {
    if (LEFT_AND_CENTER_LIMITS[bone]) {
      out[bone] = LEFT_AND_CENTER_LIMITS[bone]!;
    } else {
      const mirrored = MIRROR[bone];
      const base = LEFT_AND_CENTER_LIMITS[mirrored];
      if (!base) {
        throw new Error(`Missing joint limit definition for ${bone} (mirrored from ${mirrored})`);
      }
      out[bone] = mirrorLimit(base);
    }
  }
  return out as Record<HumanBone, BoneLimit>;
})();

const _q = new THREE.Quaternion();
const _twist = new THREE.Quaternion();
const _twistInv = new THREE.Quaternion();
const _swing = new THREE.Quaternion();
const _axis = new THREE.Vector3();
const _proj = new THREE.Vector3();

function normalizeQuatTuple(q: Quat): Quat {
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
 * Standard swing-twist decomposition (`q = swing * twist`) around `twistAxis` (default `[0, 1, 0]`).
 * Handles 180-degree swing singularities without NaN.
 */
export function decomposeSwingTwist(
  q: Quat,
  twistAxis: Vec3 = [0, 1, 0],
): { swing: Quat; twist: Quat; twistAngle: number } {
  const nq = normalizeQuatTuple(q);
  _q.set(nq[0], nq[1], nq[2], nq[3]);

  _axis.set(twistAxis[0], twistAxis[1], twistAxis[2]);
  if (_axis.lengthSq() < 1e-24) _axis.set(0, 1, 0);
  else _axis.normalize();

  const dot = _q.x * _axis.x + _q.y * _axis.y + _q.z * _axis.z;
  _proj.copy(_axis).multiplyScalar(dot);
  const twistLenSq = _proj.lengthSq() + _q.w * _q.w;

  // 180-degree swing singularity: projection + w vanish -> zero twist, pure swing.
  if (twistLenSq < 1e-12) {
    return {
      swing: nq,
      twist: [0, 0, 0, 1],
      twistAngle: 0,
    };
  }

  const invTwistLen = 1 / Math.sqrt(twistLenSq);
  _twist.set(
    _proj.x * invTwistLen,
    _proj.y * invTwistLen,
    _proj.z * invTwistLen,
    _q.w * invTwistLen,
  );
  // Keep twist in positive-w hemisphere so twistAngle is in [-pi, pi] regardless of q vs -q.
  if (_twist.w < 0) {
    _twist.set(-_twist.x, -_twist.y, -_twist.z, -_twist.w);
  }

  _twistInv.copy(_twist).conjugate();
  _swing.copy(_q).multiply(_twistInv).normalize();

  const twistSin = _twist.x * _axis.x + _twist.y * _axis.y + _twist.z * _axis.z;
  const twistAngle = 2 * Math.atan2(twistSin, _twist.w);

  return {
    swing: [cleanZero(_swing.x), cleanZero(_swing.y), cleanZero(_swing.z), cleanZero(_swing.w)],
    twist: [cleanZero(_twist.x), cleanZero(_twist.y), cleanZero(_twist.z), cleanZero(_twist.w)],
    twistAngle: cleanZero(twistAngle),
  };
}

/**
 * Evaluates the swing angle and maximum allowed cone angle in the swing's direction
 * for a swing quaternion around local +Y (must already have negligible Y component).
 */
function swingConeMetrics(
  swing: Quat,
  limit: BoneLimit,
): {
  theta: number;
  maxTheta: number;
  sx: number;
  sz: number;
  sLen: number;
} {
  // Canonicalize w >= 0 so theta is shortest arc in [0, pi] and tip direction matches (-sz, sx).
  const sign = swing[3] < 0 ? -1 : 1;
  const sx = swing[0] * sign;
  const sz = swing[2] * sign;
  const sw = swing[3] * sign;
  const sLen = Math.hypot(sx, sz);

  if (sLen < 1e-12) {
    return { theta: 0, maxTheta: Math.min(limit.swingPosX, limit.swingNegX, limit.swingPosZ, limit.swingNegZ), sx: 0, sz: 0, sLen: 0 };
  }

  const theta = 2 * Math.atan2(sLen, sw);
  // Local +Y rotated by swing has XZ direction proportional to (-sz, sx).
  const ux = -sz / sLen;
  const uz = sx / sLen;
  const limitX = ux >= 0 ? limit.swingPosX : limit.swingNegX;
  const limitZ = uz >= 0 ? limit.swingPosZ : limit.swingNegZ;

  let maxTheta: number;
  if (Math.abs(ux) < 1e-12) {
    maxTheta = limitZ;
  } else if (Math.abs(uz) < 1e-12) {
    maxTheta = limitX;
  } else if (limitX <= 0 || limitZ <= 0) {
    maxTheta = 0;
  } else {
    maxTheta = 1 / Math.hypot(ux / limitX, uz / limitZ);
  }

  return { theta, maxTheta, sx, sz, sLen };
}

/** Clamps a bone's local rotation to its `JOINT_LIMITS` entry. Returns a unit quaternion. */
export function clampBoneRotation(bone: HumanBone, q: Quat): Quat {
  const limit = JOINT_LIMITS[bone];
  const nq = normalizeQuatTuple(q);
  if (limit.unconstrained) return nq;

  const { swing, twistAngle } = decomposeSwingTwist(nq);
  const { theta, maxTheta, sx, sz, sLen } = swingConeMetrics(swing, limit);

  let csx = sx;
  let csz = sz;
  let csw = swing[3] < 0 ? -swing[3] : swing[3];

  if (sLen >= 1e-12 && theta > maxTheta) {
    if (maxTheta <= 0) {
      csx = 0;
      csz = 0;
      csw = 1;
    } else if (Math.max(limit.swingPosZ, limit.swingNegZ) > 4 * Math.max(limit.swingPosX, limit.swingNegX)) {
      // Hinge-safe ellipse projection: clamp primary flexion (Z) first so off-plane swing
      // doesn't radially collapse a deep knee/elbow bend toward zero.
      const angleZ = theta * (sx / sLen);
      const angleX = theta * (-sz / sLen);
      const clampedZ = Math.max(-limit.swingNegZ, Math.min(limit.swingPosZ, angleZ));
      const limZ = clampedZ >= 0 ? limit.swingPosZ : limit.swingNegZ;
      const zRatio = limZ > 1e-6 ? Math.min(1, Math.abs(clampedZ) / limZ) : 1;
      const availFactor = Math.sqrt(Math.max(0, 1 - zRatio * zRatio));
      const clampedX = Math.max(
        -limit.swingNegX * availFactor,
        Math.min(limit.swingPosX * availFactor, angleX),
      );
      const newTheta = Math.hypot(clampedZ, clampedX);
      if (newTheta < 1e-12) {
        csx = 0;
        csz = 0;
        csw = 1;
      } else {
        const half = newTheta * 0.5;
        const scale = Math.sin(half) / newTheta;
        csx = clampedZ * scale;
        csz = -clampedX * scale;
        csw = Math.cos(half);
      }
    } else {
      const half = maxTheta * 0.5;
      const scale = Math.sin(half) / sLen;
      csx = sx * scale;
      csz = sz * scale;
      csw = Math.cos(half);
    }
  }

  const clampedTwist = Math.max(limit.twistMin, Math.min(limit.twistMax, twistAngle));
  const halfT = clampedTwist * 0.5;

  _swing.set(csx, 0, csz, csw).normalize();
  _twist.set(0, Math.sin(halfT), 0, Math.cos(halfT));
  _q.copy(_swing).multiply(_twist).normalize();

  return [cleanZero(_q.x), cleanZero(_q.y), cleanZero(_q.z), cleanZero(_q.w)];
}

/** Clamps every bone present in `pose` to `JOINT_LIMITS`. */
export function clampPose(pose: Partial<Record<HumanBone, Quat>>): Partial<Record<HumanBone, Quat>> {
  const out: Partial<Record<HumanBone, Quat>> = {};
  for (const [bone, q] of Object.entries(pose) as [HumanBone, Quat | undefined][]) {
    if (q) out[bone] = clampBoneRotation(bone, q);
  }
  return out;
}

/** Returns true if `q` satisfies `JOINT_LIMITS[bone]` within `tolRad` (default `1e-5` rad). */
export function isWithinJointLimits(bone: HumanBone, q: Quat, tolRad = 1e-5): boolean {
  const limit = JOINT_LIMITS[bone];
  if (limit.unconstrained) return true;

  const { swing, twistAngle } = decomposeSwingTwist(q);
  if (twistAngle < limit.twistMin - tolRad || twistAngle > limit.twistMax + tolRad) {
    return false;
  }

  const { theta, maxTheta, sLen } = swingConeMetrics(swing, limit);
  if (sLen < 1e-12) return true;
  return theta <= maxTheta + tolRad;
}
