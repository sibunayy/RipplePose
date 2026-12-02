import { describe, it, expect } from 'vitest';
import {
  MORPH_NAMES,
  bodyMorphKey,
  bodyToMorphWeights,
  bodyToProportions,
  bodyToSculptParams,
} from '../../src/character/bodyParams';
import { DEFAULT_BODY } from '../../src/doc/defaults';
import type { BodyParams, BodyStyle } from '../../src/doc/types';

describe('bodyToMorphWeights', () => {
  it('neutral body gives zero morph weights', () => {
    const w = bodyToMorphWeights(DEFAULT_BODY);
    for (const m of MORPH_NAMES) expect(w[m]).toBe(0);
  });

  it('sex 0 gives female 1 male 0', () => {
    const w = bodyToMorphWeights({ ...DEFAULT_BODY, sex: 0 });
    expect(w.female).toBe(1);
    expect(w.male).toBe(0);
    const m = bodyToMorphWeights({ ...DEFAULT_BODY, sex: 1 });
    expect(m.male).toBe(1);
    expect(m.female).toBe(0);
  });

  it('age maps 0 to child, 0.4 to neutral and 1 to elderly', () => {
    expect(bodyToMorphWeights({ ...DEFAULT_BODY, age: 0 }).child).toBe(1);
    expect(bodyToMorphWeights({ ...DEFAULT_BODY, age: 0.2 }).child).toBeCloseTo(0.5);
    expect(bodyToMorphWeights({ ...DEFAULT_BODY, age: 1 }).elderly).toBe(1);
    expect(bodyToMorphWeights({ ...DEFAULT_BODY, age: 0.7 }).elderly).toBeCloseTo(0.5);
  });

  it('weight and muscle map to their Min/Max pair', () => {
    const w = bodyToMorphWeights({ ...DEFAULT_BODY, weight: -1, muscle: 0.5 });
    expect(w.weightMin).toBe(1);
    expect(w.weightMax).toBe(0);
    expect(w.muscleMax).toBe(0.5);
    expect(w.muscleMin).toBe(0);
  });

  it('weights stay in [0,1] for random params', () => {
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let i = 0; i < 200; i++) {
      // Deliberately exceed the documented ranges to check clamping.
      const b: BodyParams = {
        sex: rnd() * 1.4 - 0.2,
        age: rnd() * 1.4 - 0.2,
        weight: rnd() * 2.8 - 1.4,
        muscle: rnd() * 2.8 - 1.4,
        height: rnd() * 2 - 1,
        headSize: rnd() * 2 - 1,
        style: 'realistic',
        styleAmount: rnd(),
      };
      const w = bodyToMorphWeights(b);
      for (const m of MORPH_NAMES) {
        expect(w[m]).toBeGreaterThanOrEqual(0);
        expect(w[m]).toBeLessThanOrEqual(1);
      }
      expect(w.female * w.male).toBe(0);
      expect(w.child * w.elderly).toBe(0);
    }
  });
});

describe('bodyToProportions', () => {
  it('realistic default is all ones', () => {
    expect(bodyToProportions(DEFAULT_BODY)).toEqual({
      rootScale: 1,
      headScale: 1,
      limbLength: 1,
      torsoLength: 1,
    });
  });

  it('chibi full gives headScale 1.65', () => {
    const p = bodyToProportions({ ...DEFAULT_BODY, style: 'chibi', styleAmount: 1 });
    expect(p.headScale).toBeCloseTo(1.65, 10);
    expect(p.limbLength).toBeCloseTo(0.72, 10);
    expect(p.torsoLength).toBeCloseTo(0.8, 10);
  });

  it('presets blend by styleAmount', () => {
    const expected: Record<BodyStyle, [number, number, number, number]> = {
      realistic: [1, 1, 1, 1],
      anime: [1, 1.12, 1.06, 0.97],
      chibi: [1, 1.65, 0.72, 0.8],
      heroic: [1.06, 0.9, 1.04, 1.04],
    };
    for (const style of Object.keys(expected) as BodyStyle[]) {
      const p = bodyToProportions({ ...DEFAULT_BODY, style, styleAmount: 0.5 });
      const e = expected[style].map((v) => 1 + (v - 1) * 0.5);
      expect([p.rootScale, p.headScale, p.limbLength, p.torsoLength].map((v) => +v.toFixed(10))).toEqual(
        e.map((v) => +v.toFixed(10)),
      );
    }
  });

  it('height scales the root ±15% and headSize maps to ×0.85…×1.25', () => {
    expect(bodyToProportions({ ...DEFAULT_BODY, height: 1 }).rootScale).toBeCloseTo(1.15);
    expect(bodyToProportions({ ...DEFAULT_BODY, height: -1 }).rootScale).toBeCloseTo(0.85);
    expect(bodyToProportions({ ...DEFAULT_BODY, headSize: -1 }).headScale).toBeCloseTo(0.85);
    expect(bodyToProportions({ ...DEFAULT_BODY, headSize: 1 }).headScale).toBeCloseTo(1.25);
    const hero = bodyToProportions({ ...DEFAULT_BODY, style: 'heroic', styleAmount: 1, height: 1, headSize: 1 });
    expect(hero.rootScale).toBeCloseTo(1.06 * 1.15);
    expect(hero.headScale).toBeCloseTo(0.9 * 1.25);
  });
});

describe('bodyToSculptParams & bodyMorphKey', () => {
  it('defaults bust and glutes to neutral 0 and chibiHead to 0', () => {
    expect(bodyToSculptParams(DEFAULT_BODY)).toEqual({
      bust: 0,
      glutes: 0,
      chibiHead: 0,
    });
  });

  it('maps bust and glutes from [0,1] to [-1,1] with clamping', () => {
    expect(bodyToSculptParams({ ...DEFAULT_BODY, bust: 1, glutes: 0 })).toEqual({
      bust: 1,
      glutes: -1,
      chibiHead: 0,
    });
    expect(bodyToSculptParams({ ...DEFAULT_BODY, bust: 2, glutes: -1 })).toEqual({
      bust: 1,
      glutes: -1,
      chibiHead: 0,
    });
  });

  it('activates chibiHead only when style is chibi', () => {
    expect(bodyToSculptParams({ ...DEFAULT_BODY, style: 'anime', styleAmount: 1 }).chibiHead).toBe(0);
    expect(bodyToSculptParams({ ...DEFAULT_BODY, style: 'chibi', styleAmount: 0.75 }).chibiHead).toBe(0.75);
  });

  it('bodyMorphKey changes when bust, glutes, style, or styleAmount change', () => {
    const base = bodyMorphKey(DEFAULT_BODY);
    expect(bodyMorphKey({ ...DEFAULT_BODY, bust: 0.8 })).not.toBe(base);
    expect(bodyMorphKey({ ...DEFAULT_BODY, glutes: 0.2 })).not.toBe(base);
    expect(bodyMorphKey({ ...DEFAULT_BODY, style: 'chibi', styleAmount: 0.5 })).not.toBe(base);
  });
});
