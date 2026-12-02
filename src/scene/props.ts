import * as THREE from 'three';
import type { PropKind, Quat, Vec3 } from '../doc/types';
import type { HumanBone } from '../rig/humanBones';
import { getSharedClayMaterial } from './material';

export type PropCategory = 'weapon' | 'holdable' | 'wearable' | 'furniture' | 'primitive';

export const PROP_GLB_KINDS: ReadonlySet<PropKind> = new Set<PropKind>([
  'sword',
  'shield',
  'staff',
  'bow',
  'pistol',
  'cup',
  'phone',
  'book',
  'bag',
  'umbrella',
  'chair',
  'table',
  'stool',
  'bench',
]);

/** Returns true for the 14 built-in props backed by CC0 1.0 GLB models in `public/models/props/`. */
export function isGlbPropKind(kind: PropKind): boolean {
  return PROP_GLB_KINDS.has(kind);
}

export const PROP_CATEGORIES: readonly { id: PropCategory; label: string }[] = [
  { id: 'weapon', label: 'Weapons' },
  { id: 'holdable', label: 'Holdables' },
  { id: 'furniture', label: 'Furniture' },
  { id: 'primitive', label: 'Primitives' },
];

export interface PropGrip {
  preferredBone: HumanBone;
  localPosition: Vec3;
  localQuat: Quat;
}

export interface PropSpec {
  id: PropKind;
  label: string;
  category: PropCategory;
  defaultPosition: Vec3;
  defaultScale: Vec3;
  grip?: PropGrip;
  /** Legacy props moved into Body → Wearables stay constructible for older saves without cluttering the Props picker. */
  hiddenFromPicker?: boolean;
  build(): THREE.Group;
}

const cleanZero = (n: number): number => (Math.abs(n) < 1e-7 ? 0 : Number(n.toFixed(6)));

function quatFromEulerDeg(xDeg: number, yDeg: number, zDeg: number): Quat {
  const d2r = Math.PI / 180;
  const q = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(xDeg * d2r, yDeg * d2r, zDeg * d2r, 'XYZ'),
  );
  return [cleanZero(q.x), cleanZero(q.y), cleanZero(q.z), cleanZero(q.w)];
}

/**
 * Computes `localPosition` so that `anchor` in prop-local space lands at `boneTarget`
 * in bone-local space after rotating the prop by `localQuat`.
 */
function makeGrip(
  preferredBone: HumanBone,
  anchor: Vec3,
  boneTarget: Vec3,
  localQuat: Quat,
): PropGrip {
  const v = new THREE.Vector3(anchor[0], anchor[1], anchor[2]).applyQuaternion(
    new THREE.Quaternion(localQuat[0], localQuat[1], localQuat[2], localQuat[3]),
  );
  return {
    preferredBone,
    localPosition: [
      cleanZero(boneTarget[0] - v.x),
      cleanZero(boneTarget[1] - v.y),
      cleanZero(boneTarget[2] - v.z),
    ],
    localQuat,
  };
}

