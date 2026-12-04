import { ACTION_POSES } from './catalog/action';
import { DANCE_POSES } from './catalog/dance';
import { DYNAMIC_POSES } from './catalog/dynamic';
import { FIGHTING_POSES } from './catalog/fighting';
import { INTERACTION_POSES } from './catalog/interaction';
import { LYING_POSES } from './catalog/lying';
import makehumanJson from './catalog/makehuman.json';
import { SITTING_POSES } from './catalog/sitting';
import { STANDING_POSES } from './catalog/standing';
import type { BodyPoseCategory, PosePreset } from './types';

/**
 * MakeHuman's 41 CC0 poses (Poses 01 + 02), converted from MPFB's own result by scripts/mh-poses
 * (see docs/makehuman-port.md §14). `source` names the BVH, pack and author (CREDITS.md).
 */
export const MAKEHUMAN_POSES = makehumanJson as unknown as (PosePreset & Required<Pick<PosePreset, 'source'>>)[];

const withMakeHuman = (category: BodyPoseCategory, own: PosePreset[]): PosePreset[] => [
  ...own,
  ...MAKEHUMAN_POSES.filter((p) => p.category === category),
];

export const BODY_POSES: PosePreset[] = [
  ...withMakeHuman('standing', STANDING_POSES),
  ...withMakeHuman('sitting', SITTING_POSES),
  ...withMakeHuman('action', ACTION_POSES),
  ...withMakeHuman('fighting', FIGHTING_POSES),
  ...withMakeHuman('dynamic', DYNAMIC_POSES),
  ...withMakeHuman('dance', DANCE_POSES),
  ...withMakeHuman('lying', LYING_POSES),
  ...withMakeHuman('interaction', INTERACTION_POSES),
];
