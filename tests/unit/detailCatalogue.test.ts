import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildDetailGroups, detailKey, detailLabel, detailWrites, toSlider } from '../../src/makehuman/detailCatalogue';
import type { TargetCatalogue } from '../../src/makehuman/modifiers';
import { DETAIL_KEY } from '../../src/doc/schema';

const SAMPLE: TargetCatalogue = {
  nose: {
    categories: [
      { name: 'nose-trans-down-up', has_left_and_right: false, opposites: { 'positive-unsided': 'nose-trans-up', 'negative-unsided': 'nose-trans-down' } },
      { name: 'nose-hump-decr-incr', has_left_and_right: false, opposites: { 'positive-unsided': 'nose-hump-incr', 'negative-unsided': 'nose-hump-decr' } },
    ],
  },
  arms: {
    categories: [
      {
        name: 'upperarm-scale-horiz-decr-incr',
        has_left_and_right: true,
        opposites: {
          'positive-left': 'l-upperarm-scale-horiz-incr',
          'negative-left': 'l-upperarm-scale-horiz-decr',
          'positive-right': 'r-upperarm-scale-horiz-incr',
          'negative-right': 'r-upperarm-scale-horiz-decr',
        },
      },
    ],
  },
  ears: { categories: [{ name: 'ear-lobe', has_left_and_right: true }] },
};

describe('detail catalogue', () => {
  it('labels categories in plain words', () => {
    expect(detailLabel('upperarm-scale-horiz')).toBe('Upper arm width');
    expect(detailLabel('measure-upperarm-circ')).toBe('Upper arm girth (measured)');
    expect(detailLabel('lowerlegs-height')).toBe('Both lower legs height');
  });

  it('follows MPFB ranges: opposed −1…1, simple 0…1', () => {
    const opposed = toSlider('nose', SAMPLE.nose!.categories[1]!);
    expect(opposed).toMatchObject({ min: -1, opposed: true, label: 'Nose hump', ends: ['Less', 'More'] });
    const simple = toSlider('ears', SAMPLE.ears!.categories[0]!);
    expect(simple).toMatchObject({ min: 0, opposed: false, sided: true });
  });

  it('groups sections and sorts by label', () => {
    const groups = buildDetailGroups(SAMPLE);
    const face = groups.find((g) => g.id === 'face')!;
    expect(face.sections.map((s) => s.id)).toEqual(['nose', 'ears']);
    expect(face.sections[0]!.sliders.map((s) => s.label)).toEqual(['Nose hump', 'Nose position']);
    expect(groups.find((g) => g.id === 'head')!.sections).toEqual([]);
  });

  it('mirrors only sided opposed sliders when symmetry is on (_modelsubpanels.py 289-296)', () => {
    const arm = toSlider('arms', SAMPLE.arms!.categories[0]!);
    expect(detailWrites(arm, 'left', 0.4, true)).toEqual([
      ['arms/upperarm-scale-horiz-decr-incr:left', 0.4],
      ['arms/upperarm-scale-horiz-decr-incr:right', 0.4],
    ]);
    expect(detailWrites(arm, 'left', 0.4, false)).toHaveLength(1);
    const lobe = toSlider('ears', SAMPLE.ears!.categories[0]!);
    expect(detailWrites(lobe, 'right', 0.3, true)).toEqual([['ears/ear-lobe:right', 0.3]]);
    expect(detailKey('nose', 'nose-hump-decr-incr')).toBe('nose/nose-hump-decr-incr');
  });

  const pack = process.env.MH_PACK_DIR;
  it.skipIf(!pack)('covers every category of the real target.json with a unique, valid key', () => {
    const cat = JSON.parse(readFileSync(join(pack!, 'target.json'), 'utf8')) as TargetCatalogue;
    const groups = buildDetailGroups(cat);
    const sliders = groups.flatMap((g) => g.sections.flatMap((s) => s.sliders));
    const total = Object.values(cat).reduce((n, s) => n + s.categories.length, 0);
    expect(sliders).toHaveLength(total);
    const measure = groups[0]!;
    expect(measure.id).toBe('measure');
    expect(measure.sections.flatMap((s) => s.sliders)).toHaveLength(20);
    expect(measure.sections.map((s) => s.label)).toEqual(['Torso', 'Neck', 'Arms', 'Legs']);
    for (const sec of groups.flatMap((g) => g.sections)) {
      const labels = sec.sliders.map((s) => s.label);
      expect(new Set(labels).size, sec.id).toBe(labels.length);
    }
    for (const s of sliders) {
      expect(s.label.replace('V-shape', '')).not.toMatch(/[-_]/);
      for (const side of s.sided ? (['left', 'right'] as const) : (['unsided'] as const)) {
        expect(detailKey(s.section, s.name, side)).toMatch(DETAIL_KEY);
      }
    }
  });
});