function part(
  geometry: THREE.BufferGeometry,
  position: Vec3 = [0, 0, 0],
  rotation: Vec3 = [0, 0, 0],
  scale: Vec3 = [1, 1, 1],
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, getSharedClayMaterial(0));
  mesh.position.set(position[0], position[1], position[2]);
  mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
  mesh.scale.set(scale[0], scale[1], scale[2]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Shifts children vertically so the group's local bounding box rests exactly at `y = 0`. */
function groundAtZero(group: THREE.Group): THREE.Group {
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  if (Number.isFinite(box.min.y) && Math.abs(box.min.y) > 1e-6) {
    for (const child of group.children) {
      child.position.y -= box.min.y;
    }
    group.updateMatrixWorld(true);
  }
  return group;
}

function buildGroup(parts: THREE.Mesh[]): THREE.Group {
  const group = new THREE.Group();
  for (const m of parts) group.add(m);
  return groundAtZero(group);
}

const SPECS: readonly PropSpec[] = [
  // ── Weapons ───────────────────────────────────────────────────────────────────────────────────
  {
    id: 'sword',
    label: 'Sword',
    category: 'weapon',
    defaultPosition: [0, 0, 0],
    defaultScale: [1, 1, 1],
    grip: makeGrip('rightHand', [0, 0.154, 0], [0, 0.055, 0.028], quatFromEulerDeg(0, -15, -85)),
    build: () =>
      buildGroup([
        // Pommel
        part(new THREE.SphereGeometry(0.024, 8, 6), [0, 0.024, 0]),
        // Grip
        part(new THREE.CylinderGeometry(0.015, 0.016, 0.16, 8), [0, 0.12, 0]),
        // Crossguard
        part(new THREE.BoxGeometry(0.20, 0.022, 0.036), [0, 0.21, 0]),
        // Diamond-section blade
        part(
          new THREE.CylinderGeometry(0.018, 0.024, 0.66, 4),
          [0, 0.55, 0],
          [0, Math.PI / 4, 0],
          [1.35, 1, 0.28],
        ),
        // Blade tip
        part(
          new THREE.ConeGeometry(0.018, 0.14, 4),
          [0, 0.95, 0],
          [0, Math.PI / 4, 0],
          [1.35, 1, 0.28],
        ),
      ]),
  },
  {
    id: 'shield',
    label: 'Shield',
    category: 'weapon',
    defaultPosition: [0, 0, 0],
    defaultScale: [1, 1, 1],
    grip: makeGrip('leftLowerArm', [0, 0.31, 0], [0, 0.13, 0], quatFromEulerDeg(0, -90, 0)),
    build: () =>
      buildGroup([
        // Shield plate
        part(new THREE.CylinderGeometry(0.24, 0.24, 0.026, 14), [0, 0.256, 0], [Math.PI / 2, 0, 0]),
        // Rim
        part(new THREE.TorusGeometry(0.24, 0.016, 6, 16), [0, 0.256, 0]),
        // Central boss
        part(new THREE.SphereGeometry(0.058, 10, 6), [0, 0.256, 0.014], [0, 0, 0], [1, 1, 0.5]),
        // Forearm strap on back
        part(new THREE.BoxGeometry(0.14, 0.038, 0.042), [0, 0.256, -0.028]),
      ]),
  },
  {
    id: 'staff',
    label: 'Staff',
    category: 'weapon',
    defaultPosition: [0, 0, 0],
    defaultScale: [1, 1, 1],
    grip: makeGrip('rightHand', [0, 0.693, 0], [0, 0.055, 0.028], quatFromEulerDeg(0, 0, -85)),
    build: () =>
      buildGroup([
        // Bottom ferrule
        part(new THREE.CylinderGeometry(0.021, 0.016, 0.06, 10), [0, 0.03, 0]),
        // Main shaft
        part(new THREE.CylinderGeometry(0.016, 0.018, 1.54, 10), [0, 0.81, 0]),
        // Center grip wrap
        part(new THREE.CylinderGeometry(0.021, 0.021, 0.18, 10), [0, 0.92, 0]),
        // Top collar ring
        part(new THREE.TorusGeometry(0.024, 0.007, 6, 12), [0, 1.56, 0], [Math.PI / 2, 0, 0]),
        // Finial orb
        part(new THREE.SphereGeometry(0.028, 10, 6), [0, 1.61, 0]),
      ]),
  },
  {
    id: 'bow',
    label: 'Bow',
    category: 'weapon',
    defaultPosition: [0, 0, 0],
    defaultScale: [1, 1, 1],
    grip: makeGrip('leftHand', [0, 0.575, 0], [0, 0.055, 0.025], quatFromEulerDeg(0, -90, 0)),
    build: () =>
      buildGroup([
        // Center grip
        part(new THREE.CylinderGeometry(0.016, 0.016, 0.18, 8), [0, 0.575, 0.06]),
        // Upper limb + recurve tip
        part(new THREE.CylinderGeometry(0.011, 0.015, 0.34, 8), [0, 0.81, 0.02], [-0.25, 0, 0]),
        part(new THREE.CylinderGeometry(0.007, 0.011, 0.22, 8), [0, 1.045, -0.058], [-0.55, 0, 0]),
        // Lower limb + recurve tip
        part(new THREE.CylinderGeometry(0.015, 0.011, 0.34, 8), [0, 0.34, 0.02], [0.25, 0, 0]),
        part(new THREE.CylinderGeometry(0.011, 0.007, 0.22, 8), [0, 0.105, -0.058], [0.55, 0, 0]),
        // Taut bowstring
        part(new THREE.CylinderGeometry(0.0025, 0.0025, 1.08, 6), [0, 0.575, -0.102]),
      ]),
  },
  {
    id: 'pistol',
    label: 'Pistol',
    category: 'weapon',
    defaultPosition: [0, 0, 0],
    defaultScale: [1, 1, 1],
    grip: makeGrip('rightHand', [0, 0.06, 0], [0, 0.055, 0.026], quatFromEulerDeg(-85, 0, -90)),
    build: () =>
      buildGroup([
        // Grip
        part(new THREE.BoxGeometry(0.032, 0.11, 0.048), [0, 0.055, -0.03], [0.2, 0, 0]),
        // Slide / frame
        part(new THREE.BoxGeometry(0.034, 0.044, 0.22), [0, 0.125, 0.05]),
        // Barrel muzzle
        part(new THREE.CylinderGeometry(0.009, 0.009, 0.024, 8), [0, 0.128, 0.165], [Math.PI / 2, 0, 0]),
        // Trigger guard
        part(new THREE.BoxGeometry(0.016, 0.032, 0.048), [0, 0.088, 0.025]),
      ]),
  },

  // ── Holdables ─────────────────────────────────────────────────────────────────────────────────
  {
    id: 'cup',
    label: 'Cup',
    category: 'holdable',
    defaultPosition: [0, 0, 0],
    defaultScale: [1, 1, 1],
    grip: makeGrip('rightHand', [0, 0.055, 0], [0, 0.055, 0.048], quatFromEulerDeg(0, 0, -90)),
    build: () =>
      buildGroup([
        // Mug body
        part(new THREE.CylinderGeometry(0.042, 0.038, 0.105, 14), [0, 0.0525, 0]),
        // Rim
        part(new THREE.TorusGeometry(0.041, 0.004, 6, 14), [0, 0.103, 0], [Math.PI / 2, 0, 0]),
        // Handle
        part(new THREE.TorusGeometry(0.026, 0.006, 6, 10, Math.PI), [0.04, 0.055, 0], [0, 0, -Math.PI / 2]),
      ]),
  },
  {
    id: 'phone',
    label: 'Phone',
    category: 'holdable',
    defaultPosition: [0, 0, 0],
    defaultScale: [1, 1, 1],
    grip: makeGrip('rightHand', [0, 0.075, 0], [0, 0.055, 0.024], quatFromEulerDeg(0, 90, 0)),
    build: () =>
      buildGroup([
        // Chassis
        part(new THREE.BoxGeometry(0.074, 0.15, 0.009), [0, 0.075, 0]),
        // Screen plate
        part(new THREE.BoxGeometry(0.068, 0.138, 0.002), [0, 0.075, 0.005]),
        // Camera bump
        part(new THREE.BoxGeometry(0.022, 0.024, 0.003), [-0.018, 0.126, -0.005]),
      ]),
  },
  {
    id: 'book',
    label: 'Book',
    category: 'holdable',
    defaultPosition: [0, 0, 0],
    defaultScale: [1, 1, 1],
    grip: makeGrip('leftHand', [-0.06, 0.11, 0], [0, 0.055, 0.025], quatFromEulerDeg(0, 0, 90)),
    build: () =>
      buildGroup([
        // Front cover
        part(new THREE.BoxGeometry(0.168, 0.24, 0.005), [0, 0.12, 0.016]),
        // Back cover
        part(new THREE.BoxGeometry(0.168, 0.24, 0.005), [0, 0.12, -0.016]),
        // Spine
        part(new THREE.BoxGeometry(0.012, 0.24, 0.037), [-0.08, 0.12, 0]),
        // Pages
        part(new THREE.BoxGeometry(0.156, 0.228, 0.026), [0.003, 0.12, 0]),
      ]),
  },
  {
    id: 'bag',
    label: 'Bag',
    category: 'holdable',
    defaultPosition: [0, 0, 0],
    defaultScale: [1, 1, 1],
    grip: makeGrip('rightHand', [0, 0.365, 0], [0, 0.065, 0.025], quatFromEulerDeg(0, 90, 180)),
    build: () =>
      buildGroup([
        // Main body
        part(new THREE.BoxGeometry(0.32, 0.26, 0.11), [0, 0.13, 0]),
        // Front flap
        part(new THREE.BoxGeometry(0.326, 0.12, 0.02), [0, 0.20, 0.055], [-0.08, 0, 0]),
        // Handle arch
        part(new THREE.TorusGeometry(0.09, 0.011, 6, 12, Math.PI), [0, 0.26, 0]),
      ]),
  },
  {
    id: 'umbrella',
    label: 'Umbrella',
    category: 'holdable',
    defaultPosition: [0, 0, 0],
    defaultScale: [1, 1, 1],
    grip: makeGrip('rightHand', [0, 0.09, 0], [0, 0.055, 0.028], quatFromEulerDeg(0, 0, -85)),
    build: () =>
      buildGroup([
        // Handle grip
        part(new THREE.CylinderGeometry(0.016, 0.015, 0.11, 8), [0, 0.055, 0]),
        // Shaft
        part(new THREE.CylinderGeometry(0.01, 0.01, 0.72, 8), [0, 0.42, 0]),
        // Faceted canopy
        part(new THREE.ConeGeometry(0.48, 0.22, 8), [0, 0.80, 0]),
        // Top ferrule tip
        part(new THREE.CylinderGeometry(0.004, 0.008, 0.07, 6), [0, 0.92, 0]),
      ]),
  },

  // ── Legacy Wearables (moved to Body → Clothing & Wearables; kept for legacy saved scenes) ─────
  {
    id: 'hat',
    label: 'Hat',
    category: 'wearable',
    hiddenFromPicker: true,
    defaultPosition: [0, 0, 0],
    defaultScale: [1, 1, 1],
    grip: {
      preferredBone: 'head',
      localPosition: [0, 0.145, 0.005],
      localQuat: [0, 0, 0, 1],
    },
    build: () =>
      buildGroup([
        // Brim
        part(new THREE.CylinderGeometry(0.17, 0.175, 0.012, 16), [0, 0.006, 0]),
        // Band
        part(new THREE.CylinderGeometry(0.104, 0.104, 0.02, 14), [0, 0.022, 0]),
        // Crown
        part(new THREE.CylinderGeometry(0.088, 0.102, 0.12, 14), [0, 0.072, 0]),
      ]),
  },
  {
    id: 'glasses',
    label: 'Glasses',
    category: 'wearable',
    hiddenFromPicker: true,
    defaultPosition: [0, 0, 0],
    defaultScale: [1, 1, 1],
    grip: {
      preferredBone: 'head',
      localPosition: [0, 0.065, 0.065],
      localQuat: [0, 0, 0, 1],
    },
    build: () =>
      buildGroup([
        // Left rim
        part(new THREE.TorusGeometry(0.022, 0.0035, 6, 12), [-0.032, 0.0255, 0.04]),
        // Right rim
        part(new THREE.TorusGeometry(0.022, 0.0035, 6, 12), [0.032, 0.0255, 0.04]),
        // Bridge
        part(new THREE.BoxGeometry(0.022, 0.005, 0.005), [0, 0.032, 0.04]),
        // Temple arms
        part(new THREE.BoxGeometry(0.004, 0.005, 0.12), [-0.055, 0.028, -0.02]),
        part(new THREE.BoxGeometry(0.004, 0.005, 0.12), [0.055, 0.028, -0.02]),
      ]),
  },

  // ── Furniture ─────────────────────────────────────────────────────────────────────────────────
  {
    id: 'chair',
    label: 'Chair',
    category: 'furniture',
    defaultPosition: [0, 0, 0],
    defaultScale: [1, 1, 1],
    build: () => {
      const legGeo = new THREE.BoxGeometry(0.038, 0.42, 0.038);
      const postGeo = new THREE.BoxGeometry(0.036, 0.44, 0.036);
      return buildGroup([
        // Seat at ~0.46m
        part(new THREE.BoxGeometry(0.44, 0.04, 0.44), [0, 0.44, 0]),
        // 4 legs
        part(legGeo, [-0.18, 0.21, -0.18]),
        part(legGeo, [0.18, 0.21, -0.18]),
        part(legGeo, [-0.18, 0.21, 0.18]),
        part(legGeo, [0.18, 0.21, 0.18]),
        // Backrest posts + rail
        part(postGeo, [-0.18, 0.68, -0.18]),
        part(postGeo, [0.18, 0.68, -0.18]),
        part(new THREE.BoxGeometry(0.40, 0.16, 0.032), [0, 0.80, -0.18]),
      ]);
    },
  },
  {
    id: 'table',
    label: 'Table',
    category: 'furniture',
    defaultPosition: [0, 0, 0],
    defaultScale: [1, 1, 1],
    build: () => {
      const legGeo = new THREE.BoxGeometry(0.05, 0.705, 0.05);
      return buildGroup([
        // Tabletop at 0.75m
        part(new THREE.BoxGeometry(1.20, 0.045, 0.75), [0, 0.7275, 0]),
        // 4 legs
        part(legGeo, [-0.54, 0.3525, -0.315]),
        part(legGeo, [0.54, 0.3525, -0.315]),
        part(legGeo, [-0.54, 0.3525, 0.315]),
        part(legGeo, [0.54, 0.3525, 0.315]),
      ]);
    },
  },
  {
    id: 'stool',
    label: 'Stool',
    category: 'furniture',
    defaultPosition: [0, 0, 0],
    defaultScale: [1, 1, 1],
    build: () => {
      const legGeo = new THREE.CylinderGeometry(0.018, 0.014, 0.44, 8);
      return buildGroup([
        // Round seat at 0.48m
        part(new THREE.CylinderGeometry(0.18, 0.18, 0.04, 16), [0, 0.46, 0]),
        // 4 legs
        part(legGeo, [-0.10, 0.22, -0.10]),
        part(legGeo, [0.10, 0.22, -0.10]),
        part(legGeo, [-0.10, 0.22, 0.10]),
        part(legGeo, [0.10, 0.22, 0.10]),
        // Footrest ring
        part(new THREE.TorusGeometry(0.135, 0.01, 6, 14), [0, 0.16, 0], [Math.PI / 2, 0, 0]),
      ]);
    },
  },
  {
    id: 'bench',
    label: 'Bench',
    category: 'furniture',
    defaultPosition: [0, 0, 0],
    defaultScale: [1, 1, 1],
    build: () => {
      const supportGeo = new THREE.BoxGeometry(0.05, 0.405, 0.34);
      return buildGroup([
        // Seat at 0.45m
        part(new THREE.BoxGeometry(1.30, 0.045, 0.40), [0, 0.4275, 0]),
        // Trestle supports
        part(supportGeo, [-0.52, 0.2025, 0]),
        part(supportGeo, [0.52, 0.2025, 0]),
        // Stretcher rail
        part(new THREE.BoxGeometry(1.04, 0.04, 0.05), [0, 0.14, 0]),
      ]);
    },
  },

  // ── Primitives ────────────────────────────────────────────────────────────────────────────────
  {
    id: 'cube',
    label: 'Cube',
    category: 'primitive',
    defaultPosition: [0, 0, 0],
    defaultScale: [1, 1, 1],
    build: () => buildGroup([part(new THREE.BoxGeometry(0.5, 0.5, 0.5), [0, 0.25, 0])]),
  },
  {
    id: 'sphere',
    label: 'Sphere',
    category: 'primitive',
    defaultPosition: [0, 0, 0],
    defaultScale: [1, 1, 1],
    build: () => buildGroup([part(new THREE.SphereGeometry(0.25, 20, 14), [0, 0.25, 0])]),
  },
  {
    id: 'cylinder',
    label: 'Cylinder',
    category: 'primitive',
    defaultPosition: [0, 0, 0],
    defaultScale: [1, 1, 1],
    build: () => buildGroup([part(new THREE.CylinderGeometry(0.2, 0.2, 0.6, 20), [0, 0.3, 0])]),
  },
  {
    id: 'cone',
    label: 'Cone',
    category: 'primitive',
    defaultPosition: [0, 0, 0],
    defaultScale: [1, 1, 1],
    build: () => buildGroup([part(new THREE.ConeGeometry(0.25, 0.6, 20), [0, 0.3, 0])]),
  },
  {
    id: 'stairs',
    label: 'Stairs',
    category: 'primitive',
    defaultPosition: [0, 0, 0],
    defaultScale: [1, 1, 1],
    build: () =>
      buildGroup([
        part(new THREE.BoxGeometry(0.8, 0.2, 1.0), [0, 0.1, 0]),
        part(new THREE.BoxGeometry(0.8, 0.2, 0.75), [0, 0.3, -0.125]),
        part(new THREE.BoxGeometry(0.8, 0.2, 0.5), [0, 0.5, -0.25]),
        part(new THREE.BoxGeometry(0.8, 0.2, 0.25), [0, 0.7, -0.375]),
      ]),
  },
  {
    id: 'wall',
    label: 'Wall',
    category: 'primitive',
    defaultPosition: [0, 0, 0],
    defaultScale: [1, 1, 1],
    build: () => buildGroup([part(new THREE.BoxGeometry(2.4, 2.2, 0.16), [0, 1.1, 0])]),
  },
];

/** Picker-visible props (excludes legacy wearable props moved to Body → Wearables). */
export const PROP_LIST: readonly PropSpec[] = SPECS.filter((spec) => !spec.hiddenFromPicker);

export const PROP_LIBRARY = Object.fromEntries(
  SPECS.map((spec) => [spec.id, spec]),
) as Record<PropKind, PropSpec>;

/**
 * Instantiates a prop's `THREE.Group` with a shared studio clay material for `variant`.
 * Call `dispose()` on unmount to release the prop's geometries without touching shared materials.
 */
export function buildPropGroup(
  kind: PropKind,
  variant = 0,
): { group: THREE.Group; dispose(): void } {
  const spec = PROP_LIBRARY[kind];
  const group = spec.build();
  group.name = `prop:${kind}`;
  const material = getSharedClayMaterial(variant);
  const geometries = new Set<THREE.BufferGeometry>();

  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.material = material;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (mesh.geometry) geometries.add(mesh.geometry);
  });

  return {
    group,
    dispose: () => {
      for (const geo of geometries) geo.dispose();
    },
  };
}
