/*
 * Detail modifiers: one slider value -> the target(s) it drives, on top of the macro stack.
 *
 * Port of MPFB 2.0.18 `ui/model/_modelsubpanels.py`:
 *   - `_set_simple_modifier_value`, lines 236-259: target "<section>/[l-|r-]<name>" at weight = value
 *   - `_set_opposed_modifier_value`, lines 283-322: value > 0 drives the "positive-<side>" target at
 *     weight value, value < 0 drives "negative-<side>" at weight |value|, the other side is 0
 * with the categories of MPFB's `data/targets/target.json`. MPFB's symmetry toggle only decides
 * which sides the UI writes; here every side is stored as its own value.
 *
 * MPFB is GPL-3.0-or-later, (c) the MakeHuman Community; this port is distributed under the same
 * licence (see LICENSE).
 *
 * Phase 2 uses this for one modifier (buttocks volume, for old saves' Glutes slider); Phase 3
 * builds the full detail panel on it.
 */
import type { TargetStack } from './macro';

export type Side = 'unsided' | 'left' | 'right';

export interface ModifierCategory {
  name: string;
  has_left_and_right: boolean;
  opposites?: Record<string, string>;
}
/** target.json: section -> { categories } */
export type TargetCatalogue = Record<string, { categories: ModifierCategory[] }>;

/** A stored detail value: key "<section>/<category name>" plus an optional side. */
export interface DetailValue {
  section: string;
  category: string;
  side?: Side;
  value: number;
}

/** The (target, weight) pairs one modifier value contributes; empty when it contributes nothing. */
export function modifierTargets(section: string, category: ModifierCategory, value: number, side: Side = 'unsided'): TargetStack {
  if (category.opposites) {
    const positive = category.opposites[`positive-${side}`];
    const negative = category.opposites[`negative-${side}`];
    if (value > 0 && positive) return [[`${section}/${positive}`, value]];
    if (value < 0 && negative) return [[`${section}/${negative}`, Math.abs(value)]];
    return [];
  }
  let name = category.name;
  if (side === 'right') name = 'r-' + name;
  if (side === 'left') name = 'l-' + name;
  return value !== 0 ? [[`${section}/${name}`, value]] : [];
}

export function findCategory(cat: TargetCatalogue, section: string, name: string): ModifierCategory | undefined {
  return cat[section]?.categories.find((c) => c.name === name);
}

/** Targets for every stored detail value; unknown modifiers are reported, never guessed. */
export function detailTargetStack(cat: TargetCatalogue, details: readonly DetailValue[]): TargetStack {
  const out: TargetStack = [];
  for (const d of details) {
    const c = findCategory(cat, d.section, d.category);
    if (!c) throw new Error(`unknown MakeHuman modifier ${d.section}/${d.category}`);
    out.push(...modifierTargets(d.section, c, d.value, d.side ?? 'unsided'));
  }
  return out;
}
