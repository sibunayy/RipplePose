import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ENVIRONMENT_IDS } from '../../src/doc/types';
import {
  ENVIRONMENT_LIST,
  ENVIRONMENT_META,
  buildEnvironment,
} from '../../src/scene/environments';

/** Central character posing volume: x in [-1, 1], z in [-1, 1], y > 0.05. */
const STAGE_BOX = new THREE.Box3(
  new THREE.Vector3(-1, 0.05, -1),
  new THREE.Vector3(1, 3.0, 1),
);

function collectMeshes(root: THREE.Object3D): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = [];
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) meshes.push(mesh);
  });
  return meshes;
}

describe('procedural environments', () => {
  it('defines metadata for all 8 ENVIRONMENT_IDS', () => {
    expect(ENVIRONMENT_IDS).toHaveLength(8);
    expect(ENVIRONMENT_LIST.map((m) => m.id)).toEqual([...ENVIRONMENT_IDS]);

    for (const id of ENVIRONMENT_IDS) {
      const meta = ENVIRONMENT_META[id];
      expect(meta).toBeDefined();
      expect(meta.id).toBe(id);
      expect(meta.label.trim().length).toBeGreaterThan(0);
      const words = meta.description.trim().split(/\s+/);
      expect(words.length).toBeGreaterThanOrEqual(3);
      expect(words.length).toBeLessThanOrEqual(5);
      expect(meta.backgroundColor).toMatch(/^#[0-9a-f]{6}$/i);
      expect(meta.ambientTint).toMatch(/^#[0-9a-f]{6}$/i);
      expect(meta.ambientIntensity).toBeGreaterThan(0);
      expect(typeof meta.defaultGrid).toBe('boolean');
    }
  });

  it.each(ENVIRONMENT_IDS)(
    '%s builds <= 2000 triangles, has finite bounds, and leaves central posing stage unobstructed',
    (id) => {
      const built = buildEnvironment(id);
      expect(built.meta).toBe(ENVIRONMENT_META[id]);
      expect(built.triangleCount).toBeLessThanOrEqual(2000);

      const meshes = collectMeshes(built.group);
      if (id === 'none' || id === 'grid') {
        expect(meshes).toHaveLength(0);
        expect(built.triangleCount).toBe(0);
      } else {
        expect(meshes.length).toBeGreaterThan(0);
        expect(built.triangleCount).toBeGreaterThan(0);
      }

      built.group.updateMatrixWorld(true);
      const meshBox = new THREE.Box3();

      for (const mesh of meshes) {
        expect(mesh.receiveShadow).toBe(true);

        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) {
          const std = mat as THREE.MeshStandardMaterial;
          expect(std.map).toBeNull();
        }

        meshBox.setFromObject(mesh);
        expect(Number.isFinite(meshBox.min.x)).toBe(true);
        expect(Number.isFinite(meshBox.min.y)).toBe(true);
        expect(Number.isFinite(meshBox.min.z)).toBe(true);
        expect(Number.isFinite(meshBox.max.x)).toBe(true);
        expect(Number.isFinite(meshBox.max.y)).toBe(true);
        expect(Number.isFinite(meshBox.max.z)).toBe(true);

        expect(meshBox.intersectsBox(STAGE_BOX)).toBe(false);
      }

      built.dispose();
    },
  );

  it.each(ENVIRONMENT_IDS)(
    '%s dispose() releases every geometry and material cleanly and is idempotent',
    (id) => {
      const built = buildEnvironment(id);
      const meshes = collectMeshes(built.group);

      const geometries = new Set<THREE.BufferGeometry>();
      const materials = new Set<THREE.Material>();
      for (const mesh of meshes) {
        geometries.add(mesh.geometry);
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) materials.add(mat);
      }

      const geoSpies = [...geometries].map((g) => vi.spyOn(g, 'dispose'));
      const matSpies = [...materials].map((m) => vi.spyOn(m, 'dispose'));

      expect(() => built.dispose()).not.toThrow();
      for (const spy of geoSpies) expect(spy).toHaveBeenCalledTimes(1);
      for (const spy of matSpies) expect(spy).toHaveBeenCalledTimes(1);

      // Calling dispose() again should be safe and not double-dispose.
      expect(() => built.dispose()).not.toThrow();
      for (const spy of geoSpies) expect(spy).toHaveBeenCalledTimes(1);
      for (const spy of matSpies) expect(spy).toHaveBeenCalledTimes(1);
    },
  );
});
