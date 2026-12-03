import { describe, it, expect } from 'vitest';
import {
  MORPH_NAMES,
  bodyMorphKey,
  bodyToMorphWeights,
  bodyToProportions,
  bodyToSculptParams,
} from '../../src/character/bodyParams';
import { breastDisplacement, gutDisplacement, type BodySculptAnchors } from '../../src/character/applyBody';
import { createDefaultDoc, DEFAULT_BODY } from '../../src/doc/defaults';
import { parseSceneDoc } from '../../src/doc/schema';
import { characterIn } from '../../src/doc/types';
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

describe('breast & gut sculpt displacements', () => {
  // Verified mannequin bone Y/Z (metres): spine_01 0.9535, chest 1.0198, upperChest 1.0948, neck 1.4137.
  const ANCHORS: BodySculptAnchors = {
    chestZ: 0,
    gutY: 0.9535 + 0.45 * (1.0948 - 0.9535), // ≈ 1.017
    upperChestY: 1.0948,
    upperChestZ: 0,
    neckY: 1.4137,
  };

  it('breast only moves anterior upper-chest vertices (y ∈ [1.15, 1.31]), never belly or back', () => {
    // On the mound centre: pushes forward (+Z), slightly outward (+X) and rounded down (−Y).
    const [dx, dy, dz] = breastDisplacement(0.092, 1.211, 0.146, ANCHORS, 1);
    expect(dz).toBeGreaterThan(0);
    expect(dx).toBeGreaterThan(0);
    expect(dy).toBeLessThan(0);
    // Symmetric left breast mound mirrors X while keeping Y and Z identical.
    const [dxL, dyL, dzL] = breastDisplacement(-0.092, 1.211, 0.146, ANCHORS, 1);
    expect(dxL).toBeCloseTo(-dx, 10);
    expect(dyL).toBeCloseTo(dy, 10);
    expect(dzL).toBeCloseTo(dz, 10);
    // Belly (y < 1.08), lower chest, upper clavicle (y >= 1.32), and the back (z < 0) are untouched.
    expect(breastDisplacement(0.092, 1.08, 0.146, ANCHORS, 1)).toEqual([0, 0, 0]);
    expect(breastDisplacement(0.092, 1.05, 0.146, ANCHORS, 1)).toEqual([0, 0, 0]);
    expect(breastDisplacement(0.092, 0.9, 0.146, ANCHORS, 1)).toEqual([0, 0, 0]);
    expect(breastDisplacement(0.092, 1.32, 0.146, ANCHORS, 1)).toEqual([0, 0, 0]);
    expect(breastDisplacement(0.092, 1.21, -0.1, ANCHORS, 1)).toEqual([0, 0, 0]);
    // Neutral (0.5) is a no-op.
    expect(breastDisplacement(0.092, 1.211, 0.146, ANCHORS, 0)).toEqual([0, 0, 0]);
  });

  it('gut only moves anterior belly vertices (y ∈ [0.90, 1.12]), never chest, lower belly or back', () => {
    const [dx, dy, dz] = gutDisplacement(0, 1.01, 0.134, ANCHORS, 1);
    expect(dz).toBeGreaterThan(0);
    expect(dx).toBe(0);
    expect(dy).toBeLessThan(0); // slight downward droop at full
    // Flat (< 0.5) tucks smoothly inward without drooping.
    const [dxTuck, dyTuck, dzTuck] = gutDisplacement(0, 1.01, 0.134, ANCHORS, -1);
    expect(dxTuck).toBe(0);
    expect(dyTuck).toBe(0);
    expect(dzTuck).toBeLessThan(0);
    // Chest (y >= 1.13), lower belly (y <= 0.89) and the back (z < 0) are untouched.
    expect(gutDisplacement(0, 1.13, 0.134, ANCHORS, 1)).toEqual([0, 0, 0]);
    expect(gutDisplacement(0, 1.25, 0.134, ANCHORS, 1)).toEqual([0, 0, 0]);
    expect(gutDisplacement(0, 0.89, 0.134, ANCHORS, 1)).toEqual([0, 0, 0]);
    expect(gutDisplacement(0, 0.8, 0.134, ANCHORS, 1)).toEqual([0, 0, 0]);
    expect(gutDisplacement(0, 1.01, -0.1, ANCHORS, 1)).toEqual([0, 0, 0]);
    // Neutral (0.5) is a no-op.
    expect(gutDisplacement(0, 1.01, 0.134, ANCHORS, 0)).toEqual([0, 0, 0]);
  });

  it('legacy `bust` no longer drives the retired gut sculpt: gut loads neutral, `breast` defaults to neutral', () => {
    const doc = createDefaultDoc();
    const char = characterIn(doc, 'char-1')!;
    // An old v6 save: `bust` present, no `breast`/`gut`.
    char.body = {
      sex: 0.5,
      age: 0.4,
      weight: 0,
      muscle: 0,
      height: 0,
      headSize: 0,
      style: 'realistic',
      styleAmount: 0,
      bust: 0.8,
    };
    const r = parseSceneDoc(JSON.parse(JSON.stringify(doc)));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const b = characterIn(r.doc, 'char-1')!.body;
    expect(b.gut).toBe(0.5); // retired slider: always neutral
    expect(b.breast).toBe(0.5); // default when missing
    expect(b.bust).toBeUndefined(); // deprecated field is not written back
  });

  it('an explicit saved `gut` is ignored (the Gut slider is retired)', () => {
    const doc = createDefaultDoc();
    const char = characterIn(doc, 'char-1')!;
    char.body = {
      sex: 0.5,
      age: 0.4,
      weight: 0,
      muscle: 0,
      height: 0,
      headSize: 0,
      style: 'realistic',
      styleAmount: 0,
      gut: 0.3,
      bust: 0.9,
    };
    const r = parseSceneDoc(JSON.parse(JSON.stringify(doc)));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(characterIn(r.doc, 'char-1')!.body.gut).toBe(0.5);
  });
});
