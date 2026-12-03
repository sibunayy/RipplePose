/*
 * Schema v6 -> v7: the body sliders become MakeHuman's own macro sliders (MakeHuman port, Phase 2).
 *
 * The v6 mannequin was itself built from MPFB (scripts/assets/build_mannequin.py, retired in
 * Phase 2; see git history): its "female" and
 * "male" morphs were MPFB gender 0 and 1, "child" was MPFB age 0.1313, "elderly" age 1.0, and the
 * weight / muscle morphs MPFB weight / muscle 0 and 1, each blended linearly from the neutral
 * body (every macro 0.5). So a v6 value maps to the MPFB value its morph blend was built from:
 *
 *   sex 0…1            -> gender 0…1 (same direction: 0 female, 1 male)
 *   age 0…0.4 (25 y)   -> 0.1313…0.5 (25 years stays 25 years)
 *   age 0.4…1          -> 0.5…1.0
 *   weight, muscle −1…1 -> 0…1
 *   height −1…1 (±15% scale) -> 0…1 (MakeHuman height; no longer a plain scale)
 *   breast 0…1         -> cupsize 0…1 (0.5 stays neutral)
 *   gut                -> dropped (already retired in Phase 1)
 *   glutes 0…1         -> MakeHuman "buttocks/buttocks-volume-decr-incr" detail, −1…1 (0.5 -> 0)
 *   headSize, style, styleAmount: unchanged (the stylisation layer)
 *
 * The v6 morphs were linear blends of whole bodies, MakeHuman's macros are not, so in-between
 * values look close to before rather than identical; the ends and the neutral body match.
 *
 * Part of RipplePose, GPL-3.0-or-later.
 */

/** MPFB age of the v6 "child" morph (build_mannequin.py MORPHS). */
export const V6_CHILD_AGE = 0.1313;
/** v6 age slider value of a 25-year-old (bodyParams.ts ADULT_AGE). */
export const V6_ADULT_AGE = 0.4;
export const BUTTOCKS_DETAIL = 'buttocks/buttocks-volume-decr-incr';

const num = (v: unknown, lo: number, hi: number, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;

/** One v6 body object (raw JSON) -> the v7 shape. Missing values take v6's defaults first. */
export function migrateBodyV6(raw: unknown): Record<string, unknown> {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const sex = num(b.sex, 0, 1, 0.5);
  const age = num(b.age, 0, 1, V6_ADULT_AGE);
  const weight = num(b.weight, -1, 1, 0);
  const muscle = num(b.muscle, -1, 1, 0);
  const height = num(b.height, -1, 1, 0);
  const breast = num(b.breast, 0, 1, 0.5);
  const glutes = num(b.glutes, 0, 1, 0.5);
  const mhAge =
    age <= V6_ADULT_AGE
      ? V6_CHILD_AGE + (0.5 - V6_CHILD_AGE) * (age / V6_ADULT_AGE)
      : 0.5 + 0.5 * ((age - V6_ADULT_AGE) / (1 - V6_ADULT_AGE));
  const details: Record<string, number> = {};
  const buttocks = (glutes - 0.5) * 2;
  if (buttocks !== 0) details[BUTTOCKS_DETAIL] = buttocks;
  return {
    gender: sex,
    age: mhAge,
    muscle: (muscle + 1) / 2,
    weight: (weight + 1) / 2,
    height: (height + 1) / 2,
    proportions: 0.5,
    cupsize: breast,
    firmness: 0.5,
    details,
    headSize: b.headSize,
    style: b.style,
    styleAmount: b.styleAmount,
  };
}
