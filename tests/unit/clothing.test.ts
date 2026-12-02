import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  buildClothingMeshes,
  disposeClothingMeshes,
} from '../../src/character/clothing';
import {
  CLOTHING_PRESETS,
  CLOTHING_SWATCHES,
  createDefaultDoc,
  DEFAULT_CLOTHING,
} from '../../src/doc/defaults';
import { parseSceneDoc } from '../../src/doc/schema';
import type { ClothingBottom, ClothingConfig, ClothingOuter, ClothingTop } from '../../src/doc/types';

/**
 * Builds a synthetic skinned humanoid mesh with all torso, arm, and leg bones
 * so every procedural garment region can be tested deterministically without GLB I/O.
 */
function createMockMannequinMesh(): THREE.SkinnedMesh {
  const boneSpecs: Array<{ name: string; pos: [number, number, number] }> = [
    { name: 'pelvis', pos: [0, 0.87, 0] },
    { name: 'spine_01', pos: [0, 0.96, 0] },
    { name: 'spine_02', pos: [0, 1.08, 0] },
    { name: 'spine_03', pos: [0, 1.22, 0] },
    { name: 'neck_01', pos: [0, 1.42, 0] },
    { name: 'head', pos: [0, 1.54, 0] },
    { name: 'clavicle_l', pos: [0.06, 1.36, 0] },
    { name: 'clavicle_r', pos: [-0.06, 1.36, 0] },
    { name: 'upperarm_l', pos: [0.18, 1.36, 0] },
    { name: 'upperarm_r', pos: [-0.18, 1.36, 0] },
    { name: 'lowerarm_l', pos: [0.36, 1.18, 0] },
    { name: 'lowerarm_r', pos: [-0.36, 1.18, 0] },
    { name: 'hand_l', pos: [0.52, 1.0, 0] },
    { name: 'hand_r', pos: [-0.52, 1.0, 0] },
    { name: 'thigh_l', pos: [0.1, 0.85, 0] },
    { name: 'thigh_r', pos: [-0.1, 0.85, 0] },
    { name: 'calf_l', pos: [0.1, 0.45, 0] },
    { name: 'calf_r', pos: [-0.1, 0.45, 0] },
    { name: 'foot_l', pos: [0.1, 0.06, 0] },
    { name: 'foot_r', pos: [-0.1, 0.06, 0] },
  ];

  const root = new THREE.Group();
  const bones: THREE.Bone[] = boneSpecs.map((spec) => {
    const b = new THREE.Bone();
    b.name = spec.name;
    b.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
    root.add(b);
    return b;
  });
  root.updateMatrixWorld(true);

  const positions: number[] = [];
  const skinIndices: number[] = [];
  const skinWeights: number[] = [];
  const indices: number[] = [];

  // Helper to add a closed cylinder/box-like tube segment between two points weighted to a bone
  const addSegmentTube = (
    p0: [number, number, number],
    p1: [number, number, number],
    radius: number,
    boneIdx: number,
    rings = 4,
    radial = 8,
  ) => {
    const startVert = positions.length / 3;
    const dir = new THREE.Vector3(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
    const axis = dir.clone().normalize();
    const up = Math.abs(axis.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const tangent = new THREE.Vector3().crossVectors(axis, up).normalize();
    const bitangent = new THREE.Vector3().crossVectors(axis, tangent).normalize();

    for (let r = 0; r <= rings; r++) {
      const t = r / rings;
      const cx = p0[0] + dir.x * t;
      const cy = p0[1] + dir.y * t;
      const cz = p0[2] + dir.z * t;
      for (let s = 0; s <= radial; s++) {
        const theta = (s / radial) * Math.PI * 2;
        const c = Math.cos(theta);
        const si = Math.sin(theta);
        positions.push(
          cx + (tangent.x * c + bitangent.x * si) * radius,
          cy + (tangent.y * c + bitangent.y * si) * radius,
          cz + (tangent.z * c + bitangent.z * si) * radius,
        );
        skinIndices.push(boneIdx, 0, 0, 0);
        skinWeights.push(1, 0, 0, 0);
      }
    }

    for (let r = 0; r < rings; r++) {
      for (let s = 0; s < radial; s++) {
        const a = startVert + r * (radial + 1) + s;
        const b = a + 1;
        const c = a + (radial + 1);
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
  };

  // Pelvis (0), spine (1), chest (2), upperChest (3)
  addSegmentTube([0, 0.82, 0], [0, 0.94, 0], 0.14, 0);
  addSegmentTube([0, 0.94, 0], [0, 1.08, 0], 0.13, 1);
  addSegmentTube([0, 1.08, 0], [0, 1.24, 0], 0.15, 2);
  addSegmentTube([0, 1.24, 0], [0, 1.38, 0], 0.14, 3);
  // Arms: upperarm_l (8), upperarm_r (9), lowerarm_l (10), lowerarm_r (11)
  addSegmentTube([0.18, 1.36, 0], [0.36, 1.18, 0], 0.055, 8);
  addSegmentTube([-0.18, 1.36, 0], [-0.36, 1.18, 0], 0.055, 9);
  addSegmentTube([0.36, 1.18, 0], [0.52, 1.0, 0], 0.045, 10);
  addSegmentTube([-0.36, 1.18, 0], [-0.52, 1.0, 0], 0.045, 11);
  // Legs: thigh_l (14), thigh_r (15), calf_l (16), calf_r (17)
  addSegmentTube([0.1, 0.85, 0], [0.1, 0.45, 0], 0.075, 14);
  addSegmentTube([-0.1, 0.85, 0], [-0.1, 0.45, 0], 0.075, 15);
  addSegmentTube([0.1, 0.45, 0], [0.1, 0.06, 0], 0.055, 16);
  addSegmentTube([-0.1, 0.45, 0], [-0.1, 0.06, 0], 0.055, 17);

  const geo = new THREE.BufferGeometry();
  geo.setIndex(indices);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({ color: '#b9b4ad' });
  const mesh = new THREE.SkinnedMesh(geo, mat);
  root.add(mesh);

  const skeleton = new THREE.Skeleton(bones);
  mesh.bind(skeleton);
  mesh.updateMatrixWorld(true);
  skeleton.calculateInverses();
  return mesh;
}

describe('clothing schema & defaults', () => {
  it('exports curated presets and swatches', () => {
    expect(CLOTHING_PRESETS.length).toBeGreaterThanOrEqual(6);
    expect(CLOTHING_SWATCHES.length).toBeGreaterThanOrEqual(6);
    expect(DEFAULT_CLOTHING).toEqual({
      top: 'none',
      bottom: 'none',
      outer: 'none',
      color: '#4d5563',
    });
  });

  it('preserves existing v6 and v5 saves without clothing', () => {
    const doc = createDefaultDoc();
    const parsedV6 = parseSceneDoc(JSON.parse(JSON.stringify(doc)));
    expect(parsedV6.ok).toBe(true);
    if (parsedV6.ok) {
      expect(parsedV6.doc.objects['char-1']).toEqual(doc.objects['char-1']);
      expect((parsedV6.doc.objects['char-1'] as { clothing?: ClothingConfig }).clothing).toBeUndefined();
    }

    const v5: Record<string, unknown> = JSON.parse(JSON.stringify(doc));
    v5.schemaVersion = 5;
    const parsedV5 = parseSceneDoc(v5);
    expect(parsedV5.ok).toBe(true);
    expect(parsedV5.ok && parsedV5.migrated).toBe(true);
    if (parsedV5.ok) {
      expect(parsedV5.doc.schemaVersion).toBe(6);
    }
  });

  it('parses valid clothing and defaults invalid/partial clothing fields cleanly', () => {
    const doc = createDefaultDoc();
    const raw = JSON.parse(JSON.stringify(doc));
    raw.objects['char-1'].clothing = {
      top: 'hoodie',
      bottom: 'pants',
      outer: 'cape',
      color: '#9c5642',
    };

    const validRes = parseSceneDoc(raw);
    expect(validRes.ok).toBe(true);
    if (validRes.ok && validRes.doc.objects['char-1']?.kind === 'character') {
      expect(validRes.doc.objects['char-1'].clothing).toEqual({
        top: 'hoodie',
        bottom: 'pants',
        outer: 'cape',
        color: '#9c5642',
      });
    }

    raw.objects['char-1'].clothing = {
      top: 'spacesuit',
      bottom: 42,
      outer: null,
      color: 'not-a-hex',
    };
    const badRes = parseSceneDoc(raw);
    expect(badRes.ok).toBe(true);
    if (badRes.ok && badRes.doc.objects['char-1']?.kind === 'character') {
      expect(badRes.doc.objects['char-1'].clothing).toEqual(DEFAULT_CLOTHING);
    }
  });
});

describe('buildClothingMeshes & disposeClothingMeshes', () => {
  it('returns [] when all clothing slots are none', () => {
    const mannequin = createMockMannequinMesh();
    const meshes = buildClothingMeshes(mannequin, DEFAULT_CLOTHING);
    expect(meshes).toEqual([]);
  });

  it.each<[ClothingTop, ClothingBottom, ClothingOuter, string]>([
    ['tee', 'none', 'none', 'tee'],
    ['hoodie', 'none', 'none', 'hoodie'],
    ['jacket', 'none', 'none', 'jacket'],
    ['none', 'shorts', 'none', 'shorts'],
    ['none', 'pants', 'none', 'pants'],
    ['none', 'skirt', 'none', 'skirt'],
    ['none', 'none', 'cape', 'cape'],
  ])('builds valid SkinnedMesh for %s / %s / %s', (top, bottom, outer, expectedPart) => {
    const mannequin = createMockMannequinMesh();
    const meshes = buildClothingMeshes(mannequin, {
      top,
      bottom,
      outer,
      color: '#2e3d59',
    });

    expect(meshes.length).toBeGreaterThan(0);
    for (const m of meshes) {
      expect(m).toBeInstanceOf(THREE.SkinnedMesh);
      expect(m.skeleton).toBe(mannequin.skeleton);
      expect(m.castShadow).toBe(true);
      expect(m.receiveShadow).toBe(true);
      expect(m.userData.lookRole).toBe('subject');
      expect(m.userData.clothingPart).toBe(expectedPart);

      const pos = m.geometry.getAttribute('position');
      const si = m.geometry.getAttribute('skinIndex');
      const sw = m.geometry.getAttribute('skinWeight');
      expect(pos.count).toBeGreaterThan(0);
      expect(si.count).toBe(pos.count);
      expect(sw.count).toBe(pos.count);
      expect(m.geometry.getIndex()?.count ?? 0).toBeGreaterThan(0);
    }

    const geoSpies = meshes.map((m) => vi.spyOn(m.geometry, 'dispose'));
    const matSpies = meshes.map((m) => vi.spyOn(m.material as THREE.Material, 'dispose'));
    disposeClothingMeshes(meshes);
    for (const spy of [...geoSpies, ...matSpies]) {
      expect(spy).toHaveBeenCalledTimes(1);
    }
  });
});
