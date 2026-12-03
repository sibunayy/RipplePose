/*
 * The detail sliders as the UI shows them: MPFB's `target.json` sections and categories (the same
 * data its Model panel draws, `ui/model/_modelsubpanels.py` 225-234 and 380-414) with readable
 * names. Ranges follow MPFB: a category with opposite targets runs −1…1, a single target 0…1
 * (`_modelsubpanels.py` 392-394). A sided category has a left and a right value and no unsided one
 * (lines 35-43, 86-90).
 *
 * The readable names are RipplePose's wording; MPFB shows the raw names.
 * Part of RipplePose, GPL-3.0-or-later (see LICENSE).
 */
import type { ModifierCategory, Side, TargetCatalogue } from './modifiers';

export interface DetailSlider {
  section: string;
  /** MPFB category name, e.g. "upperarm-scale-horiz-decr-incr" */
  name: string;
  label: string;
  min: number;
  sided: boolean;
  /** opposite targets (−1…1) */
  opposed: boolean;
  ends: [string, string];
}

export interface DetailGroup {
  id: string;
  label: string;
  sections: { id: string; label: string; sliders: DetailSlider[] }[];
}

/**
 * MPFB's measurement sliders (`measure-*`, spread over its arms, feet, hands, legs, neck and torso
 * sections; its own "measure" section is empty) gathered into one Measure group, like MakeHuman's
 * Measure tab. All of them shape both sides at once.
 */
const MEASURE: Record<string, [part: string, label: string]> = {
  'measure-bust-circ-decr-incr': ['torso', 'Bust'],
  'measure-underbust-circ-decr-incr': ['torso', 'Underbust'],
  'measure-waist-circ-decr-incr': ['torso', 'Waist'],
  'measure-hips-circ-decr-incr': ['torso', 'Hips'],
  'measure-shoulder-dist-decr-incr': ['torso', 'Shoulder width'],
  'measure-frontchest-dist-decr-incr': ['torso', 'Front chest width'],
  'measure-napetowaist-dist-decr-incr': ['torso', 'Nape to waist'],
  'measure-waisttohip-dist-decr-incr': ['torso', 'Waist to hip'],
  'measure-neck-circ-decr-incr': ['neck', 'Neck girth'],
  'measure-neck-height-decr-incr': ['neck', 'Neck length'],
  'measure-upperarm-length-decr-incr': ['arms', 'Upper arm length'],
  'measure-lowerarm-length-decr-incr': ['arms', 'Forearm length'],
  'measure-upperarm-circ-decr-incr': ['arms', 'Upper arm girth'],
  'measure-wrist-circ-decr-incr': ['arms', 'Wrist girth'],
  'measure-upperleg-height-decr-incr': ['legs', 'Thigh length'],
  'measure-lowerleg-height-decr-incr': ['legs', 'Lower leg length'],
  'measure-thigh-circ-decr-incr': ['legs', 'Thigh girth'],
  'measure-knee-circ-decr-incr': ['legs', 'Knee girth'],
  'measure-calf-circ-decr-incr': ['legs', 'Calf girth'],
  'measure-ankle-circ-decr-incr': ['legs', 'Ankle girth'],
};
const MEASURE_PARTS: [string, string][] = [
  ['torso', 'Torso'],
  ['neck', 'Neck'],
  ['arms', 'Arms'],
  ['legs', 'Legs'],
];

/** RipplePose's grouping of MPFB's sections for a small screen (MPFB lists them alphabetically). */
const GROUPS: { id: string; label: string; sections: [string, string][] }[] = [
  {
    id: 'face',
    label: 'Face',
    sections: [
      ['forehead', 'Forehead'],
      ['eyebrows', 'Eyebrows'],
      ['eyes', 'Eyes'],
      ['nose', 'Nose'],
      ['cheek', 'Cheeks'],
      ['mouth', 'Mouth'],
      ['chin', 'Chin & jaw'],
      ['ears', 'Ears'],
    ],
  },
  { id: 'head', label: 'Head & neck', sections: [['head', 'Head'], ['neck', 'Neck']] },
  {
    id: 'torso',
    label: 'Torso',
    sections: [
      ['torso', 'Torso'],
      ['breast', 'Chest'],
      ['stomach', 'Stomach'],
      ['hip', 'Hips'],
      ['buttocks', 'Buttocks'],
      ['pelvis', 'Pelvis'],
      ['genitals', 'Genitals'],
    ],
  },
  {
    id: 'limbs',
    label: 'Arms & legs',
    sections: [
      ['arms', 'Arms'],
      ['hands', 'Hands'],
      ['legs', 'Legs'],
      ['feet', 'Feet'],
    ],
  },
  { id: 'asym', label: 'Asymmetry', sections: [['asym', 'Asymmetry']] },
];

