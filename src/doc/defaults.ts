import type {
  BodyParams,
  CameraState,
  CharacterObject,
  ClothingConfig,
  HairConfig,
  LightingState,
  LookState,
  PosingSettings,
  Quat,
  SceneDoc,
  Vec3,
  WearablesConfig,
} from './types';
import type { HumanBone } from '../rig/humanBones';

export const DEFAULT_CLOTHING: ClothingConfig = {
  top: 'none',
  bottom: 'none',
  outer: 'none',
  color: '#4d5563',
  shoes: 'none',
  shoesColor: '#2e2a27',
};

export const DEFAULT_HAIR_COLOR = '#3a3430';

export const HAIR_SWATCHES = [
  { id: 'jet-black', label: 'Jet Black', color: '#262428' },
  { id: 'espresso', label: 'Espresso', color: '#4a372b' },
  { id: 'chestnut', label: 'Chestnut', color: '#7c583c' },
  { id: 'blonde', label: 'Blonde', color: '#c6a46d' },
  { id: 'auburn', label: 'Auburn', color: '#a34f36' },
  { id: 'silver', label: 'Silver / Clay', color: '#c9cdd4' },
] as const;

export function defaultHairForGender(gender: number): HairConfig {
  return {
    style: gender < 0.4 ? 'medium-clean' : 'short-clean',
    color: DEFAULT_HAIR_COLOR,
  };
}

export const DEFAULT_WEARABLES: WearablesConfig = {
  glasses: false,
  hat: false,
  hatColor: '#363940',
  glassesColor: '#1f2228',
};

export const CLOTHING_SWATCHES = [
  { id: 'off-white', label: 'Off-White', color: '#e5e2dc' },
  { id: 'slate', label: 'Slate', color: '#4d5563' },
  { id: 'charcoal', label: 'Charcoal', color: '#272a30' },
  { id: 'terracotta', label: 'Terracotta', color: '#9c5642' },
  { id: 'olive', label: 'Olive', color: '#556352' },
  { id: 'navy', label: 'Navy', color: '#2e3d59' },
] as const;

export interface ClothingPreset {
  id: string;
  label: string;
  config: Omit<ClothingConfig, 'color'> & { color?: string };
}

export const CLOTHING_PRESETS: readonly ClothingPreset[] = [
  { id: 'none', label: 'None', config: { top: 'none', bottom: 'none', outer: 'none' } },
  { id: 'casual', label: 'Casual (Tee + Pants)', config: { top: 'tee', bottom: 'pants', outer: 'none', color: '#4d5563' } },
  { id: 'sweater', label: 'Sweater (Sweater + Pants)', config: { top: 'sweater', bottom: 'pants', outer: 'none', color: '#556352' } },
  { id: 'jacket', label: 'Jacket (Jacket + Pants)', config: { top: 'jacket', bottom: 'pants', outer: 'none', color: '#2e3d59' } },
  { id: 'shorts', label: 'Shorts (Tee + Shorts)', config: { top: 'tee', bottom: 'shorts', outer: 'none', color: '#4d5563' } },
  { id: 'skirt', label: 'Skirt (Tee + Skirt)', config: { top: 'tee', bottom: 'skirt', outer: 'none', color: '#9c5642' } },
  { id: 'hero-cape', label: 'Hero Cape', config: { top: 'tee', bottom: 'pants', outer: 'cape', color: '#9c5642' } },
];

export const DEFAULT_POSING: PosingSettings = {
  jointLimits: true,
  groundContact: true,
};

/** Shared defaults; every object copies these arrays, never aliases them. */
export const IDENTITY_ROTATION: Vec3 = [0, 0, 0];
export const UNIT_SCALE: Vec3 = [1, 1, 1];

export const DEFAULT_BODY: BodyParams = {
  gender: 0.5,
  age: 0.5,
  muscle: 0.5,
  weight: 0.5,
  height: 0.5,
  proportions: 0.5,
  cupsize: 0.5,
  firmness: 0.5,
  details: {},
  headSize: 0,
  style: 'realistic',
  styleAmount: 0,
};

/**
 * Relaxed standing pose relative to the mannequin's A-pose rest (arms 48° below horizontal,
 * elbows bent 43°). Derived from the asset's rest bone frames (bones run along local +Y):
 * each upper arm turns 31.8° about its local ∓Z so it hangs 10° out from vertical, and each
 * forearm turns 31° about local −X, leaving a 12° forward elbow bend. Right = left mirrored
 * (x, −y, −z, w), matching the rig's mirrored bone frames.
 */
export const RELAXED_POSE: Partial<Record<HumanBone, Quat>> = {
  leftUpperArm: [-0.0137, 0, -0.2734, 0.9618],
  leftLowerArm: [-0.2675, 0, -0.0076, 0.9635],
  rightUpperArm: [-0.0137, 0, 0.2734, 0.9618],
  rightLowerArm: [-0.2675, 0, 0.0076, 0.9635],
};

const POSE_TOLERANCE = 1e-3;

/**
 * Whether a joint's stored rotation equals its starting pose (RELAXED_POSE, else the bind pose).
 * `undefined` means "no entry": at rest only for joints whose default is also none.
 */
