const SIDED = [
  'Shoulder', 'UpperArm', 'LowerArm', 'Hand',
  'UpperLeg', 'LowerLeg', 'Foot', 'Toes',
  'ThumbMetacarpal', 'ThumbProximal', 'ThumbDistal',
  'IndexProximal', 'IndexIntermediate', 'IndexDistal',
  'MiddleProximal', 'MiddleIntermediate', 'MiddleDistal',
  'RingProximal', 'RingIntermediate', 'RingDistal',
  'LittleProximal', 'LittleIntermediate', 'LittleDistal',
] as const;

type Sided = (typeof SIDED)[number];
type Center = 'hips' | 'spine' | 'chest' | 'upperChest' | 'neck' | 'head';

/** VRM 1.0 humanoid bones, excluding eyes and jaw. */
export type HumanBone = Center | `left${Sided}` | `right${Sided}`;

const CENTER: readonly Center[] = ['hips', 'spine', 'chest', 'upperChest', 'neck', 'head'];

export const HUMAN_BONES: readonly HumanBone[] = [
  ...CENTER,
  ...(['left', 'right'] as const).flatMap((s) => SIDED.map((b) => `${s}${b}` as HumanBone)),
];

export const OPTIONAL_HUMAN_BONES: ReadonlySet<HumanBone> = new Set<HumanBone>([
  'upperChest',
  'leftToes',
  'rightToes',
]);

const SIDED_PARENT: Record<Sided, 'upperChest' | Sided | 'hips'> = {
  Shoulder: 'upperChest',
  UpperArm: 'Shoulder',
  LowerArm: 'UpperArm',
  Hand: 'LowerArm',
  UpperLeg: 'hips',
  LowerLeg: 'UpperLeg',
  Foot: 'LowerLeg',
  Toes: 'Foot',
  ThumbMetacarpal: 'Hand',
  ThumbProximal: 'ThumbMetacarpal',
  ThumbDistal: 'ThumbProximal',
  IndexProximal: 'Hand',
  IndexIntermediate: 'IndexProximal',
  IndexDistal: 'IndexIntermediate',
  MiddleProximal: 'Hand',
  MiddleIntermediate: 'MiddleProximal',
  MiddleDistal: 'MiddleIntermediate',
  RingProximal: 'Hand',
  RingIntermediate: 'RingProximal',
  RingDistal: 'RingIntermediate',
  LittleProximal: 'Hand',
  LittleIntermediate: 'LittleProximal',
  LittleDistal: 'LittleIntermediate',
};

export const HUMAN_PARENT = (() => {
  const p: Partial<Record<HumanBone, HumanBone | null>> = {
    hips: null,
    spine: 'hips',
    chest: 'spine',
    upperChest: 'chest',
    neck: 'upperChest',
    head: 'neck',
  };
  for (const side of ['left', 'right'] as const) {
    for (const b of SIDED) {
      const parent = SIDED_PARENT[b];
      p[`${side}${b}` as HumanBone] =
        parent === 'upperChest' || parent === 'hips' ? parent : (`${side}${parent}` as HumanBone);
    }
  }
  return p as Record<HumanBone, HumanBone | null>;
})();

export const MIRROR = Object.fromEntries(
  HUMAN_BONES.map((b) => [
    b,
    b.startsWith('left')
      ? 'right' + b.slice(4)
      : b.startsWith('right')
        ? 'left' + b.slice(5)
        : b,
  ]),
) as Record<HumanBone, HumanBone>;
