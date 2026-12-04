/*
 * Facial expressions: MakeHuman's 52 ARKit face units ("Faceunits 01", CC0) as targets on top of the
 * body. Ported from MPFB 2 (GPL-3.0-or-later), © MakeHuman Community:
 *   src/mpfb/services/faceservice.py (lines 59-112: ARKIT_FACEUNITS; 504-543: set_expression —
 *   one shape key per face unit, value = weight; 788-848: aggregate_expression_stack — rows
 *   summed as value × row weight per unit, then each unit clamped to [0, 1], units ≤ 0 dropped).
 * A face unit is an ordinary MakeHuman target (TargetService.load_target, targetservice.py
 * 778-836), so the engine applies it like any other: vertex += weight × delta.
 *
 * MPFB ships no expressions (data/expressions/README.md: "intentionally empty"), so the presets
 * below are RipplePose's own data, chosen from the face units by hand (see docs/makehuman-port.md
 * §15) — the owner agreed to authored presets when MakeHuman supplies none.
 *
 * RipplePose is free software: you can redistribute it and/or modify it under the terms of the
 * GNU General Public License as published by the Free Software Foundation, either version 3 of the
 * License, or (at your option) any later version. It is distributed WITHOUT ANY WARRANTY; see the
 * LICENSE file.
 */
import type { ExpressionId } from '../doc/types';
import type { TargetStack } from './macro';

/** faceservice.py 59-112, same order. */
export const ARKIT_FACEUNITS = [
  'browDownLeft', 'browDownRight', 'browInnerUp', 'browOuterUpLeft', 'browOuterUpRight',
  'cheekPuff', 'cheekSquintLeft', 'cheekSquintRight',
  'eyeBlinkLeft', 'eyeBlinkRight', 'eyeLookDownLeft', 'eyeLookDownRight', 'eyeLookInLeft', 'eyeLookInRight',
  'eyeLookOutLeft', 'eyeLookOutRight', 'eyeLookUpLeft', 'eyeLookUpRight', 'eyeSquintLeft', 'eyeSquintRight',
  'eyeWideLeft', 'eyeWideRight',
  'jawForward', 'jawLeft', 'jawOpen', 'jawRight',
  'mouthClose', 'mouthDimpleLeft', 'mouthDimpleRight', 'mouthFrownLeft', 'mouthFrownRight', 'mouthFunnel',
  'mouthLeft', 'mouthLowerDownLeft', 'mouthLowerDownRight', 'mouthPressLeft', 'mouthPressRight', 'mouthPucker',
  'mouthRight', 'mouthRollLower', 'mouthRollUpper', 'mouthShrugLower', 'mouthShrugUpper', 'mouthSmileLeft',
  'mouthSmileRight', 'mouthStretchLeft', 'mouthStretchRight', 'mouthUpperUpLeft', 'mouthUpperUpRight',
  'noseSneerLeft', 'noseSneerRight', 'tongueOut',
] as const;
export type FaceUnit = (typeof ARKIT_FACEUNITS)[number];
export type Expression = Partial<Record<FaceUnit, number>>;
const KNOWN = new Set<string>(ARKIT_FACEUNITS);

/**
 * aggregate_expression_stack (faceservice.py 788-848): per face unit, Σ value × row weight over
 * the rows, clamped to [0, 1]; units that end ≤ 0 are left out, unknown names are skipped.
 */
export function aggregateExpressions(rows: readonly { expression: Readonly<Record<string, number>>; weight: number }[]): Expression {
  const sum = new Map<string, number>();
  for (const row of rows) {
    for (const [unit, value] of Object.entries(row.expression)) {
      if (!KNOWN.has(unit)) continue;
      sum.set(unit, (sum.get(unit) ?? 0) + value * row.weight);
    }
  }
  const out: Expression = {};
  for (const [unit, value] of sum) {
    if (value <= 0) continue;
    out[unit as FaceUnit] = value > 1 ? 1 : value;
  }
  return out;
}

/** Engine target name of a face unit (the pack stores them under targets/faceunits/). */
export const faceUnitTarget = (unit: FaceUnit): string => `faceunits/${unit}`;

/** The face units as engine targets (set_expression: one target per unit at its weight). */
export function expressionTargetStack(e: Expression): TargetStack {
  const out: TargetStack = [];
  for (const unit of ARKIT_FACEUNITS) {
    const w = e[unit];
    if (w) out.push([faceUnitTarget(unit), w]);
  }
  return out;
}

/** RipplePose's own presets (not MakeHuman data; see the header). */
export const EXPRESSION_PRESETS = {
  neutral: {},
  smile: {
    mouthSmileLeft: 0.8, mouthSmileRight: 0.8,
    cheekSquintLeft: 0.4, cheekSquintRight: 0.4,
    eyeSquintLeft: 0.25, eyeSquintRight: 0.25,
    mouthDimpleLeft: 0.2, mouthDimpleRight: 0.2,
  },
  frown: {
    browDownLeft: 0.6, browDownRight: 0.6,
    mouthFrownLeft: 0.7, mouthFrownRight: 0.7,
    mouthPressLeft: 0.3, mouthPressRight: 0.3,
    mouthShrugLower: 0.3,
  },
  surprised: {
    browInnerUp: 0.8, browOuterUpLeft: 0.7, browOuterUpRight: 0.7,
    eyeWideLeft: 0.7, eyeWideRight: 0.7,
    jawOpen: 0.45, mouthFunnel: 0.2,
  },
  eyesClosed: { eyeBlinkLeft: 1, eyeBlinkRight: 1 },
} as const satisfies Record<ExpressionId, Expression>;
export type ExpressionPreset = ExpressionId;
export const EXPRESSION_PRESET_IDS = Object.keys(EXPRESSION_PRESETS) as ExpressionPreset[];

/** A character's face setting -> face units (the preset at `amount`, one aggregate row). */
export function expressionFor(preset: ExpressionPreset | undefined, amount = 1): Expression {
  if (!preset || preset === 'neutral' || !(amount > 0)) return {};
  return aggregateExpressions([{ expression: EXPRESSION_PRESETS[preset], weight: amount }]);
}
