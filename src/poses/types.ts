import type { Quat, Vec3 } from '../doc/types';
import type { HumanBone } from '../rig/humanBones';

export type BodyPoseCategory =
  | 'standing'
  | 'sitting'
  | 'action'
  | 'fighting'
  | 'dynamic'
  | 'dance'
  | 'lying'
  | 'interaction';

export type PoseCategory = BodyPoseCategory | 'hands';

export const POSE_CATEGORIES: readonly { id: PoseCategory; label: string }[] = [
  { id: 'standing', label: 'Standing' },
  { id: 'sitting', label: 'Sitting' },
  { id: 'action', label: 'Action' },
  { id: 'fighting', label: 'Fighting' },
  { id: 'dynamic', label: 'Dynamic' },
  { id: 'dance', label: 'Dance' },
  { id: 'lying', label: 'Lying down' },
  { id: 'interaction', label: 'Two-person' },
  { id: 'hands', label: 'Hands' },
];

export interface PosePreset {
  id: string;
  name: string;
  category: PoseCategory;
  tags: string[];
  pose: Partial<Record<HumanBone, Quat>>;
  rootOffset: Vec3;
  handOnly?: boolean;
  pairId?: string;
  /**
   * Converted from MakeHuman (scripts/mh-poses): the BVH, its pack and author. These are MPFB's own
   * poses and go past RipplePose's hand-tuned joint limits, so they are applied unclamped.
   */
  source?: { bvh: string; pack: string; author: string };
}
