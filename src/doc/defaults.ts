import type { BodyParams, PosingSettings, Quat, SceneDoc, Vec3 } from './types';
import type { HumanBone } from '../rig/humanBones';

export const DEFAULT_POSING: PosingSettings = {
  jointLimits: true,
  groundContact: true,
};

/** Shared defaults; every object copies these arrays, never aliases them. */
export const IDENTITY_ROTATION: Vec3 = [0, 0, 0];
export const UNIT_SCALE: Vec3 = [1, 1, 1];

export const DEFAULT_BODY: BodyParams = {
  sex: 0.5,
  age: 0.4,
  weight: 0,
  muscle: 0,
  height: 0,
  headSize: 0,
  style: 'realistic',
  styleAmount: 0,
};

/**
 * Relaxed standing pose relative to the mannequin's A-pose rest (arms 48° below horizontal,
 * elbows bent 43°). Derived from the asset's rest bone frames (bones run along local +Y):
 * each upper arm turns 31.8° about its local ∓Z so it hangs 10° out from vertical, and each
 * forearm turns 31° about local −X, leaving a 12° forward elbow bend. Right = left mirrored
 * (x, −y, −z, w), matching the rig's mirrored bone frames.
 */
export const RELAXED_POSE: Partial<Record<HumanBone, Quat>> = {
  leftUpperArm: [-0.0137, 0, -0.2734, 0.9618],
  leftLowerArm: [-0.2675, 0, -0.0076, 0.9635],
  rightUpperArm: [-0.0137, 0, 0.2734, 0.9618],
  rightLowerArm: [-0.2675, 0, 0.0076, 0.9635],
};

const POSE_TOLERANCE = 1e-3;

/**
 * Whether a joint's stored rotation equals its starting pose (RELAXED_POSE, else the bind pose).
 * `undefined` means "no entry": at rest only for joints whose default is also none.
 */
export function poseIsDefault(bone: HumanBone, q: Quat | undefined): boolean {
  const target: Quat = RELAXED_POSE[bone] ?? [0, 0, 0, 1];
  const cur: Quat = q ?? [0, 0, 0, 1];
  if (q === undefined && RELAXED_POSE[bone]) return false;
  const dot = cur[0] * target[0] + cur[1] * target[1] + cur[2] * target[2] + cur[3] * target[3];
  const n = Math.hypot(...cur) * Math.hypot(...target);
  // |dot| = 1 for the same rotation (q and -q included).
  return n > 0 && Math.abs(dot) / n >= 1 - POSE_TOLERANCE * POSE_TOLERANCE;
}

export function createDefaultDoc(): SceneDoc {
  return {
    schemaVersion: 3,
    objects: {
      'char-1': {
        kind: 'character',
        id: 'char-1',
        name: 'Character 1',
        position: [0, 0, 0],
        rotation: [...IDENTITY_ROTATION],
        scale: [...UNIT_SCALE],
        visible: true,
        locked: false,
        body: { ...DEFAULT_BODY },
        pose: { ...RELAXED_POSE },
        poseRootOffset: [0, 0, 0],
        pins: {},
        ikPoles: {},
      },
    },
    order: ['char-1'],
    // Orbit about the 1.66 m figure's centre (≈0.88 m) from ≈3.0 m, slightly above: at 40° vfov
    // the whole figure fills ~75% of the view height with even margins, portrait or landscape.
    camera: { position: [0, 1.1, 2.99], target: [0, 0.88, 0], fovDeg: 40 },
    posing: { ...DEFAULT_POSING },
    environment: 'studio',
    grid: true,
  };
}
