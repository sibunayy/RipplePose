import { BODY_POSES } from './bodyPresets';
import { HAND_PRESETS } from './handPresets';
import { getPoseThumbnailUrl, renderPoseThumbnailSvg } from './posePreview';
import { POSE_CATEGORIES, type BodyPoseCategory, type PoseCategory, type PosePreset } from './types';

export { BODY_POSES, HAND_PRESETS, POSE_CATEGORIES, getPoseThumbnailUrl, renderPoseThumbnailSvg };
export type { BodyPoseCategory, PoseCategory, PosePreset };

export const ALL_POSES: PosePreset[] = [...BODY_POSES, ...HAND_PRESETS];

const POSE_BY_ID = new Map<string, PosePreset>(ALL_POSES.map((p) => [p.id, p]));

export function getPoseById(id: string): PosePreset | undefined {
  return POSE_BY_ID.get(id);
}

/**
 * Filters poses by optional category and space-separated search tokens (matching name, tags, or category).
 */
export function searchPoses(query: string, category?: PoseCategory): PosePreset[] {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  return ALL_POSES.filter((preset) => {
    if (category && preset.category !== category) return false;
    if (tokens.length === 0) return true;
    const haystack = `${preset.name} ${preset.category} ${preset.tags.join(' ')}`.toLowerCase();
    return tokens.every((t) => haystack.includes(t));
  });
}
