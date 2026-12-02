import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { PropKind } from '../../src/doc/types';
import { getSharedClayMaterial, PROP_VARIANT_COLORS } from '../../src/scene/material';
import {
  applyPropClayVariant,
  disposePropInstance,
  loadPropGlb,
  propGlbUrl,
} from '../../src/scene/propLoader';
import { isGlbPropKind, PROP_GLB_KINDS } from '../../src/scene/props';

interface PropsManifest {
  version: number;
  props: Array<{ id: string; file: string; pivotKind: 'grip' | 'floor' }>;
}

function linearLuminance(c: THREE.Color): number {
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}

describe('PROP_GLB_KINDS & isGlbPropKind', () => {
  it('matches all 14 entries in public/models/props.manifest.json 1-to-1', () => {
    const manifestPath = resolve(process.cwd(), 'public/models/props.manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as PropsManifest;

    expect(manifest.props).toHaveLength(14);
    expect(PROP_GLB_KINDS.size).toBe(14);

    const manifestIds = new Set(manifest.props.map((p) => p.id));
    expect(manifestIds.size).toBe(14);

    for (const id of manifestIds) {
      expect(PROP_GLB_KINDS.has(id as PropKind), `PROP_GLB_KINDS missing "${id}"`).toBe(true);
    }
    for (const kind of PROP_GLB_KINDS) {
      expect(manifestIds.has(kind), `props.manifest.json missing "${kind}"`).toBe(true);
    }
  });

  it('classifies GLB props vs procedural primitives and legacy wearables accurately', () => {
    expect(isGlbPropKind('sword')).toBe(true);
    expect(isGlbPropKind('chair')).toBe(true);
    expect(isGlbPropKind('umbrella')).toBe(true);
    expect(isGlbPropKind('bench')).toBe(true);

    expect(isGlbPropKind('cube')).toBe(false);
    expect(isGlbPropKind('sphere')).toBe(false);
    expect(isGlbPropKind('cylinder')).toBe(false);
    expect(isGlbPropKind('cone')).toBe(false);
    expect(isGlbPropKind('stairs')).toBe(false);
    expect(isGlbPropKind('wall')).toBe(false);
    expect(isGlbPropKind('hat')).toBe(false);
    expect(isGlbPropKind('glasses')).toBe(false);
  });

  it('returns null from loadPropGlb for non-GLB prop kinds and resolves BASE_URL for GLB paths', async () => {
    await expect(loadPropGlb('cube')).resolves.toBeNull();
    expect(propGlbUrl('sword')).toMatch(/models\/props\/sword\.glb$/);
  });
});

describe('applyPropClayVariant', () => {
  it('updates material colours across all 5 swatches while preserving relative multi-shade contrast', () => {
    const group = new THREE.Group();
    const geoA = new THREE.BoxGeometry(0.1, 0.1, 0.1);
    const geoB = new THREE.BoxGeometry(0.1, 0.1, 0.1);
    const geoC = new THREE.BoxGeometry(0.1, 0.1, 0.1);

    // Baked neutral clay tones from build-props.ts: clay_deep < clay_mid < clay_light
    const matDark = new THREE.MeshStandardMaterial({ color: '#96918a', roughness: 0.72, metalness: 0 });
    const matMid = new THREE.MeshStandardMaterial({ color: '#d8d5cf', roughness: 0.72, metalness: 0 });
    const matLight = new THREE.MeshStandardMaterial({ color: '#e6e3dd', roughness: 0.72, metalness: 0 });

    group.add(
      new THREE.Mesh(geoA, matDark),
      new THREE.Mesh(geoB, matMid),
      new THREE.Mesh(geoC, matLight),
    );

    const midHexes: string[] = [];

    for (let v = 0; v < PROP_VARIANT_COLORS.length; v++) {
      applyPropClayVariant(group, v);

      const lumDark = linearLuminance(matDark.color);
      const lumMid = linearLuminance(matMid.color);
      const lumLight = linearLuminance(matLight.color);

      expect(lumDark, `variant ${v}: dark stays darker than mid`).toBeLessThan(lumMid);
      expect(lumMid, `variant ${v}: mid stays darker than light`).toBeLessThan(lumLight);

      // Neutral mid tone (#d8d5cf, baseShade ≈ 1.0) should land cleanly on the swatch hex.
      const expected = new THREE.Color(PROP_VARIANT_COLORS[v]!);
      expect(matMid.color.r).toBeCloseTo(expected.r, 3);
      expect(matMid.color.g).toBeCloseTo(expected.g, 3);
      expect(matMid.color.b).toBeCloseTo(expected.b, 3);

      midHexes.push(matMid.color.getHexString());
    }

    // All 5 swatches produce distinct colours.
    expect(new Set(midHexes).size).toBe(PROP_VARIANT_COLORS.length);

    // Switching repeatedly back to variant 0 produces zero colour drift.
    const firstVariantHex = midHexes[0]!;
    applyPropClayVariant(group, 0);
    expect(matMid.color.getHexString()).toBe(firstVariantHex);
    expect(typeof matDark.userData.baseShade).toBe('number');
    expect(matDark.userData.baseShade).toBeLessThan(matMid.userData.baseShade);
    expect(matMid.userData.baseShade).toBeLessThan(matLight.userData.baseShade);

    // Out-of-range / negative variants wrap cleanly.
    applyPropClayVariant(group, -1);
    expect(matMid.color.getHexString()).toBe(midHexes[PROP_VARIANT_COLORS.length - 1]);

    geoA.dispose();
    geoB.dispose();
    geoC.dispose();
    disposePropInstance(group);
  });
});

describe('disposePropInstance', () => {
  it('disposes cloned materials cleanly without disposing shared cached geometries or sharedClay materials', () => {
    const sharedGeo1 = new THREE.BoxGeometry(0.2, 0.2, 0.2);
    const sharedGeo2 = new THREE.SphereGeometry(0.1, 8, 6);
    const clonedMat1 = new THREE.MeshStandardMaterial({ color: '#d8d5cf' });
    const clonedMat2 = new THREE.MeshStandardMaterial({ color: '#bab6ae' });
    const sharedClay = getSharedClayMaterial(0);

    const group = new THREE.Group();
    const meshA = new THREE.Mesh(sharedGeo1, clonedMat1);
    const meshB = new THREE.Mesh(sharedGeo1, clonedMat1); // shares clonedMat1 with meshA
    const meshC = new THREE.Mesh(sharedGeo2, [clonedMat2, sharedClay]);
    group.add(meshA, meshB, meshC);

    const geo1Spy = vi.spyOn(sharedGeo1, 'dispose');
    const geo2Spy = vi.spyOn(sharedGeo2, 'dispose');
    const mat1Spy = vi.spyOn(clonedMat1, 'dispose');
    const mat2Spy = vi.spyOn(clonedMat2, 'dispose');
    const sharedClaySpy = vi.spyOn(sharedClay, 'dispose');

    disposePropInstance(group);

    expect(mat1Spy).toHaveBeenCalledTimes(1);
    expect(mat2Spy).toHaveBeenCalledTimes(1);
    expect(sharedClaySpy).not.toHaveBeenCalled();
    expect(geo1Spy).not.toHaveBeenCalled();
    expect(geo2Spy).not.toHaveBeenCalled();

    geo1Spy.mockRestore();
    geo2Spy.mockRestore();
    mat1Spy.mockRestore();
    mat2Spy.mockRestore();
    sharedClaySpy.mockRestore();

    sharedGeo1.dispose();
    sharedGeo2.dispose();
  });
});
