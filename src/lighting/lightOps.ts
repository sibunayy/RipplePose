import type { HdriState, LightKind, LightSpec, LightingPresetId, SceneDoc, Vec3 } from '../doc/types';
import { clonePresetLighting, vec3ToSpherical } from './presets';

export const MAX_LIGHTS = 8;

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function clamp(v: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

function wrapAzimuth(v: number, fallback: number): number {
  if (!Number.isFinite(v)) return fallback;
  if (v >= -180 && v <= 180) return v;
  const wrapped = ((((v + 180) % 360) + 360) % 360) - 180;
  return wrapped === -180 && v > 0 ? 180 : wrapped;
}

function wrapDeg360(v: number, fallback: number): number {
  if (!Number.isFinite(v)) return fallback;
  return ((v % 360) + 360) % 360;
}

export function applyLightingPreset(doc: SceneDoc, presetId: LightingPresetId): void {
  doc.lighting = clonePresetLighting(presetId);
}

export function updateLight(
  doc: SceneDoc,
  lightId: string,
  patch: Partial<Omit<LightSpec, 'id'>>,
): void {
  const light = doc.lighting.lights.find((l) => l.id === lightId);
  if (!light) return;

  if (patch.name !== undefined) {
    const trimmed = patch.name.trim();
    if (trimmed) light.name = trimmed;
  }
  if (patch.role !== undefined) light.role = patch.role;
  if (patch.kind !== undefined) light.kind = patch.kind;
  if (patch.enabled !== undefined) light.enabled = Boolean(patch.enabled);
  if (patch.kelvin !== undefined) light.kelvin = clamp(patch.kelvin, 1800, 12000, light.kelvin);
  if (patch.intensity !== undefined) light.intensity = clamp(patch.intensity, 0, 10, light.intensity);
  if (patch.azimuthDeg !== undefined) light.azimuthDeg = wrapAzimuth(patch.azimuthDeg, light.azimuthDeg);
  if (patch.elevationDeg !== undefined) light.elevationDeg = clamp(patch.elevationDeg, -45, 90, light.elevationDeg);
  if (patch.distance !== undefined) light.distance = clamp(patch.distance, 0.8, 12, light.distance);
  if (patch.castShadow !== undefined) light.castShadow = Boolean(patch.castShadow);
  if (patch.softness !== undefined) light.softness = clamp(patch.softness, 0, 1, light.softness);
  if (patch.spotAngleDeg !== undefined) light.spotAngleDeg = clamp(patch.spotAngleDeg, 10, 85, light.spotAngleDeg);
  if (patch.areaSize !== undefined) {
    light.areaSize = [
      clamp(patch.areaSize[0], 0.3, 6, light.areaSize[0]),
      clamp(patch.areaSize[1], 0.3, 6, light.areaSize[1]),
    ];
  }
  if ('color' in patch) {
    if (typeof patch.color === 'string' && HEX_COLOR_RE.test(patch.color)) {
      light.color = patch.color.toLowerCase();
    } else if (patch.color === undefined) {
      delete light.color;
    }
  }

  doc.lighting.preset = 'custom';
}

export function addLight(doc: SceneDoc, kind: LightKind = 'directional'): LightSpec | null {
  if (doc.lighting.lights.length >= MAX_LIGHTS) return null;

  const existingIds = new Set(doc.lighting.lights.map((l) => l.id));
  let n = 1;
  while (existingIds.has(`light-${n}`)) n++;

  const created: LightSpec = {
    id: `light-${n}`,
    name: `Light ${n}`,
    role: 'custom',
    kind,
    enabled: true,
    kelvin: 5500,
    intensity: 1.5,
    azimuthDeg: 25,
    elevationDeg: 35,
    distance: kind === 'point' ? 3 : 6,
    castShadow: false,
    softness: 0.5,
    spotAngleDeg: 38,
    areaSize: [1.5, 1.5],
  };

  doc.lighting.lights.push(created);
  doc.lighting.preset = 'custom';
  return created;
}

export function removeLight(doc: SceneDoc, lightId: string): boolean {
  const idx = doc.lighting.lights.findIndex((l) => l.id === lightId);
  if (idx === -1) return false;
  doc.lighting.lights.splice(idx, 1);
  doc.lighting.preset = 'custom';
  return true;
}

export function setHdri(doc: SceneDoc, patch: Partial<HdriState>): void {
  const hdri = doc.lighting.hdri;
  if (patch.id !== undefined) hdri.id = patch.id;
  if (patch.intensity !== undefined) hdri.intensity = clamp(patch.intensity, 0, 3, hdri.intensity);
  if (patch.rotationDeg !== undefined) hdri.rotationDeg = wrapDeg360(patch.rotationDeg, hdri.rotationDeg);
  if (patch.showBackground !== undefined) hdri.showBackground = Boolean(patch.showBackground);
}

export function setAmbientIntensity(doc: SceneDoc, intensity: number): void {
  doc.lighting.ambientIntensity = clamp(intensity, 0, 2, doc.lighting.ambientIntensity);
  doc.lighting.preset = 'custom';
}

function normalizeVec3(v: Vec3): Vec3 | null {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len < 1e-8) return null;
  return [v[0] / len, v[1] / len, v[2] / len];
}

/**
 * Computes spherical angles (`azimuthDeg`, `elevationDeg`) for `light` so that a surface
 * at `hitPoint` with `hitNormal` catches a pleasing key/specular highlight toward `cameraPos`.
 */
export function aimLightFromHit(
  light: LightSpec,
  hitPoint: Vec3,
  hitNormal: Vec3,
  cameraPos: Vec3,
): { azimuthDeg: number; elevationDeg: number } {
  const V = normalizeVec3([
    cameraPos[0] - hitPoint[0],
    cameraPos[1] - hitPoint[1],
    cameraPos[2] - hitPoint[2],
  ]);
  let N = normalizeVec3(hitNormal);
  if (!V || !N) {
    return { azimuthDeg: light.azimuthDeg, elevationDeg: light.elevationDeg };
  }

  let dotNV = N[0] * V[0] + N[1] * V[1] + N[2] * V[2];
  if (dotNV < 0) {
    N = [-N[0], -N[1], -N[2]];
    dotNV = -dotNV;
  }

  const R: Vec3 = [
    2 * dotNV * N[0] - V[0],
    2 * dotNV * N[1] - V[1],
    2 * dotNV * N[2] - V[2],
  ];

  const L = normalizeVec3([
    0.85 * N[0] + 0.15 * R[0],
    0.85 * N[1] + 0.15 * R[1],
    0.85 * N[2] + 0.15 * R[2],
  ]);
  if (!L) {
    return { azimuthDeg: light.azimuthDeg, elevationDeg: light.elevationDeg };
  }

  const { azimuthDeg, elevationDeg } = vec3ToSpherical(L);
  return {
    azimuthDeg: wrapAzimuth(azimuthDeg, light.azimuthDeg),
    elevationDeg: clamp(elevationDeg, -45, 90, light.elevationDeg),
  };
}
