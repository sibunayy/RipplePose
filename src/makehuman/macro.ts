/*
 * Macro target stack: turns the body sliders into the list of (target file, weight) pairs to sum.
 *
 * Port of MPFB 2.0.18 `services/targetservice.py`:
 *   - `_interpolate_macro_components`            lines 896-931
 *   - `calculate_target_stack_from_macro_info_dict` lines 933-1111
 *   - `get_default_macro_info_dict` (race 0.33 each)
 * with the slider ranges in MPFB's `data/targets/macro.json` (copied unchanged to ./macro.json).
 *
 * MPFB is GPL-3.0-or-later, (c) the MakeHuman Community. This file is a port of that code and is
 * distributed under the same licence (see LICENSE). Every quirk below is copied on purpose:
 * strict `>`/`<` against the range ends, tiny gaps between ranges, Python's `round(x, 4)`,
 * the loop order (it decides the order of the stack), and the exclusion rules.
 */
import macroConfig from './macro.json' with { type: 'json' };

export type MacroName = 'gender' | 'age' | 'muscle' | 'weight' | 'proportions' | 'height' | 'cupsize' | 'firmness';

export interface MacroInfo {
  gender: number;
  age: number;
  muscle: number;
  weight: number;
  proportions: number;
  height: number;
  cupsize: number;
  firmness: number;
  race: { asian: number; caucasian: number; african: number };
}

/** MPFB `TargetService.get_default_macro_info_dict`: every slider 0.5, race 0.33 each (not 1/3). */
export function defaultMacroInfo(): MacroInfo {
  return {
    gender: 0.5,
    age: 0.5,
    muscle: 0.5,
    weight: 0.5,
    proportions: 0.5,
    height: 0.5,
    cupsize: 0.5,
    firmness: 0.5,
    race: { asian: 0.33, caucasian: 0.33, african: 0.33 },
  };
}

export type TargetStack = [name: string, weight: number][];
type Component = [name: string, weight: number];

/**
 * Python 3 `round(x, 4)`: the exact binary value is rounded, and an exact tie goes to the even digit.
 * JS `toFixed` rounds exact ties up, so only a true tie needs care. A true tie needs x to be a
 * multiple of 1/32 (the only dyadic fractions of the form odd/20000), which is exactly representable.
 */
export function pyRound4(x: number): number {
  const s = x * 10000;
  const f = Math.floor(s);
  if (s - f === 0.5 && Number.isInteger(x * 32)) {
    return (f % 2 === 0 ? f : f + 1) / 10000;
  }
  return Number(x.toFixed(4));
}

interface MacroPart {
  lowest: number;
  highest: number;
  low: string;
  high: string;
}
const MACRO_PARTS = macroConfig.macrotargets as unknown as Record<MacroName, { parts: MacroPart[] }>;

/** targetservice.py:896-931 */
export function interpolateMacroComponents(macroName: MacroName, value: number): Component[] {
  const components: Component[] = [];
  for (const part of MACRO_PARTS[macroName].parts) {
    const { highest, lowest, low, high } = part;
    const hlrange = highest - lowest;
    if (value > lowest && value < highest) {
      const position = value - lowest;
      const positionPct = position / hlrange;
      const lowweight = pyRound4(1 - positionPct);
      const highweight = pyRound4(positionPct);
      if (low) components.push([low, pyRound4(lowweight)]);
      if (high) components.push([high, pyRound4(highweight)]);
    }
  }
  return components;
}

const MACRO_ORDER: MacroName[] = ['gender', 'age', 'muscle', 'weight', 'proportions', 'height', 'cupsize', 'firmness'];

/** targetservice.py:933-1111. `cutoff` defaults to 0.01 like MPFB. */
export function calculateTargetStack(macro: MacroInfo, cutoff = 0.01): TargetStack {
  const c = {} as Record<MacroName, Component[]>;
  for (const name of MACRO_ORDER) c[name] = interpolateMacroComponents(name, macro[name]);

  const targets: TargetStack = [];

  // race-gender-age (python dict order: asian, caucasian, african)
  for (const race of Object.keys(macro.race) as (keyof MacroInfo['race'])[]) {
    const r = macro.race[race];
    if (r > 0.0001) {
      for (const age of c.age) {
        for (const gender of c.gender) {
          if (gender[0] !== 'universal') {
            const weight = r * gender[1] * age[1];
            if (weight > cutoff) targets.push([`macrodetails/${race}-${gender[0]}-${age[0]}`, weight]);
          }
        }
      }
    }
  }

  // universal-gender-age-muscle-weight
  for (const gender of c.gender)
    for (const age of c.age)
      for (const muscle of c.muscle)
        for (const weight of c.weight) {
          const name = `macrodetails/universal-${gender[0]}-${age[0]}-${muscle[0]}-${weight[0]}`;
          let w = 1.0;
          w = w * gender[1];
          w = w * age[1];
          w = w * muscle[1];
          w = w * weight[1];
          if (w > cutoff) targets.push([name, w]);
        }

  // gender-age-muscle-weight-height
  for (const gender of c.gender)
    for (const age of c.age)
      for (const muscle of c.muscle)
        for (const weight of c.weight)
          for (const height of c.height) {
            const name = `macrodetails/height/${gender[0]}-${age[0]}-${muscle[0]}-${weight[0]}-${height[0]}`;
            let w = 1.0;
            w = w * gender[1];
            w = w * age[1];
            w = w * muscle[1];
            w = w * weight[1];
            w = w * height[1];
            if (w > cutoff) targets.push([name, w]);
          }

  // gender-age-muscle-weight-cupsize-firmness (female only; no gender weight: no male counterparts)
  for (const gender of c.gender) {
    if (gender[0] === 'female') {
      for (const age of c.age)
        for (const muscle of c.muscle)
          for (const weight of c.weight)
            for (const cup of c.cupsize)
              for (const firm of c.firmness) {
                const name = `breast/${gender[0]}-${age[0]}-${muscle[0]}-${weight[0]}-${cup[0]}-${firm[0]}`;
                let w = 1.0;
                w = w * age[1];
                w = w * muscle[1];
                w = w * weight[1];
                w = w * cup[1];
                w = w * firm[1];
                if (w > cutoff) {
                  if (name.includes('averagecup-averagefirmness') || name.includes('_baby_') || name.includes('-baby-')) {
                    // forbidden combination: no such file
                  } else {
                    targets.push([name, w]);
                  }
                }
              }
    }
  }

  // gender-age-muscle-weight-proportions
  for (const gender of c.gender)
    for (const age of c.age)
      for (const muscle of c.muscle)
        for (const weight of c.weight)
          for (const prop of c.proportions) {
            const name = `macrodetails/proportions/${gender[0]}-${age[0]}-${muscle[0]}-${weight[0]}-${prop[0]}`;
            let w = 1.0;
            w = w * gender[1];
            w = w * age[1];
            w = w * muscle[1];
            w = w * weight[1];
            w = w * prop[1];
            if (w > cutoff) {
              if (name.includes('-baby-') || name.includes('_baby_')) {
                // there are no baby proportions targets on disk
              } else {
                targets.push([name, w]);
              }
            }
          }

  return targets;
}
