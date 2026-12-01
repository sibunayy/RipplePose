import { createDefaultLighting } from '../doc/defaults';
import {
  LIGHTING_PRESET_IDS,
  type HdriId,
  type LightingPresetId,
  type LightingState,
  type LightRole,
  type LightSpec,
  type Vec3,
} from '../doc/types';
import { MAX_SHADOW_CASTERS, type Level } from '../platform/quality';

export interface HdriCatalogEntry {
  id: HdriId;
  label: string;
  description: string;
}

export const HDRI_CATALOG: readonly HdriCatalogEntry[] = [
  { id: 'none', label: 'None', description: 'No environment map' },
  { id: 'studio', label: 'Studio', description: 'Neutral softbox reflections' },
  { id: 'golden', label: 'Golden Hour', description: 'Warm low sun and sky' },
  { id: 'overcast', label: 'Overcast', description: 'Soft diffused daylight' },
  { id: 'moonlight', label: 'Moonlight', description: 'Cool night sky glow' },
  { id: 'warm-room', label: 'Warm Room', description: 'Cozy indoor tungsten bounce' },
];

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

/**
 * Converts spherical coordinates (degrees) to a 3D position around `target`.
 * Azimuth 0° = +Z (front), +90° = +X (right), ±180° = -Z (back).
 * Elevation 0° = horizon, +90° = straight overhead (+Y).
 */
export function sphericalToVec3(
  azimuthDeg: number,
  elevationDeg: number,
  distance: number,
  target: Vec3 = [0, 0, 0],
): Vec3 {
  const az = azimuthDeg * DEG_TO_RAD;
  const el = elevationDeg * DEG_TO_RAD;
  const cosEl = Math.cos(el);
  return [
    target[0] + Math.sin(az) * cosEl * distance,
    target[1] + Math.sin(el) * distance,
    target[2] + Math.cos(az) * cosEl * distance,
  ];
}

/**
 * Converts a direction vector (from target toward light) to spherical angles in degrees.
 * Exact inverse of `sphericalToVec3`.
 */
export function vec3ToSpherical(dir: Vec3): { azimuthDeg: number; elevationDeg: number } {
  const len = Math.hypot(dir[0], dir[1], dir[2]);
  if (len < 1e-8) return { azimuthDeg: 0, elevationDeg: 0 };
  const nx = dir[0] / len;
  const ny = Math.max(-1, Math.min(1, dir[1] / len));
  const nz = dir[2] / len;
  const elevationDeg = Math.asin(ny) * RAD_TO_DEG;
  const azimuthDeg = Math.atan2(nx, nz) * RAD_TO_DEG;
  return { azimuthDeg, elevationDeg };
}

const ROLE_PRIORITY: Record<LightRole, number> = {
  key: 0,
  rim: 1,
  fill: 2,
  custom: 3,
};

/**
 * Picks up to `MAX_SHADOW_CASTERS[level]` enabled, shadow-casting non-area lights,
 * sorted deterministically by role priority (`key > rim > fill > custom`),
 * then intensity descending, then original order ascending.
 */
export function selectShadowCasterIds(lights: LightSpec[], level: Level): Set<string> {
  const cap = MAX_SHADOW_CASTERS[level];
  if (cap <= 0) return new Set();

  const candidates = lights
    .map((light, index) => ({ light, index }))
    .filter(({ light }) => light.enabled && light.castShadow && light.kind !== 'area');

  candidates.sort((a, b) => {
    const roleDiff = ROLE_PRIORITY[a.light.role] - ROLE_PRIORITY[b.light.role];
    if (roleDiff !== 0) return roleDiff;
    const intDiff = b.light.intensity - a.light.intensity;
    if (intDiff !== 0) return intDiff;
    return a.index - b.index;
  });

  return new Set(candidates.slice(0, cap).map((c) => c.light.id));
}

export interface LightingPresetDef {
  id: LightingPresetId;
  name: string;
  description: string;
  /** Two representative hex colors [primary, secondary] for UI preset cards. */
  swatches: [string, string];
  state: LightingState;
}

function makeLight(partial: Partial<LightSpec> & Pick<LightSpec, 'id' | 'name' | 'role'>): LightSpec {
  return {
    kind: 'directional',
    enabled: true,
    kelvin: 5500,
    intensity: 1,
    azimuthDeg: 0,
    elevationDeg: 35,
    distance: 6,
    castShadow: false,
    softness: 0.5,
    spotAngleDeg: 35,
    areaSize: [1.5, 1.5],
    ...partial,
  };
}

