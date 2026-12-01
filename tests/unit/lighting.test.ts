import { describe, expect, it } from 'vitest';
import { createDefaultDoc } from '../../src/doc/defaults';
import { parseSceneDoc } from '../../src/doc/schema';
import { LIGHTING_PRESET_IDS, type LightSpec } from '../../src/doc/types';
import { kelvinToHex, kelvinToRgb, lightColorHex } from '../../src/lighting/kelvin';
import {
  MAX_LIGHTS,
  addLight,
  aimLightFromHit,
  applyLightingPreset,
  removeLight,
  setAmbientIntensity,
  setHdri,
  updateLight,
} from '../../src/lighting/lightOps';
import {
  HDRI_CATALOG,
  LIGHTING_PRESETS,
  LIGHTING_PRESET_LIST,
  clonePresetLighting,
  selectShadowCasterIds,
  sphericalToVec3,
  vec3ToSpherical,
} from '../../src/lighting/presets';
import { MAX_SHADOW_CASTERS } from '../../src/platform/quality';

describe('kelvin color conversion', () => {
  it('produces warm orange at 1800K, near-white at 5600K, and cool blue at 10000K', () => {
    const [r1800, g1800, b1800] = kelvinToRgb(1800);
    expect(r1800).toBe(1);
    expect(g1800).toBeGreaterThan(0.35);
    expect(g1800).toBeLessThan(0.65);
    expect(b1800).toBe(0);
    expect(kelvinToHex(1800)).toMatch(/^#ff[0-9a-f]{2}00$/);

    const [r5600, g5600, b5600] = kelvinToRgb(5600);
    expect(r5600).toBeGreaterThan(0.9);
    expect(g5600).toBeGreaterThan(0.9);
    expect(b5600).toBeGreaterThan(0.85);
    expect(kelvinToHex(5600)).toMatch(/^#[0-9a-f]{6}$/);

    const [r10000, g10000, b10000] = kelvinToRgb(10000);
    expect(b10000).toBe(1);
    expect(r10000).toBeLessThan(g10000);
    expect(g10000).toBeLessThan(b10000);
  });

  it('prefers valid #rrggbb color overrides over kelvin', () => {
    expect(lightColorHex({ kelvin: 5500, color: '#00E5FF' })).toBe('#00e5ff');
    expect(lightColorHex({ kelvin: 5500, color: 'not-a-color' })).toBe(kelvinToHex(5500));
    expect(lightColorHex({ kelvin: 3200 })).toBe(kelvinToHex(3200));
  });
});

describe('lighting presets & HDRI catalog', () => {
  it('defines all 12 distinct presets that survive parseSceneDoc round-trip', () => {
    expect(LIGHTING_PRESET_LIST).toHaveLength(12);
    expect(HDRI_CATALOG).toHaveLength(6);

    const serialized = new Set<string>();
    for (const id of LIGHTING_PRESET_IDS) {
      const def = LIGHTING_PRESETS[id];
      expect(def.id).toBe(id);
      expect(def.swatches).toHaveLength(2);

      const doc = createDefaultDoc();
      applyLightingPreset(doc, id);
      const parsed = parseSceneDoc(JSON.parse(JSON.stringify(doc)));
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(parsed.doc.lighting.preset).toBe(id);
        expect(parsed.doc.lighting.lights.length).toBe(def.state.lights.length);
        expect(parsed.doc.lighting.hdri).toEqual(def.state.hdri);
      }

      serialized.add(JSON.stringify({ ...def.state, preset: 'cmp' }));
    }

    expect(serialized.size).toBe(12);
  });

  it('clonePresetLighting returns an independent copy', () => {
    const a = clonePresetLighting('neon');
    const b = clonePresetLighting('neon');
    a.lights[0]!.intensity = 9.9;
    a.lights[0]!.areaSize[0] = 5;
    a.hdri.intensity = 2.5;
    expect(b.lights[0]!.intensity).not.toBe(9.9);
    expect(b.lights[0]!.areaSize[0]).not.toBe(5);
    expect(b.hdri.intensity).not.toBe(2.5);
  });
});

describe('selectShadowCasterIds', () => {
  const makeTestLight = (overrides: Partial<LightSpec>): LightSpec => ({
    id: 'l',
    name: 'L',
    role: 'custom',
    kind: 'directional',
    enabled: true,
    kelvin: 5500,
    intensity: 1,
    azimuthDeg: 0,
    elevationDeg: 35,
    distance: 6,
    castShadow: true,
    softness: 0.5,
    spotAngleDeg: 35,
    areaSize: [1.5, 1.5],
    ...overrides,
  });

  it('respects MAX_SHADOW_CASTERS, ignores disabled & area lights, and prioritizes key > rim > fill > custom', () => {
    const lights: LightSpec[] = [
      makeTestLight({ id: 'custom-bright', role: 'custom', intensity: 9 }),
      makeTestLight({ id: 'fill-1', role: 'fill', intensity: 5 }),
      makeTestLight({ id: 'area-key', role: 'key', kind: 'area', intensity: 10 }),
      makeTestLight({ id: 'disabled-key', role: 'key', enabled: false, intensity: 10 }),
      makeTestLight({ id: 'rim-1', role: 'rim', intensity: 2 }),
      makeTestLight({ id: 'key-1', role: 'key', intensity: 1.5 }),
    ];

    const low = selectShadowCasterIds(lights, 'low');
    expect(low.size).toBe(MAX_SHADOW_CASTERS.low);
    expect([...low]).toEqual(['key-1']);

    const medium = selectShadowCasterIds(lights, 'medium');
    expect(medium.size).toBe(MAX_SHADOW_CASTERS.medium);
    expect([...medium]).toEqual(['key-1', 'rim-1']);

    const high = selectShadowCasterIds(lights, 'high');
    expect(high.size).toBe(MAX_SHADOW_CASTERS.high);
    expect([...high]).toEqual(['key-1', 'rim-1', 'fill-1']);

    const ultra = selectShadowCasterIds(lights, 'ultra');
    expect(ultra.size).toBe(MAX_SHADOW_CASTERS.ultra);
    expect([...ultra]).toEqual(['key-1', 'rim-1', 'fill-1', 'custom-bright']);
  });
});

describe('spherical coordinates & aimLightFromHit', () => {
  it('round-trips sphericalToVec3 and vec3ToSpherical across quadrants', () => {
    const cases = [
      { az: 0, el: 0 },
      { az: 45, el: 35 },
      { az: -120, el: 22 },
      { az: 165, el: -30 },
      { az: -45, el: 75 },
    ];
    for (const { az, el } of cases) {
      const p = sphericalToVec3(az, el, 5, [1, 2, -1]);
      const dir: [number, number, number] = [p[0] - 1, p[1] - 2, p[2] + 1];
      const back = vec3ToSpherical(dir);
      expect(back.azimuthDeg).toBeCloseTo(az, 5);
      expect(back.elevationDeg).toBeCloseTo(el, 5);
    }

    expect(sphericalToVec3(0, 0, 4)).toEqual([0, 0, 4]);
    expect(sphericalToVec3(90, 0, 4)[0]).toBeCloseTo(4, 6);
    expect(sphericalToVec3(90, 0, 4)[2]).toBeCloseTo(0, 6);
    expect(sphericalToVec3(0, 90, 4)[1]).toBeCloseTo(4, 6);
  });

  it('aims light sensibly from surface hit normals', () => {
    const dummy = createDefaultDoc().lighting.lights[0]!;
    const cam: [number, number, number] = [0, 1, 3];

    const front = aimLightFromHit(dummy, [0, 1, 0], [0, 0, 1], cam);
    expect(Math.abs(front.azimuthDeg)).toBeLessThan(1);
    expect(Math.abs(front.elevationDeg)).toBeLessThan(1);

    const right = aimLightFromHit(dummy, [0.5, 1, 0], [1, 0, 0], [1.5, 1, 3]);
    expect(right.azimuthDeg).toBeGreaterThan(45);

    const top = aimLightFromHit(dummy, [0, 1.8, 0], [0, 1, 0], [0, 2.5, 3]);
    expect(top.elevationDeg).toBeGreaterThan(60);
  });
});

describe('lightOps mutations', () => {
  it('caps addLight at 8, removes lights, clamps updateLight, and wraps HDRI rotation', () => {
    const doc = createDefaultDoc();
    expect(doc.lighting.lights).toHaveLength(3);

    const addedIds: string[] = [];
    while (doc.lighting.lights.length < MAX_LIGHTS) {
      const created = addLight(doc, 'spot');
      expect(created).not.toBeNull();
      addedIds.push(created!.id);
    }
    expect(doc.lighting.lights).toHaveLength(MAX_LIGHTS);
    expect(doc.lighting.preset).toBe('custom');
    expect(addLight(doc, 'point')).toBeNull();

    const targetId = addedIds[0]!;
    updateLight(doc, targetId, {
      kelvin: 500,
      intensity: 99,
      azimuthDeg: 270,
      elevationDeg: -80,
      distance: 0.1,
      softness: 4,
      spotAngleDeg: 150,
      areaSize: [0.05, 12],
    });
    const updated = doc.lighting.lights.find((l) => l.id === targetId)!;
    expect(updated.kelvin).toBe(1800);
    expect(updated.intensity).toBe(10);
    expect(updated.azimuthDeg).toBe(-90);
    expect(updated.elevationDeg).toBe(-45);
    expect(updated.distance).toBe(0.8);
    expect(updated.softness).toBe(1);
    expect(updated.spotAngleDeg).toBe(85);
    expect(updated.areaSize).toEqual([0.3, 6]);

    expect(removeLight(doc, targetId)).toBe(true);
    expect(removeLight(doc, 'missing')).toBe(false);
    expect(doc.lighting.lights).toHaveLength(MAX_LIGHTS - 1);

    setHdri(doc, { intensity: 9, rotationDeg: -45 });
    expect(doc.lighting.hdri.intensity).toBe(3);
    expect(doc.lighting.hdri.rotationDeg).toBe(315);

    setAmbientIntensity(doc, 5);
    expect(doc.lighting.ambientIntensity).toBe(2);
  });
});
