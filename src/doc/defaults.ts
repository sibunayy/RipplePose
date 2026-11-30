import type { BodyParams, Quat, SceneDoc } from './types';
import type { HumanBone } from '../rig/humanBones';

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

export function createDefaultDoc(): SceneDoc {
  return {
    schemaVersion: 1,
    objects: {
      'char-1': {
        kind: 'character',
        id: 'char-1',
        name: 'Character 1',
        position: [0, 0, 0],
        rotationY: 0,
        body: { ...DEFAULT_BODY },
        pose: { ...RELAXED_POSE },
      },
    },
    order: ['char-1'],
    // Orbit target at chest height of the 1.66 m default figure.
    camera: { position: [0, 1.4, 3.6], target: [0, 1.15, 0], fovDeg: 40 },
  };
}