export function poseIsDefault(bone: HumanBone, q: Quat | undefined): boolean {
  const target: Quat = RELAXED_POSE[bone] ?? [0, 0, 0, 1];
  const cur: Quat = q ?? [0, 0, 0, 1];
  if (q === undefined && RELAXED_POSE[bone]) return false;
  const dot = cur[0] * target[0] + cur[1] * target[1] + cur[2] * target[2] + cur[3] * target[3];
  const n = Math.hypot(...cur) * Math.hypot(...target);
  // |dot| = 1 for the same rotation (q and -q included).
  return n > 0 && Math.abs(dot) / n >= 1 - POSE_TOLERANCE * POSE_TOLERANCE;
}

export function createDefaultLighting(): LightingState {
  return {
    preset: 'studio-3point',
    lights: [
      {
        id: 'key',
        name: 'Key',
        role: 'key',
        kind: 'directional',
        enabled: true,
        kelvin: 5500,
        intensity: 2.2,
        azimuthDeg: 38,
        elevationDeg: 42,
        distance: 6,
        castShadow: true,
        softness: 0.55,
        spotAngleDeg: 35,
        areaSize: [1.5, 1.5],
      },
      {
        id: 'fill',
        name: 'Fill',
        role: 'fill',
        kind: 'directional',
        enabled: true,
        kelvin: 6500,
        intensity: 0.75,
        azimuthDeg: -50,
        elevationDeg: 22,
        distance: 6,
        castShadow: false,
        softness: 0.7,
        spotAngleDeg: 45,
        areaSize: [2, 2],
      },
      {
        id: 'rim',
        name: 'Rim',
        role: 'rim',
        kind: 'directional',
        enabled: true,
        kelvin: 7000,
        intensity: 1.15,
        azimuthDeg: -145,
        elevationDeg: 38,
        distance: 6,
        castShadow: false,
        softness: 0.5,
        spotAngleDeg: 35,
        areaSize: [1.5, 1.5],
      },
    ],
    hdri: { id: 'studio', intensity: 0.55, rotationDeg: 0, showBackground: false },
    ambientIntensity: 0.45,
  };
}

export function createDefaultCamera(): CameraState {
  return {
    // Orbit about the 1.66 m figure's centre (≈0.88 m) from ≈3.0 m, slightly above: at 33 mm (~40° vfov)
    // the whole figure fills ~75% of the view height with even margins, portrait or landscape.
    position: [0, 1.1, 2.99],
    target: [0, 0.88, 0],
    focalLengthMm: 33,
    projection: 'perspective',
    orthoHeight: 2.18,
    frame: { preset: 'free', widthPx: 1920, heightPx: 1080 },
    dof: { enabled: false, focusDistance: 3.0, aperture: 2.8, rolloff: 0.5 },
    overlays: { thirds: false, golden: false, center: false, safe: false, horizon: false },
    bookmarks: [],
  };
}

export function createDefaultLook(): LookState {
  return {
    preset: 'default',
    style: 'shaded',
    clayColor: '#c4beb5',
    toonEdgeStrength: 0.65,
    silhouetteColor: '#14161a',
    silhouetteBgColor: '#f0ede6',
    depthNear: 0.4,
    depthFar: 10,
    lineArt: {
      thickness: 1.25,
      sensitivity: 0.55,
      inkColor: '#14161a',
      paperColor: '#f4f1ea',
    },
    toneMapping: 'aces',
    exposure: 0,
    grade: {
      temperature: 0,
      tint: 0,
      saturation: 1,
      contrast: 1,
      lift: 0,
      gain: 1,
    },
    post: {
      bloom: {
        enabled: false,
        strength: 0.35,
        threshold: 0.85,
        radius: 0.4,
      },
      ssao: {
        enabled: false,
        intensity: 0.55,
        radius: 0.3,
      },
      vignette: 0,
      grain: 0,
      chromaticAberration: 0,
      sharpen: 0,
    },
  };
}

export function createDefaultCharacter(
  id = 'char-1',
  name = 'Character 1',
  body: BodyParams = DEFAULT_BODY,
): CharacterObject {
  const nextBody = { ...body, details: { ...body.details } };
  return {
    kind: 'character',
    id,
    name,
    position: [0, 0, 0],
    rotation: [...IDENTITY_ROTATION],
    scale: [...UNIT_SCALE],
    visible: true,
    locked: false,
    body: nextBody,
    pose: { ...RELAXED_POSE },
    poseRootOffset: [0, 0, 0],
    pins: {},
    ikPoles: {},
    hair: defaultHairForGender(nextBody.gender),
  };
}

export function createDefaultDoc(): SceneDoc {
  return {
    schemaVersion: 7,
    objects: {
      'char-1': createDefaultCharacter('char-1', 'Character 1'),
    },
    order: ['char-1'],
    camera: createDefaultCamera(),
    lighting: createDefaultLighting(),
    look: createDefaultLook(),
    posing: { ...DEFAULT_POSING },
    environment: 'studio',
    grid: true,
  };
}

export const createDefaultSceneDoc = createDefaultDoc;