const WORDS: Record<string, string> = {
  trans: 'position',
  scale: 'size',
  horiz: 'width',
  vert: 'height',
  circ: 'girth',
  dist: 'distance',
  upperarm: 'upper arm',
  lowerarm: 'forearm',
  upperleg: 'thigh',
  upperlegs: 'both thighs',
  lowerleg: 'lower leg',
  lowerlegs: 'both lower legs',
  napetowaist: 'nape to waist',
  waisttohip: 'waist to hip',
  frontchest: 'front chest',
  underbust: 'underbust',
  cupidsbow: "cupid's bow",
  eyefold: 'eyelid fold',
  septumangle: 'septum angle',
  vshape: 'V-shape',
  invertedtriangular: 'inverted triangle',
  triangular: 'triangle',
  rectangular: 'rectangle',
  lowerlip: 'lower lip',
  upperlip: 'upper lip',
  ext: 'corners',
  brown: 'brow', // MPFB's own spelling of the asymmetry targets
  asymm: '',
  asym: '',
  rot: 'tilt',
  prominent: 'prominence',
  dorsi: 'back (lats)',
  pectoral: 'chest',
  temple: 'temples',
  bulge: 'bulge',
};

const ENDS: Record<string, [string, string]> = {
  'decr-incr': ['Less', 'More'],
  'down-up': ['Down', 'Up'],
  'in-out': ['In', 'Out'],
  'backward-forward': ['Back', 'Forward'],
  'concave-convex': ['Concave', 'Convex'],
  'compress-uncompress': ['Compressed', 'Uncompressed'],
  'square-round': ['Square', 'Round'],
  'pointed-triangle': ['Pointed', 'Triangle'],
  'l-r': ['Left', 'Right'],
};

/** The two end words of an opposed category, from its own targets' names. */
function endsOf(c: ModifierCategory): { stem: string; ends: [string, string] } {
  for (const [suffix, ends] of Object.entries(ENDS)) {
    if (c.name.endsWith('-' + suffix)) return { stem: c.name.slice(0, -suffix.length - 1), ends };
  }
  return { stem: c.name, ends: ['Less', 'More'] };
}

export function detailLabel(name: string): string {
  const words = name
    .replace(/^measure-/, '')
    .split('-')
    .flatMap((w) => {
      const m = /^([a-z]+)(\d+)$/.exec(w);
      const base = m ? m[1]! : w;
      const word = WORDS[base] ?? base;
      return [word, m ? m[2]! : ''].filter(Boolean);
    });
  const text = words
    .join(' ')
    .replace(/\bsize (height|width|depth)\b/g, '$1')
    .replace(/\beye eyelid\b/g, 'eyelid')
    .replace(/\s+/g, ' ')
    .trim();
  const out = text.charAt(0).toUpperCase() + text.slice(1);
  return name.startsWith('measure-') ? `${out} (measured)` : out;
}

export function toSlider(section: string, c: ModifierCategory): DetailSlider {
  const opposed = !!c.opposites;
  const { stem, ends } = opposed ? endsOf(c) : { stem: c.name, ends: ['None', 'Full'] as [string, string] };
  return { section, name: c.name, label: detailLabel(stem), min: opposed ? -1 : 0, sided: c.has_left_and_right, opposed, ends };
}

/** Same-named sliders in one section (e.g. three "Nose position"s) get their direction added. */
function disambiguate(sliders: DetailSlider[]): DetailSlider[] {
  const count = new Map<string, number>();
  for (const s of sliders) count.set(s.label, (count.get(s.label) ?? 0) + 1);
  return sliders.map((s) => (count.get(s.label)! > 1 ? { ...s, label: `${s.label} ${s.ends[0].toLowerCase()}/${s.ends[1].toLowerCase()}` } : s));
}

/** Grouped, labelled sliders: Measure first, then MPFB's sections; sorted by label within a part. */
export function buildDetailGroups(cat: TargetCatalogue): DetailGroup[] {
  const measured: DetailSlider[] = [];
  for (const [section, { categories }] of Object.entries(cat)) {
    for (const c of categories) {
      const m = MEASURE[c.name];
      if (m) measured.push({ ...toSlider(section, c), label: m[1], ends: ['Less', 'More'] });
    }
  }
  const order = Object.keys(MEASURE);
  const measure: DetailGroup = {
    id: 'measure',
    label: 'Measure',
    sections: MEASURE_PARTS.map(([part, label]) => ({
      id: `measure-${part}`,
      label,
      sliders: measured.filter((s) => MEASURE[s.name]![0] === part).sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name)),
    })).filter((sec) => sec.sliders.length),
  };
  const rest = GROUPS.map((g) => ({
    id: g.id,
    label: g.label,
    sections: g.sections
      .filter(([id]) => cat[id]?.categories.some((c) => !MEASURE[c.name]))
      .map(([id, label]) => ({
        id,
        label,
        sliders: disambiguate(cat[id]!.categories.filter((c) => !MEASURE[c.name]).map((c) => toSlider(id, c))).sort((a, b) => a.label.localeCompare(b.label)),
      })),
  }));
  return measure.sections.length ? [measure, ...rest] : rest;
}

/** The body.details key of one slider side. */
export function detailKey(section: string, name: string, side: Side = 'unsided'): string {
  return side === 'unsided' ? `${section}/${name}` : `${section}/${name}:${side}`;
}

/**
 * The detail values one slider move writes. MPFB's symmetry option mirrors a move to the other
 * side, for opposed categories only (`_set_opposed_modifier_value`, `_modelsubpanels.py` 289-296).
 */
export function detailWrites(s: DetailSlider, side: Side, value: number, symmetry: boolean): [string, number][] {
  const out: [string, number][] = [[detailKey(s.section, s.name, side), value]];
  if (s.sided && s.opposed && symmetry && side !== 'unsided') {
    out.push([detailKey(s.section, s.name, side === 'left' ? 'right' : 'left'), value]);
  }
  return out;
}
