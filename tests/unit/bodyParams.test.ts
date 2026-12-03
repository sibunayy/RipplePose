import { describe, it, expect } from 'vitest';
import { bodyMorphKey, bodyToProportions } from '../../src/character/bodyParams';
import { BUTTOCKS_DETAIL, V6_CHILD_AGE, migrateBodyV6 } from '../../src/doc/bodyMigration';
import { createDefaultDoc, DEFAULT_BODY } from '../../src/doc/defaults';
import { parseSceneDoc } from '../../src/doc/schema';
import { characterIn } from '../../src/doc/types';
import type { BodyParams, BodyStyle } from '../../src/doc/types';
import { bodyShapeKey, bodyToInput, parseDetailKey } from '../../src/makehuman/body';
import { defaultMacroInfo } from '../../src/makehuman/macro';

describe('bodyToProportions (the stylisation layer)', () => {
  it('realistic default is all ones', () => {
    expect(bodyToProportions(DEFAULT_BODY)).toEqual({ rootScale: 1, headScale: 1, limbLength: 1, torsoLength: 1 });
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

  it('height is MakeHuman shape, not a root scale; headSize maps to ×0.85…×1.25', () => {
    expect(bodyToProportions({ ...DEFAULT_BODY, height: 1 }).rootScale).toBe(1);
    expect(bodyToProportions({ ...DEFAULT_BODY, height: 0 }).rootScale).toBe(1);
    expect(bodyToProportions({ ...DEFAULT_BODY, headSize: -1 }).headScale).toBeCloseTo(0.85);
    expect(bodyToProportions({ ...DEFAULT_BODY, headSize: 1 }).headScale).toBeCloseTo(1.25);
    const hero = bodyToProportions({ ...DEFAULT_BODY, style: 'heroic', styleAmount: 1, headSize: 1 });
    expect(hero.rootScale).toBeCloseTo(1.06);
    expect(hero.headScale).toBeCloseTo(0.9 * 1.25);
  });
});

describe('body -> MakeHuman engine input', () => {
  it('the default body is MPFB’s default macro body with no details', () => {
    expect(bodyToInput(DEFAULT_BODY)).toEqual({ macro: defaultMacroInfo(), details: [] });
  });

  it('copies every macro slider and keeps race at MPFB’s default', () => {
    const b: BodyParams = { ...DEFAULT_BODY, gender: 0.1, age: 0.2, muscle: 0.3, weight: 0.4, height: 0.6, proportions: 0.7, cupsize: 0.8, firmness: 0.9 };
    const { macro } = bodyToInput(b);
    expect(macro).toEqual({ ...defaultMacroInfo(), gender: 0.1, age: 0.2, muscle: 0.3, weight: 0.4, height: 0.6, proportions: 0.7, cupsize: 0.8, firmness: 0.9 });
  });

  it('turns detail keys into sorted detail values, skipping zeros and bad keys', () => {
    const b: BodyParams = { ...DEFAULT_BODY, details: { 'nose/nose-scale-horiz-decr-incr': 0.4, 'armslegs/r-hand-scale-decr-incr:left': 0, 'buttocks/buttocks-volume-decr-incr': -0.5, 'Bad Key': 1 } };
    expect(bodyToInput(b).details).toEqual([
      { section: 'buttocks', category: 'buttocks-volume-decr-incr', side: 'unsided', value: -0.5 },
      { section: 'nose', category: 'nose-scale-horiz-decr-incr', side: 'unsided', value: 0.4 },
    ]);
    expect(parseDetailKey('eyes/r-eye-size-small-big:right', 1)).toEqual({ section: 'eyes', category: 'r-eye-size-small-big', side: 'right', value: 1 });
    expect(parseDetailKey('no-slash', 1)).toBeNull();
  });

  it('the shape key changes with the MakeHuman shape and not with the style layer', () => {
    const base = bodyShapeKey(DEFAULT_BODY);
    expect(bodyShapeKey({ ...DEFAULT_BODY, cupsize: 0.8 })).not.toBe(base);
    expect(bodyShapeKey({ ...DEFAULT_BODY, details: { [BUTTOCKS_DETAIL]: 0.3 } })).not.toBe(base);
    expect(bodyShapeKey({ ...DEFAULT_BODY, style: 'chibi', styleAmount: 1 })).toBe(base);
  });

  it('bodyMorphKey changes with the shape and with the bone proportions', () => {
    const base = bodyMorphKey(DEFAULT_BODY);
    expect(bodyMorphKey({ ...DEFAULT_BODY, weight: 0.8 })).not.toBe(base);
    expect(bodyMorphKey({ ...DEFAULT_BODY, style: 'chibi', styleAmount: 0.5 })).not.toBe(base);
    expect(bodyMorphKey({ ...DEFAULT_BODY, headSize: 0.5 })).not.toBe(base);
  });
});

describe('schema v6 -> v7 body migration', () => {
  const v6 = { sex: 0.5, age: 0.4, weight: 0, muscle: 0, height: 0, headSize: 0, style: 'realistic', styleAmount: 0 };

  it('the v6 neutral body is MakeHuman’s default body', () => {
    expect(migrateBodyV6(v6)).toEqual({ ...DEFAULT_BODY, details: {} });
  });

  it('maps the slider ends onto the MPFB values the v6 morphs were built from', () => {
    const lo = migrateBodyV6({ ...v6, sex: 0, age: 0, weight: -1, muscle: -1, height: -1, breast: 0, glutes: 0 });
    expect(lo).toMatchObject({ gender: 0, age: V6_CHILD_AGE, weight: 0, muscle: 0, height: 0, cupsize: 0, details: { [BUTTOCKS_DETAIL]: -1 } });
    const hi = migrateBodyV6({ ...v6, sex: 1, age: 1, weight: 1, muscle: 1, height: 1, breast: 1, glutes: 1 });
    expect(hi).toMatchObject({ gender: 1, age: 1, weight: 1, muscle: 1, height: 1, cupsize: 1, details: { [BUTTOCKS_DETAIL]: 1 } });
  });

  it('age is piecewise linear around 25 years (v6 0.4 -> 0.5)', () => {
    expect(migrateBodyV6({ ...v6, age: 0.2 }).age).toBeCloseTo((V6_CHILD_AGE + 0.5) / 2, 10);
    expect(migrateBodyV6({ ...v6, age: 0.7 }).age).toBeCloseTo(0.75, 10);
  });

  it('keeps the style layer and drops gut / bust', () => {
    const m = migrateBodyV6({ ...v6, headSize: 0.3, style: 'anime', styleAmount: 0.6, gut: 0.9, bust: 0.9 });
    expect(m).toMatchObject({ headSize: 0.3, style: 'anime', styleAmount: 0.6 });
    expect(m).not.toHaveProperty('gut');
    expect(m).not.toHaveProperty('bust');
  });

  it('an old v6 save opens with the migrated body', () => {
    const doc = createDefaultDoc();
    const raw = JSON.parse(JSON.stringify(doc));
    raw.schemaVersion = 6;
    characterIn(raw, 'char-1')!.body = { ...v6, sex: 0, weight: 0.5, breast: 0.8, glutes: 0.75, gut: 0.3 } as never;
    const r = parseSceneDoc(raw);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.doc.schemaVersion).toBe(7);
    const b = characterIn(r.doc, 'char-1')!.body;
    expect(b).toEqual({ ...DEFAULT_BODY, gender: 0, weight: 0.75, cupsize: 0.8, details: { [BUTTOCKS_DETAIL]: 0.5 } });
  });
});
