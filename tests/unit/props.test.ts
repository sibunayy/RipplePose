import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { PROP_KINDS } from '../../src/doc/types';
import { getSharedClayMaterial, PROP_VARIANT_COLORS } from '../../src/scene/material';
import {
  buildPropGroup,
  PROP_CATEGORIES,
  PROP_LIBRARY,
  PROP_LIST,
} from '../../src/scene/props';

function countTriangles(group: THREE.Group): number {
  let tris = 0;
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const geo = mesh.geometry;
    if (geo.index) {
      tris += geo.index.count / 3;
    } else {
      const pos = geo.getAttribute('position');
      if (pos) tris += pos.count / 3;
    }
  });
  return tris;
}

describe('PROP_LIBRARY & buildPropGroup', () => {
  it('defines all 22 PROP_KINDS in PROP_LIBRARY while moving hat & glasses out of the Props picker', () => {
    // Legacy hat & glasses moved to Body → Clothing & Wearables (QOL-10), leaving 20 picker props.
    expect(PROP_LIST).toHaveLength(PROP_KINDS.length - 2);
    const pickerIds = new Set(PROP_LIST.map((p) => p.id));
    expect(pickerIds.has('hat')).toBe(false);
    expect(pickerIds.has('glasses')).toBe(false);

    const categoryIds = new Set(PROP_CATEGORIES.map((c) => c.id));
    expect(categoryIds.has('wearable')).toBe(false);
    for (const spec of PROP_LIST) {
      expect(categoryIds.has(spec.category)).toBe(true);
    }

    for (const kind of PROP_KINDS) {
      const spec = PROP_LIBRARY[kind];
      expect(spec, `missing prop ${kind}`).toBeDefined();
      expect(spec.id).toBe(kind);
      expect(spec.label.length).toBeGreaterThan(0);
      expect(spec.defaultPosition[1]).toBe(0);
      expect(spec.defaultScale).toEqual([1, 1, 1]);
    }
  });

  it('builds every prop with <= 1500 triangles, shadow flags, and finite floor-resting bounds', () => {
    const box = new THREE.Box3();
    const size = new THREE.Vector3();

    for (const kind of PROP_KINDS) {
      const { group, dispose } = buildPropGroup(kind);
      let meshCount = 0;
      group.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        meshCount++;
        expect(mesh.castShadow).toBe(true);
        expect(mesh.receiveShadow).toBe(true);
      });
      expect(meshCount, `${kind} should contain at least one mesh`).toBeGreaterThan(0);

      const tris = countTriangles(group);
      expect(tris, `${kind} triangle count (${tris})`).toBeGreaterThan(0);
      expect(tris, `${kind} triangle count (${tris})`).toBeLessThanOrEqual(1500);

      group.updateMatrixWorld(true);
      box.setFromObject(group);
      expect(Number.isFinite(box.min.x) && Number.isFinite(box.max.x)).toBe(true);
      expect(Number.isFinite(box.min.y) && Number.isFinite(box.max.y)).toBe(true);
      expect(Number.isFinite(box.min.z) && Number.isFinite(box.max.z)).toBe(true);
      expect(Math.abs(box.min.y), `${kind} min.y should rest at 0`).toBeLessThanOrEqual(1e-4);

      box.getSize(size);
      expect(size.x).toBeGreaterThan(0);
      expect(size.y).toBeGreaterThan(0);
      expect(size.z).toBeGreaterThan(0);

      dispose();
    }
  });

  it('uses shared clay materials matching the mannequin and never disposes them on prop unmount', () => {
    const main = getSharedClayMaterial(0);
    expect(`#${main.color.getHexString()}`).toBe(PROP_VARIANT_COLORS[0]);
    expect(main.roughness).toBe(0.85);
    expect(main.metalness).toBe(0);
    expect(PROP_VARIANT_COLORS.length).toBeGreaterThanOrEqual(5);

    // Negative and out-of-range variants wrap cleanly without throwing.
    expect(getSharedClayMaterial(-1)).toBe(getSharedClayMaterial(PROP_VARIANT_COLORS.length - 1));
    expect(getSharedClayMaterial(PROP_VARIANT_COLORS.length)).toBe(main);

    const a = buildPropGroup('sword', 1);
    const b = buildPropGroup('shield', 1);

    let matA: THREE.Material | undefined;
    a.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) matA = (o as THREE.Mesh).material as THREE.Material;
    });
    let matB: THREE.Material | undefined;
    b.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) matB = (o as THREE.Mesh).material as THREE.Material;
    });

    expect(matA).toBe(matB);
    const spy = vi.spyOn(matA!, 'dispose');
    a.dispose();
    expect(spy).not.toHaveBeenCalled();

    // Second prop still uses the exact live shared material.
    b.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        expect((o as THREE.Mesh).material).toBe(getSharedClayMaterial(1));
      }
    });
    spy.mockRestore();
    b.dispose();
  });
});
