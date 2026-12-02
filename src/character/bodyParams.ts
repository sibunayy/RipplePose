import type { BodyParams, BodyStyle } from '../doc/types';

/** Morph targets in the mannequin asset, in GLB order (see mannequin.rig.json). */
export const MORPH_NAMES = [
  'female',
  'male',
  'child',
  'elderly',
  'weightMin',
  'weightMax',
  'muscleMin',
  'muscleMax',
] as const;

export type MorphName = (typeof MORPH_NAMES)[number];

export interface Proportions {
  rootScale: number;
  headScale: number;
  limbLength: number;
  torsoLength: number;
}

const clamp01 = (v: number) => (v <= 0 ? 0 : v >= 1 ? 1 : v);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Neutral adult age on the 0…1 slider (25 years). */
const ADULT_AGE = 0.4;

/** Piecewise-linear slider → morph weights; every weight is in [0, 1]. */
export function bodyToMorphWeights(b: BodyParams): Record<MorphName, number> {
  const sex = clamp(b.sex, 0, 1);
  const age = clamp(b.age, 0, 1);
  return {
    female: clamp01((0.5 - sex) / 0.5),
    male: clamp01((sex - 0.5) / 0.5),
    child: clamp01((ADULT_AGE - age) / ADULT_AGE),
    elderly: clamp01((age - ADULT_AGE) / (1 - ADULT_AGE)),
    weightMin: clamp01(-b.weight),
    weightMax: clamp01(b.weight),
    muscleMin: clamp01(-b.muscle),
    muscleMax: clamp01(b.muscle),
  };
}

export const STYLE_PRESETS: Record<BodyStyle, Proportions> = {
  realistic: { rootScale: 1, headScale: 1, limbLength: 1, torsoLength: 1 },
  anime: { rootScale: 1, headScale: 1.12, limbLength: 1.06, torsoLength: 0.97 },
  chibi: { rootScale: 1, headScale: 1.65, limbLength: 0.72, torsoLength: 0.8 },
  heroic: { rootScale: 1.06, headScale: 0.9, limbLength: 1.04, torsoLength: 1.04 },
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Style preset blended from realistic by `styleAmount`, then `height` (±15% on the root) and
 * `headSize` (−1 → ×0.85, 0 → ×1, 1 → ×1.25, linear on each side) are multiplied in.
 */
export function bodyToProportions(b: BodyParams): Proportions {
  const t = clamp(b.styleAmount, 0, 1);
  const base = STYLE_PRESETS.realistic;
  const preset = STYLE_PRESETS[b.style] ?? base;
  const height = clamp(b.height, -1, 1);
  const head = clamp(b.headSize, -1, 1);
  const headMul = head < 0 ? lerp(1, 0.85, -head) : lerp(1, 1.25, head);
  return {
    rootScale: lerp(base.rootScale, preset.rootScale, t) * (1 + 0.15 * height),
    headScale: lerp(base.headScale, preset.headScale, t) * headMul,
    limbLength: lerp(base.limbLength, preset.limbLength, t),
    torsoLength: lerp(base.torsoLength, preset.torsoLength, t),
  };
}

export interface SculptParams {
  /** -1 (smaller) … 0 (neutral) … +1 (larger) */
  bust: number;
  /** -1 (smaller) … 0 (neutral) … +1 (larger) */
  glutes: number;
  /** 0…1 spherical chibi head blend */
  chibiHead: number;
}

export function bodyToSculptParams(b: BodyParams): SculptParams {
  const bust01 = clamp(b.bust ?? 0.5, 0, 1);
  const glutes01 = clamp(b.glutes ?? 0.5, 0, 1);
  const chibiHead = b.style === 'chibi' ? clamp(b.styleAmount, 0, 1) : 0;
  return {
    bust: (bust01 - 0.5) * 2,
    glutes: (glutes01 - 0.5) * 2,
    chibiHead,
  };
}

export function bodyMorphKey(b: BodyParams): string {
  const weights = bodyToMorphWeights(b);
  const p = bodyToProportions(b);
  const s = bodyToSculptParams(b);
  let key = `${p.limbLength},${p.torsoLength},${p.headScale},${s.bust},${s.glutes},${s.chibiHead}`;
  for (const m of MORPH_NAMES) key += `,${weights[m]}`;
  return key;
}
