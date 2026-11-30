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

// Identity = asset rest pose; a later task fills in real relaxed-arm values once the asset exists.
export const RELAXED_POSE: Partial<Record<HumanBone, Quat>> = {};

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
    camera: { position: [0, 1.4, 3.5], target: [0, 1, 0], fovDeg: 40 },
  };
}
