import { ACTION_POSES } from './catalog/action';
import { DANCE_POSES } from './catalog/dance';
import { DYNAMIC_POSES } from './catalog/dynamic';
import { FIGHTING_POSES } from './catalog/fighting';
import { INTERACTION_POSES } from './catalog/interaction';
import { LYING_POSES } from './catalog/lying';
import { SITTING_POSES } from './catalog/sitting';
import { STANDING_POSES } from './catalog/standing';
import type { PosePreset } from './types';

export const BODY_POSES: PosePreset[] = [
  ...STANDING_POSES,
  ...SITTING_POSES,
  ...ACTION_POSES,
  ...FIGHTING_POSES,
  ...DYNAMIC_POSES,
  ...DANCE_POSES,
  ...LYING_POSES,
  ...INTERACTION_POSES,
];
