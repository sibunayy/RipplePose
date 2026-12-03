import type { BodyParams, BodyStyle } from '../doc/types';
import { bodyShapeKey } from '../makehuman/body';

/**
 * The stylisation layer that sits on top of the MakeHuman body: bone proportions only (limbs and
 * torso stretched along their own length, head scaled, whole figure scaled). It never moves a
 * vertex on its own; the skin follows the bones.
 */
export interface Proportions {
  rootScale: number;
  headScale: number;
  limbLength: number;
  torsoLength: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export const STYLE_PRESETS: Record<BodyStyle, Proportions> = {
  realistic: { rootScale: 1, headScale: 1, limbLength: 1, torsoLength: 1 },
  anime: { rootScale: 1, headScale: 1.12, limbLength: 1.06, torsoLength: 0.97 },
  chibi: { rootScale: 1, headScale: 1.65, limbLength: 0.72, torsoLength: 0.8 },
  heroic: { rootScale: 1.06, headScale: 0.9, limbLength: 1.04, torsoLength: 1.04 },
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Style preset blended from realistic by `styleAmount`, then `headSize` (−1 → ×0.85, 0 → ×1,
 * 1 → ×1.25, linear on each side) multiplied in. Height is MakeHuman's own slider now, not a scale.
 */
export function bodyToProportions(b: BodyParams): Proportions {
  const t = clamp(b.styleAmount, 0, 1);
  const base = STYLE_PRESETS.realistic;
  const preset = STYLE_PRESETS[b.style] ?? base;
  const head = clamp(b.headSize, -1, 1);
  const headMul = head < 0 ? lerp(1, 0.85, -head) : lerp(1, 1.25, head);
  return {
    rootScale: lerp(base.rootScale, preset.rootScale, t),
    headScale: lerp(base.headScale, preset.headScale, t) * headMul,
    limbLength: lerp(base.limbLength, preset.limbLength, t),
    torsoLength: lerp(base.torsoLength, preset.torsoLength, t),
  };
}

/** Changes whenever the baked figure would change (MakeHuman shape or proportion layer). */
export function bodyMorphKey(b: BodyParams): string {
  const p = bodyToProportions(b);
  return `${bodyShapeKey(b)}|${p.limbLength},${p.torsoLength},${p.headScale}`;
}