export const LIGHTING_PRESETS: Record<LightingPresetId, LightingPresetDef> = {
  'studio-3point': {
    id: 'studio-3point',
    name: 'Studio 3-Point',
    description: 'Balanced key, cool fill, and crisp rim',
    swatches: ['#fff2e0', '#b8d0ff'],
    state: createDefaultLighting(),
  },
  rembrandt: {
    id: 'rembrandt',
    name: 'Rembrandt',
    description: 'High 45° key with moody shadow side',
    swatches: ['#ffe8cc', '#5a6b8a'],
    state: {
      preset: 'rembrandt',
      lights: [
        makeLight({
          id: 'key',
          name: 'Key',
          role: 'key',
          kind: 'directional',
          kelvin: 5200,
          intensity: 2.5,
          azimuthDeg: 45,
          elevationDeg: 48,
          distance: 6,
          castShadow: true,
          softness: 0.4,
        }),
        makeLight({
          id: 'fill',
          name: 'Fill',
          role: 'fill',
          kind: 'directional',
          kelvin: 7600,
          intensity: 0.35,
          azimuthDeg: -55,
          elevationDeg: 18,
          distance: 6,
          softness: 0.75,
        }),
        makeLight({
          id: 'rim',
          name: 'Rim',
          role: 'rim',
          kind: 'directional',
          kelvin: 6200,
          intensity: 0.75,
          azimuthDeg: -140,
          elevationDeg: 34,
          distance: 6,
          softness: 0.45,
        }),
      ],
      hdri: { id: 'studio', intensity: 0.25, rotationDeg: 0, showBackground: false },
      ambientIntensity: 0.18,
    },
  },
  butterfly: {
    id: 'butterfly',
    name: 'Butterfly',
    description: 'High front glamour key with soft bounce below',
    swatches: ['#fff5ea', '#ffd9b8'],
    state: {
      preset: 'butterfly',
      lights: [
        makeLight({
          id: 'key',
          name: 'Key',
          role: 'key',
          kind: 'directional',
          kelvin: 5600,
          intensity: 2.35,
          azimuthDeg: 0,
          elevationDeg: 56,
          distance: 5.5,
          castShadow: true,
          softness: 0.48,
        }),
        makeLight({
          id: 'fill',
          name: 'Bounce',
          role: 'fill',
          kind: 'directional',
          kelvin: 5400,
          intensity: 0.7,
          azimuthDeg: 0,
          elevationDeg: -18,
          distance: 5.5,
          softness: 0.85,
        }),
        makeLight({
          id: 'rim',
          name: 'Rim',
          role: 'rim',
          kind: 'directional',
          kelvin: 6500,
          intensity: 0.85,
          azimuthDeg: 165,
          elevationDeg: 40,
          distance: 6,
          softness: 0.5,
        }),
      ],
      hdri: { id: 'studio', intensity: 0.35, rotationDeg: 0, showBackground: false },
      ambientIntensity: 0.25,
    },
  },
  split: {
    id: 'split',
    name: 'Split',
    description: 'Dramatic 90° side light with deep shadow',
    swatches: ['#fff0dd', '#222836'],
    state: {
      preset: 'split',
      lights: [
        makeLight({
          id: 'key',
          name: 'Side Key',
          role: 'key',
          kind: 'directional',
          kelvin: 5400,
          intensity: 2.7,
          azimuthDeg: 88,
          elevationDeg: 16,
          distance: 6,
          castShadow: true,
          softness: 0.25,
        }),
        makeLight({
          id: 'fill',
          name: 'Cool Fill',
          role: 'fill',
          kind: 'directional',
          kelvin: 8500,
          intensity: 0.15,
          azimuthDeg: -85,
          elevationDeg: 14,
          distance: 6,
          softness: 0.8,
        }),
      ],
      hdri: { id: 'none', intensity: 0, rotationDeg: 0, showBackground: false },
      ambientIntensity: 0.1,
    },
  },
  loop: {
    id: 'loop',
    name: 'Loop',
    description: 'Classic 30° portrait key with gentle fill',
    swatches: ['#fff4e6', '#c9d8f0'],
    state: {
      preset: 'loop',
      lights: [
        makeLight({
          id: 'key',
          name: 'Key',
          role: 'key',
          kind: 'directional',
          kelvin: 5500,
          intensity: 2.25,
          azimuthDeg: 30,
          elevationDeg: 35,
          distance: 6,
          castShadow: true,
          softness: 0.5,
        }),
        makeLight({
          id: 'fill',
          name: 'Fill',
          role: 'fill',
          kind: 'directional',
          kelvin: 6600,
          intensity: 0.65,
          azimuthDeg: -45,
          elevationDeg: 18,
          distance: 6,
          softness: 0.75,
        }),
        makeLight({
          id: 'rim',
          name: 'Rim',
          role: 'rim',
          kind: 'directional',
          kelvin: 6800,
          intensity: 0.9,
          azimuthDeg: -145,
          elevationDeg: 35,
          distance: 6,
          softness: 0.5,
        }),
      ],
      hdri: { id: 'studio', intensity: 0.4, rotationDeg: 0, showBackground: false },
      ambientIntensity: 0.3,
    },
  },
  rim: {
    id: 'rim',
    name: 'Rim / Backlit',
    description: 'Strong twin rear rims carving silhouette',
    swatches: ['#dce8ff', '#1c2029'],
    state: {
      preset: 'rim',
      lights: [
        makeLight({
          id: 'rim',
          name: 'Rim Right',
          role: 'rim',
          kind: 'directional',
          kelvin: 6400,
          intensity: 2.6,
          azimuthDeg: 155,
          elevationDeg: 32,
          distance: 5.5,
          castShadow: true,
          softness: 0.3,
        }),
        makeLight({
          id: 'rim-left',
          name: 'Rim Left',
          role: 'rim',
          kind: 'directional',
          kelvin: 7200,
          intensity: 2.2,
          azimuthDeg: -155,
          elevationDeg: 28,
          distance: 5.5,
          castShadow: false,
          softness: 0.35,
        }),
        makeLight({
          id: 'fill',
          name: 'Front Bounce',
          role: 'fill',
          kind: 'directional',
          kelvin: 5600,
          intensity: 0.25,
          azimuthDeg: 0,
          elevationDeg: 10,
          distance: 6,
          softness: 0.85,
        }),
      ],
      hdri: { id: 'none', intensity: 0, rotationDeg: 0, showBackground: false },
      ambientIntensity: 0.1,
    },
  },
  noir: {
    id: 'noir',
    name: 'Noir',
    description: 'Hard narrow spotlight and crisp back edge',
    swatches: ['#f4f7ff', '#121318'],
    state: {
      preset: 'noir',
      lights: [
        makeLight({
          id: 'key',
          name: 'Noir Spot',
          role: 'key',
          kind: 'spot',
          kelvin: 6000,
          intensity: 3.1,
          azimuthDeg: 62,
          elevationDeg: 38,
          distance: 5,
          castShadow: true,
          softness: 0.12,
          spotAngleDeg: 32,
        }),
        makeLight({
          id: 'rim',
          name: 'Back Rim',
          role: 'rim',
          kind: 'directional',
          kelvin: 7400,
          intensity: 1.4,
          azimuthDeg: -150,
          elevationDeg: 30,
          distance: 6,
          castShadow: false,
          softness: 0.2,
        }),
      ],
      hdri: { id: 'none', intensity: 0, rotationDeg: 0, showBackground: false },
      ambientIntensity: 0.06,
    },
  },
  'golden-hour': {
    id: 'golden-hour',
    name: 'Golden Hour',
    description: 'Low warm sun with cool sky bounce',
    swatches: ['#ffae52', '#7ba7e8'],
    state: {
      preset: 'golden-hour',
      lights: [
        makeLight({
          id: 'key',
          name: 'Low Sun',
          role: 'key',
          kind: 'directional',
          kelvin: 3200,
          intensity: 3.2,
          azimuthDeg: 72,
          elevationDeg: 14,
          distance: 8,
          castShadow: true,
          softness: 0.42,
        }),
        makeLight({
          id: 'fill',
          name: 'Sky Bounce',
          role: 'fill',
          kind: 'directional',
          kelvin: 8500,
          intensity: 0.65,
          azimuthDeg: -105,
          elevationDeg: 45,
          distance: 6,
          softness: 0.85,
        }),
      ],
      hdri: { id: 'golden', intensity: 0.75, rotationDeg: 0, showBackground: false },
      ambientIntensity: 0.35,
    },
  },
  overcast: {
    id: 'overcast',
    name: 'Overcast',
    description: 'Broad overhead softbox daylight',
    swatches: ['#dbe5f2', '#9fb0c7'],
    state: {
      preset: 'overcast',
      lights: [
        makeLight({
          id: 'key',
          name: 'Sky Dome',
          role: 'key',
          kind: 'area',
          kelvin: 6800,
          intensity: 1.8,
          azimuthDeg: 10,
          elevationDeg: 72,
          distance: 4.5,
          castShadow: false,
          softness: 0.9,
          areaSize: [4, 4],
        }),
        makeLight({
          id: 'fill',
          name: 'Ground Bounce',
          role: 'fill',
          kind: 'directional',
          kelvin: 6400,
          intensity: 0.45,
          azimuthDeg: -35,
          elevationDeg: 15,
          distance: 6,
          softness: 0.85,
        }),
      ],
      hdri: { id: 'overcast', intensity: 0.95, rotationDeg: 0, showBackground: false },
      ambientIntensity: 0.6,
    },
  },
  neon: {
    id: 'neon',
    name: 'Neon',
    description: 'Two-tone cyan and magenta gel crosslight',
    swatches: ['#00e5ff', '#ff2a85'],
    state: {
      preset: 'neon',
      lights: [
        makeLight({
          id: 'key',
          name: 'Cyan Key',
          role: 'key',
          kind: 'directional',
          kelvin: 7500,
          color: '#00e5ff',
          intensity: 2.8,
          azimuthDeg: 68,
          elevationDeg: 20,
          distance: 5.5,
          castShadow: true,
          softness: 0.32,
        }),
        makeLight({
          id: 'rim',
          name: 'Magenta Rim',
          role: 'rim',
          kind: 'directional',
          kelvin: 4500,
          color: '#ff2a85',
          intensity: 2.6,
          azimuthDeg: -115,
          elevationDeg: 24,
          distance: 5.5,
          castShadow: true,
          softness: 0.38,
        }),
      ],
      hdri: { id: 'none', intensity: 0, rotationDeg: 0, showBackground: false },
      ambientIntensity: 0.08,
    },
  },
  campfire: {
    id: 'campfire',
    name: 'Campfire',
    description: 'Low ember glow against cool night air',
    swatches: ['#ff7a29', '#4a6b99'],
    state: {
      preset: 'campfire',
      lights: [
        makeLight({
          id: 'key',
          name: 'Firelight',
          role: 'key',
          kind: 'point',
          kelvin: 2000,
          intensity: 3.4,
          azimuthDeg: 28,
          elevationDeg: -18,
          distance: 2.2,
          castShadow: true,
          softness: 0.55,
        }),
        makeLight({
          id: 'fill',
          name: 'Night Fill',
          role: 'fill',
          kind: 'directional',
          kelvin: 8800,
          intensity: 0.3,
          azimuthDeg: -135,
          elevationDeg: 45,
          distance: 6,
          softness: 0.8,
        }),
      ],
      hdri: { id: 'warm-room', intensity: 0.22, rotationDeg: 0, showBackground: false },
      ambientIntensity: 0.1,
    },
  },
  moonlight: {
    id: 'moonlight',
    name: 'Moonlight',
    description: 'Crisp silver-blue night key and rim',
    swatches: ['#9ec2ff', '#283652'],
    state: {
      preset: 'moonlight',
      lights: [
        makeLight({
          id: 'key',
          name: 'Moon Key',
          role: 'key',
          kind: 'directional',
          kelvin: 8500,
          intensity: 2.0,
          azimuthDeg: -55,
          elevationDeg: 54,
          distance: 7,
          castShadow: true,
          softness: 0.3,
        }),
        makeLight({
          id: 'rim',
          name: 'Cool Rim',
          role: 'rim',
          kind: 'directional',
          kelvin: 9500,
          intensity: 1.1,
          azimuthDeg: 140,
          elevationDeg: 32,
          distance: 6,
          softness: 0.4,
        }),
      ],
      hdri: { id: 'moonlight', intensity: 0.5, rotationDeg: 0, showBackground: false },
      ambientIntensity: 0.16,
    },
  },
};

export const LIGHTING_PRESET_LIST: readonly LightingPresetDef[] = LIGHTING_PRESET_IDS.map(
  (id) => LIGHTING_PRESETS[id],
);

export function clonePresetLighting(presetId: LightingPresetId): LightingState {
  const src = LIGHTING_PRESETS[presetId].state;
  return {
    preset: src.preset,
    lights: src.lights.map((l) => ({
      ...l,
      areaSize: [l.areaSize[0], l.areaSize[1]],
    })),
    hdri: { ...src.hdri },
    ambientIntensity: src.ambientIntensity,
  };
}
