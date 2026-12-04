/*
 * RipplePose body settings -> MakeHuman engine input.
 * Part of RipplePose, GPL-3.0-or-later (see LICENSE).
 */
import type { BodyParams, CharacterExpression } from '../doc/types';
import type { BodyInput } from './engineCore';
import { defaultMacroInfo } from './macro';
import type { DetailValue, Side } from './modifiers';

/** "<section>/<category>[:left|:right]" -> a detail value. */
export function parseDetailKey(key: string, value: number): DetailValue | null {
  const m = /^([a-z0-9-]+)\/([a-z0-9-]+)(?::(left|right))?$/.exec(key);
  if (!m) return null;
  return { section: m[1]!, category: m[2]!, side: (m[3] as Side | undefined) ?? 'unsided', value };
}

export function bodyToInput(b: BodyParams): BodyInput {
  const macro = defaultMacroInfo(); // race stays at MPFB's default (0.33 each)
  macro.gender = b.gender;
  macro.age = b.age;
  macro.muscle = b.muscle;
  macro.weight = b.weight;
  macro.height = b.height;
  macro.proportions = b.proportions;
  macro.cupsize = b.cupsize;
  macro.firmness = b.firmness;
  const details: DetailValue[] = [];
  for (const k of Object.keys(b.details ?? {}).sort()) {
    const d = parseDetailKey(k, b.details[k]!);
    if (d && d.value !== 0) details.push(d);
  }
  return { macro, details };
}

/** Changes exactly when the engine's output would change. */
export function bodyShapeKey(b: BodyParams): string {
  const i = bodyToInput(b);
  const m = i.macro;
  return [m.gender, m.age, m.muscle, m.weight, m.height, m.proportions, m.cupsize, m.firmness]
    .concat(i.details.flatMap((d) => [d.value]))
    .join(',') + '|' + i.details.map((d) => `${d.section}/${d.category}:${d.side}`).join(',');
}

/** Added to the shape key when an expression changes the face ('' for none). */
export function expressionKey(e: CharacterExpression | undefined): string {
  return e && e.preset !== 'neutral' && e.amount > 0 ? `|face:${e.preset}:${e.amount}` : '';
}
