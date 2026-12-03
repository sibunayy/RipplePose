import { describe, expect, it } from 'vitest';
import type { Quat } from '../../src/doc/types';
import {
  ALL_POSES,
  BODY_POSES,
  HAND_PRESETS,
  POSE_CATEGORIES,
  getPoseById,
  getPoseThumbnailUrl,
  renderPoseThumbnailSvg,
  searchPoses,
} from '../../src/poses';
import { evaluateMannequinFk } from '../../src/poses/posePreview';
import { HUMAN_BONES, type HumanBone } from '../../src/rig/humanBones';
import { isWithinJointLimits } from '../../src/rig/jointLimits';
import { HAND_FINGER_BONES, mirrorPose } from '../../src/rig/poseOps';

const HUMAN_BONE_SET = new Set<string>(HUMAN_BONES);
const LEFT_FINGER_SET = new Set<string>(HAND_FINGER_BONES.left);

function expectSameQuat(a: Quat, b: Quat, eps = 1e-5): void {
  const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const s = dot < 0 ? -1 : 1;
  for (let i = 0; i < 4; i++) {
    expect(Math.abs(a[i]! - s * b[i]!)).toBeLessThan(eps);
  }
}

describe('Pose preset catalog', () => {
  it('meets total and per-category preset counts across all 9 categories', () => {
    expect(ALL_POSES.length).toBeGreaterThanOrEqual(120);
    expect(HAND_PRESETS.length).toBeGreaterThanOrEqual(12);
    expect(BODY_POSES.length).toBeGreaterThanOrEqual(108);
    expect(POSE_CATEGORIES).toHaveLength(9);

    for (const cat of POSE_CATEGORIES) {
      const inCat = ALL_POSES.filter((p) => p.category === cat.id);
      expect(inCat.length, `category ${cat.id}`).toBeGreaterThanOrEqual(12);
    }
  });

  it('has unique IDs, non-empty names/tags, valid bones, finite unit quats, and passes joint limits', () => {
    const seenIds = new Set<string>();

    for (const preset of ALL_POSES) {
      expect(seenIds.has(preset.id), `duplicate id ${preset.id}`).toBe(false);
      seenIds.add(preset.id);

      expect(preset.name.trim().length).toBeGreaterThan(0);
      expect(preset.tags.length).toBeGreaterThan(0);
      expect(preset.rootOffset).toHaveLength(3);
      expect(preset.rootOffset.every(Number.isFinite)).toBe(true);

      const entries = Object.entries(preset.pose) as [HumanBone, Quat | undefined][];
      expect(entries.length).toBeGreaterThan(0);

      for (const [bone, q] of entries) {
        expect(HUMAN_BONE_SET.has(bone), `unknown bone ${bone} in ${preset.id}`).toBe(true);
        expect(q).toBeDefined();
        expect(q!).toHaveLength(4);
        expect(q!.every(Number.isFinite), `non-finite quat in ${preset.id}.${bone}`).toBe(true);

        const len = Math.hypot(q![0], q![1], q![2], q![3]);
        expect(Math.abs(len - 1), `non-unit quat in ${preset.id}.${bone}`).toBeLessThan(1e-4);

        // MakeHuman's poses are MPFB's own and are applied unclamped (PosePreset.source)
        if (!preset.source) expect(
          isWithinJointLimits(bone, q!, 0.02),
          `joint limit exceeded in ${preset.id}.${bone}`,
        ).toBe(true);
      }
    }
  });

  it('stores canonical left* finger bones for all handOnly presets and pairs interaction poses', () => {
    for (const hp of HAND_PRESETS) {
      expect(hp.handOnly).toBe(true);
      const keys = Object.keys(hp.pose);
      expect(keys).toHaveLength(15);
      for (const k of keys) {
        expect(LEFT_FINGER_SET.has(k), `non-left-finger bone ${k} in ${hp.id}`).toBe(true);
      }
    }

    const interactions = ALL_POSES.filter((p) => p.category === 'interaction');
    const byPair = new Map<string, number>();
    for (const p of interactions) {
      expect(p.pairId, `missing pairId on ${p.id}`).toBeTruthy();
      byPair.set(p.pairId!, (byPair.get(p.pairId!) ?? 0) + 1);
    }
    expect(byPair.size).toBeGreaterThanOrEqual(6);
    for (const [pairId, count] of byPair) {
      expect(count, `pairId ${pairId} count`).toBe(2);
    }
  });

  it('round-trips mirrorPose(mirrorPose(pose, rootOffset)) cleanly for every preset', () => {
    for (const preset of ALL_POSES) {
      const m1 = mirrorPose(preset.pose, preset.rootOffset);
      const m2 = mirrorPose(m1.pose, m1.rootOffset);

      expect(Object.keys(m2.pose).sort()).toEqual(Object.keys(preset.pose).sort());
      for (const bone of Object.keys(preset.pose) as HumanBone[]) {
        expectSameQuat(m2.pose[bone]!, preset.pose[bone]!, 1e-5);
      }
      expect(m2.rootOffset[0]).toBeCloseTo(preset.rootOffset[0], 6);
      expect(m2.rootOffset[1]).toBeCloseTo(preset.rootOffset[1], 6);
      expect(m2.rootOffset[2]).toBeCloseTo(preset.rootOffset[2], 6);
    }
  });

  it('renders valid SVG thumbnails with zero NaN/Infinity for every preset and supports search', () => {
    for (const preset of ALL_POSES) {
      const svg = renderPoseThumbnailSvg(preset.pose, preset.rootOffset, Boolean(preset.handOnly));
      expect(svg.startsWith('<svg ')).toBe(true);
      expect(svg.endsWith('</svg>')).toBe(true);
      expect(svg).not.toMatch(/NaN|Infinity|undefined/);

      const url1 = getPoseThumbnailUrl(
        preset.id,
        preset.pose,
        preset.rootOffset,
        Boolean(preset.handOnly),
      );
      const url2 = getPoseThumbnailUrl(
        preset.id,
        preset.pose,
        preset.rootOffset,
        Boolean(preset.handOnly),
      );
      expect(url1.startsWith('data:image/svg+xml;utf8,')).toBe(true);
      expect(url1).toBe(url2);
    }

    expect(getPoseById('standing-relaxed')?.name).toBe('Relaxed');
    expect(getPoseById('non-existent')).toBeUndefined();
    expect(searchPoses('sword', 'fighting').length).toBeGreaterThanOrEqual(2);
    expect(searchPoses('', 'hands')).toHaveLength(HAND_PRESETS.length);
  });

  it('keeps body poses at physically sensible floor elevations', () => {
    const AIRBORNE = new Set([
      'action-mid-run-stride',
      'action-long-leap',
      'action-vaulting',
      'action-wall-climb',
      'action-overhead-catch',
      'dynamic-floating-levitate',
      'dynamic-falling-backward',
      'dynamic-swan-dive',
      'dynamic-wall-run',
      'dynamic-backflip-tuck',
      'dynamic-spinning-kick',
      'dynamic-dramatic-leap',
      'dance-joyful-jump',
      'lying-back-float',
    ]);
    const outliers: string[] = [];
    for (const p of BODY_POSES) {
      const fk = evaluateMannequinFk(p.pose, p.rootOffset);
      let minY = Infinity;
      let minBone = '';
      for (const [bone, pos] of Object.entries(fk.positions)) {
        const pad = bone.includes('Toes') ? 0.01 : bone.includes('Foot') ? 0.065 : 0.05;
        if (pos.y - pad < minY) {
          minY = pos.y - pad;
          minBone = bone;
        }
      }
      if (AIRBORNE.has(p.id)) {
        if (minY < 0.15) outliers.push(`${p.id} (airborne): minY=${minY.toFixed(3)} at ${minBone}`);
      } else if (minY < -0.05 || minY > 0.15) {
        outliers.push(`${p.id}: minY=${minY.toFixed(3)} at ${minBone} (hipsY=${fk.positions.hips.y.toFixed(3)})`);
      }
    }
    if (outliers.length > 0) console.log('OUTLIERS:\n' + outliers.join('\n'));
    expect(outliers).toEqual([]);
  });
});
