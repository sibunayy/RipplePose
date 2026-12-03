import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildCapeMesh,
  buildClothingMeshes,
  disposeClothingMeshes,
} from '../../src/character/clothing';
import {
  buildGlassesWearable,
  computeWardrobeBinding,
  disposeWardrobeGroup,
  fitWardrobeToMannequin,
  remapSkinIndices,
  WARDROBE_CLOTHING_IDS,
  WARDROBE_HAIR_IDS,
} from '../../src/character/wardrobe';
import {
  CLOTHING_PRESETS,
  CLOTHING_SWATCHES,
  createDefaultCharacter,
  createDefaultDoc,
  DEFAULT_BODY,
  DEFAULT_CLOTHING,
  DEFAULT_HAIR_COLOR,
  DEFAULT_WEARABLES,
  defaultHairForGender,
  HAIR_SWATCHES,
} from '../../src/doc/defaults';
import { parseSceneDoc } from '../../src/doc/schema';
import {
  characterIn,
  CLOTHING_BOTTOMS,
  CLOTHING_TOPS,
  HAIR_STYLES,
  type ClothingConfig,
} from '../../src/doc/types';
import { useScene } from '../../src/store/sceneStore';
import { setHairAction, setWearablesAction } from '../../src/ui/actions';

/**
 * Builds a synthetic skinned humanoid mesh with all torso, arm, leg, and head bones
 * so wardrobe binding, glasses, cape, and disposal can be tested deterministically without GLB I/O.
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

  // Torso, head, arms, legs
  addSegmentTube([0, 0.82, 0], [0, 0.94, 0], 0.14, 0);
  addSegmentTube([0, 0.94, 0], [0, 1.08, 0], 0.13, 1);
  addSegmentTube([0, 1.08, 0], [0, 1.24, 0], 0.15, 2);
  addSegmentTube([0, 1.24, 0], [0, 1.38, 0], 0.14, 3);
  addSegmentTube([0, 1.45, 0.05], [0, 1.66, 0.05], 0.085, 5, 6, 12);
  addSegmentTube([0.18, 1.36, 0], [0.36, 1.18, 0], 0.055, 8);
  addSegmentTube([-0.18, 1.36, 0], [-0.36, 1.18, 0], 0.055, 9);
  addSegmentTube([0.1, 0.85, 0], [0.1, 0.45, 0], 0.075, 14);
  addSegmentTube([-0.1, 0.85, 0], [-0.1, 0.45, 0], 0.075, 15);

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

describe('wardrobe schema, defaults & hair QOL-9/QOL-10', () => {
  it('exports curated clothing presets, hair swatches, and wearables defaults', () => {
    expect(CLOTHING_PRESETS.length).toBe(7);
    expect(CLOTHING_PRESETS.map((p) => p.id)).toEqual([
      'none',
      'casual',
      'sweater',
      'jacket',
      'shorts',
      'skirt',
      'hero-cape',
    ]);
    expect(CLOTHING_SWATCHES.length).toBeGreaterThanOrEqual(6);
    expect(HAIR_SWATCHES.length).toBe(6);
    expect(DEFAULT_HAIR_COLOR).toBe('#3a3430');
    expect(DEFAULT_CLOTHING).toEqual({
      top: 'none',
      bottom: 'none',
      outer: 'none',
      color: '#4d5563',
    });
    expect(DEFAULT_WEARABLES).toEqual({
      glasses: false,
      hat: false,
      hatColor: '#363940',
      glassesColor: '#1f2228',
    });
  });

  it('defaults hair to medium-clean for Female (gender < 0.4) and short-clean for Neutral/Male (gender >= 0.4)', () => {
    expect(defaultHairForGender(0)).toEqual({ style: 'medium-clean', color: DEFAULT_HAIR_COLOR });
    expect(defaultHairForGender(0.39)).toEqual({ style: 'medium-clean', color: DEFAULT_HAIR_COLOR });
    expect(defaultHairForGender(0.4)).toEqual({ style: 'short-clean', color: DEFAULT_HAIR_COLOR });
    expect(defaultHairForGender(0.5)).toEqual({ style: 'short-clean', color: DEFAULT_HAIR_COLOR });
    expect(defaultHairForGender(1)).toEqual({ style: 'short-clean', color: DEFAULT_HAIR_COLOR });

    const femaleChar = createDefaultCharacter('char-f', 'Female', { ...DEFAULT_BODY, gender: 0 });
    expect(femaleChar.hair).toEqual({ style: 'medium-clean', color: DEFAULT_HAIR_COLOR });

    const defaultDoc = createDefaultDoc();
    expect(characterIn(defaultDoc, 'char-1')?.hair).toEqual({
      style: 'short-clean',
      color: DEFAULT_HAIR_COLOR,
    });
  });

  it('populates default hair on legacy v5/v6 standard mannequins while preserving explicit Bald and customAsset', () => {
    const doc = createDefaultDoc();
    const rawNoHair = JSON.parse(JSON.stringify(doc));
    delete rawNoHair.objects['char-1'].hair;
    rawNoHair.objects['char-1'].body.gender = 0;

    const parsedFemale = parseSceneDoc(rawNoHair);
    expect(parsedFemale.ok).toBe(true);
    if (parsedFemale.ok) {
      const ch = characterIn(parsedFemale.doc, 'char-1')!;
      expect(ch.hair).toEqual({ style: 'medium-clean', color: DEFAULT_HAIR_COLOR });
      expect((ch as { clothing?: ClothingConfig }).clothing).toBeUndefined();
    }

    // Explicit Bald ('none') is preserved cleanly.
    const rawBald = JSON.parse(JSON.stringify(doc));
    rawBald.objects['char-1'].hair = { style: 'none', color: '#262428' };
    const parsedBald = parseSceneDoc(rawBald);
    expect(parsedBald.ok).toBe(true);
    if (parsedBald.ok) {
      expect(characterIn(parsedBald.doc, 'char-1')?.hair).toEqual({
        style: 'none',
        color: '#262428',
      });
    }

    // Custom imported models without hair do not receive mannequin default hair.
    const rawCustom = JSON.parse(JSON.stringify(doc));
    delete rawCustom.objects['char-1'].hair;
    rawCustom.objects['char-1'].customAsset = {
      assetId: 'custom-1',
      format: 'glb',
      originalFilename: 'hero.glb',
      rigSource: 'vrm1',
    };
    const parsedCustom = parseSceneDoc(rawCustom);
    expect(parsedCustom.ok).toBe(true);
    if (parsedCustom.ok) {
      expect(characterIn(parsedCustom.doc, 'char-1')?.hair).toBeUndefined();
    }

    // Legacy v5 saves migrate cleanly to v6 and get default hair.
    const v5: Record<string, unknown> = JSON.parse(JSON.stringify(doc));
    v5.schemaVersion = 5;
    delete (v5.objects as Record<string, Record<string, unknown>>)['char-1']!.hair;
    const parsedV5 = parseSceneDoc(v5);
    expect(parsedV5.ok).toBe(true);
    expect(parsedV5.ok && parsedV5.migrated).toBe(true);
    if (parsedV5.ok) {
      expect(parsedV5.doc.schemaVersion).toBe(7);
      expect(characterIn(parsedV5.doc, 'char-1')?.hair).toEqual({
        style: 'short-clean',
        color: DEFAULT_HAIR_COLOR,
      });
    }
  });

  it('maps legacy hoodie top cleanly onto sweater and validates hair & wearables fields', () => {
    const doc = createDefaultDoc();
    const raw = JSON.parse(JSON.stringify(doc));
    raw.objects['char-1'].clothing = {
      top: 'hoodie',
      bottom: 'pants',
      outer: 'cape',
      color: '#9c5642',
    };
    raw.objects['char-1'].hair = {
      style: 'ponytail-long',
      color: '#7c583c',
    };
    raw.objects['char-1'].wearables = {
      glasses: true,
      hat: true,
      hatColor: '#272a30',
      glassesColor: '#1f2228',
    };

    const validRes = parseSceneDoc(raw);
    expect(validRes.ok).toBe(true);
    if (validRes.ok && validRes.doc.objects['char-1']?.kind === 'character') {
      expect(validRes.doc.objects['char-1'].clothing).toEqual({
        top: 'sweater',
        bottom: 'pants',
        outer: 'cape',
        color: '#9c5642',
      });
      expect(validRes.doc.objects['char-1'].hair).toEqual({
        style: 'ponytail-long',
        color: '#7c583c',
      });
      expect(validRes.doc.objects['char-1'].wearables).toEqual({
        glasses: true,
        hat: true,
        hatColor: '#272a30',
        glassesColor: '#1f2228',
      });
    }

    raw.objects['char-1'].clothing = {
      top: 'spacesuit',
      bottom: 42,
      outer: null,
      color: 'not-a-hex',
    };
    raw.objects['char-1'].hair = { style: 'mohawk', color: 'bad' };
    raw.objects['char-1'].wearables = { glasses: 'yes', hat: 1, hatColor: 'bad' };
    const badRes = parseSceneDoc(raw);
    expect(badRes.ok).toBe(true);
    if (badRes.ok && badRes.doc.objects['char-1']?.kind === 'character') {
      expect(badRes.doc.objects['char-1'].clothing).toEqual(DEFAULT_CLOTHING);
      expect(badRes.doc.objects['char-1'].hair).toEqual({
        style: 'short-clean',
        color: DEFAULT_HAIR_COLOR,
      });
      expect(badRes.doc.objects['char-1'].wearables).toEqual({
        glasses: false,
        hat: false,
        hatColor: DEFAULT_WEARABLES.hatColor,
      });
    }
  });
});

describe('setHairAction & setWearablesAction (undoable store transactions)', () => {
  beforeEach(() => {
    useScene.getState().replaceDoc(createDefaultDoc());
  });

  it('updates hair style and colour in single undoable steps', () => {
    const before = characterIn(useScene.getState().doc, 'char-1')!.hair;
    expect(before).toEqual({ style: 'short-clean', color: DEFAULT_HAIR_COLOR });

    setHairAction({ style: 'long-messy' }, 'char-1');
    expect(characterIn(useScene.getState().doc, 'char-1')!.hair).toEqual({
      style: 'long-messy',
      color: DEFAULT_HAIR_COLOR,
    });

    setHairAction({ color: '#c6a46d' }, 'char-1');
    expect(characterIn(useScene.getState().doc, 'char-1')!.hair).toEqual({
      style: 'long-messy',
      color: '#c6a46d',
    });

    useScene.getState().undo();
    expect(characterIn(useScene.getState().doc, 'char-1')!.hair?.color).toBe(DEFAULT_HAIR_COLOR);

    useScene.getState().undo();
    expect(characterIn(useScene.getState().doc, 'char-1')!.hair).toEqual(before);
  });

  it('toggles glasses and hat wearables in single undoable steps', () => {
    expect(characterIn(useScene.getState().doc, 'char-1')!.wearables).toBeUndefined();

    setWearablesAction({ glasses: true }, 'char-1');
    expect(characterIn(useScene.getState().doc, 'char-1')!.wearables?.glasses).toBe(true);
    expect(characterIn(useScene.getState().doc, 'char-1')!.wearables?.hat).toBe(false);

    setWearablesAction({ hat: true }, 'char-1');
    expect(characterIn(useScene.getState().doc, 'char-1')!.wearables?.glasses).toBe(true);
    expect(characterIn(useScene.getState().doc, 'char-1')!.wearables?.hat).toBe(true);

    useScene.getState().undo();
    expect(characterIn(useScene.getState().doc, 'char-1')!.wearables?.hat).toBe(false);
    expect(characterIn(useScene.getState().doc, 'char-1')!.wearables?.glasses).toBe(true);
  });
});

describe('wardrobe.manifest.json alignment with schema & runtime', () => {
  it('ships all 15 CC0 MakeHuman GLBs matching every clothing top/bottom, hat, and hair style', () => {
    const manifestPath = path.resolve(process.cwd(), 'public/models/wardrobe.manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      items: Array<{ id: string; category: string; path: string; vertices: number; triangles: number }>;
    };

    expect(manifest.items).toHaveLength(15);
    const byId = new Map(manifest.items.map((i) => [`${i.category}/${i.id}`, i]));

    for (const id of WARDROBE_CLOTHING_IDS) {
      const item = byId.get(`clothing/${id}`);
      expect(item, `missing clothing/${id} in manifest`).toBeDefined();
      expect(fs.existsSync(path.resolve(process.cwd(), 'public', item!.path))).toBe(true);
      expect(item!.vertices).toBeGreaterThan(0);
      expect(item!.triangles).toBeGreaterThan(0);
    }

    for (const id of WARDROBE_HAIR_IDS) {
      const item = byId.get(`hair/${id}`);
      expect(item, `missing hair/${id} in manifest`).toBeDefined();
      expect(fs.existsSync(path.resolve(process.cwd(), 'public', item!.path))).toBe(true);
      expect(item!.vertices).toBeGreaterThan(0);
      expect(item!.triangles).toBeGreaterThan(0);
    }

    for (const top of CLOTHING_TOPS) {
      if (top !== 'none') expect(byId.has(`clothing/${top}`)).toBe(true);
    }
    for (const bottom of CLOTHING_BOTTOMS) {
      if (bottom !== 'none') expect(byId.has(`clothing/${bottom}`)).toBe(true);
    }
    for (const style of HAIR_STYLES) {
      if (style !== 'none') expect(byId.has(`hair/${style}`)).toBe(true);
    }
  });
});

describe('wardrobe binding, glasses wearable, cape & GPU disposal', () => {
  it('remaps joint indices accurately from MakeHuman names onto target skeleton bones', () => {
    const mannequin = createMockMannequinMesh();
    const headIdx = mannequin.skeleton.bones.findIndex((b) => b.name === 'head');
    const pelvisIdx = mannequin.skeleton.bones.findIndex((b) => b.name === 'pelvis');
    const remapped = remapSkinIndices(
      new Uint16Array([0, 1, 2, 0]),
      ['head', 'pelvis', 'unknown_bone'],
      mannequin.skeleton.bones,
    );
    expect(Array.from(remapped)).toEqual([headIdx, pelvisIdx, 0, headIdx]);
  });

  it('fits draped garment vertices smoothly along body-morph deltas without flattening folds', () => {
    const mannequinBase = new Float32Array([
      0, 1.2, 0.1,
      0.1, 1.2, 0.1,
      -0.1, 1.2, 0.1,
      0, 1.3, 0.1,
    ]);
    // Shift chest forward by +0.05m (e.g. breast / weight morph)
    const mannequinDeformed = new Float32Array([
      0, 1.2, 0.15,
      0.1, 1.2, 0.15,
      -0.1, 1.2, 0.15,
      0, 1.3, 0.15,
    ]);
    // Garment with a sculpted fold standing 0.025m proud of chest
    const garmentBase = new Float32Array([
      0, 1.22, 0.125,
      0.05, 1.22, 0.135,
      -0.05, 1.22, 0.12,
    ]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(garmentBase.slice(), 3));
    geo.setIndex([0, 1, 2]);

    const binding = computeWardrobeBinding(garmentBase, mannequinBase);
    fitWardrobeToMannequin(geo, garmentBase, mannequinBase, mannequinDeformed, binding);

    const pos = geo.getAttribute('position');
    // Sculpted Z offsets (0.025, 0.035, 0.020) are preserved on top of the +0.05m body delta!
    expect(pos.getZ(0)).toBeCloseTo(0.175, 4);
    expect(pos.getZ(1)).toBeCloseTo(0.185, 4);
    expect(pos.getZ(2)).toBeCloseTo(0.17, 4);
    geo.dispose();
  });

  it('builds stylized glasses skinned to the head bone and disposes cleanly', () => {
    const mannequin = createMockMannequinMesh();
    const headIdx = mannequin.skeleton.bones.findIndex((b) => b.name === 'head');
    const glasses = buildGlassesWearable(mannequin, '#1f2228', 'char-1');

    expect(glasses).toBeInstanceOf(THREE.SkinnedMesh);
    expect(glasses.skeleton).toBe(mannequin.skeleton);
    expect(glasses.castShadow).toBe(true);
    expect(glasses.receiveShadow).toBe(true);
    expect(glasses.userData.lookRole).toBe('subject');
    expect(glasses.userData.sceneObjectId).toBe('char-1');
    expect(glasses.userData.wardrobeSlot).toBe('glasses');

    const pos = glasses.geometry.getAttribute('position');
    const si = glasses.geometry.getAttribute('skinIndex');
    const sw = glasses.geometry.getAttribute('skinWeight');
    expect(pos.count).toBeGreaterThan(0);
    expect(si.getX(0)).toBe(headIdx);
    expect(sw.getX(0)).toBe(1);

    const group = new THREE.Group();
    group.add(glasses);
    const geoSpy = vi.spyOn(glasses.geometry, 'dispose');
    const matSpy = vi.spyOn(glasses.material as THREE.Material, 'dispose');
    disposeWardrobeGroup(group);
    expect(geoSpy).toHaveBeenCalledTimes(1);
    expect(matSpy).toHaveBeenCalledTimes(1);
  });

  it('builds draped cape only (no painted-on procedural shells) and disposes cleanly', () => {
    const mannequin = createMockMannequinMesh();
    expect(buildClothingMeshes(mannequin, DEFAULT_CLOTHING)).toEqual([]);
    expect(
      buildClothingMeshes(mannequin, {
        top: 'tee',
        bottom: 'pants',
        outer: 'none',
        color: '#2e3d59',
      }),
    ).toEqual([]);

    const cape = buildCapeMesh(mannequin, '#9c5642', 'char-1');
    expect(cape).not.toBeNull();
    expect(cape!.userData.lookRole).toBe('subject');
    expect(cape!.userData.sceneObjectId).toBe('char-1');
    expect(cape!.userData.clothingPart).toBe('cape');

    const geoSpy = vi.spyOn(cape!.geometry, 'dispose');
    const matSpy = vi.spyOn(cape!.material as THREE.Material, 'dispose');
    disposeClothingMeshes([cape!]);
    expect(geoSpy).toHaveBeenCalledTimes(1);
    expect(matSpy).toHaveBeenCalledTimes(1);
  });

  it('pushes shirt front cleanly past a localized Breast/Gut morph peak without skin pokethrough', () => {
    // 4 chest skin vertices around (0, 1.25, 0.12), with vertex 0 right at the peak
    const mannequinBase = new Float32Array([
      0.0, 1.25, 0.12,
      0.05, 1.25, 0.115,
      -0.05, 1.25, 0.115,
      0.0, 1.30, 0.115,
    ]);
    // Localized Breast/Gut bulge: center vertex 0 pushes +0.06m forward, neighbors only +0.01m
    const mannequinDeformed = new Float32Array([
      0.0, 1.25, 0.18,
      0.05, 1.25, 0.125,
      -0.05, 1.25, 0.125,
      0.0, 1.30, 0.125,
    ]);
    // Shirt vertex resting 8 mm proud of vertex 0
    const garmentBase = new Float32Array([0.0, 1.25, 0.128]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(garmentBase.slice(), 3));

    const binding = computeWardrobeBinding(garmentBase, mannequinBase, 'top');
    fitWardrobeToMannequin(
      geo,
      garmentBase,
      mannequinBase,
      mannequinDeformed,
      binding,
      null,
      'top',
    );

    const pos = geo.getAttribute('position');
    // Must stay strictly in front of the +0.18m expanded chest peak (zero pokethrough!)
    expect(pos.getZ(0)).toBeGreaterThanOrEqual(0.186);
    geo.dispose();
  });

  it('isolates left/right leg morph donors below crotch on bottom garments', () => {
    const mannequinBase = new Float32Array([
      // Right-leg inner vertex slightly closer to x=0.01 than left-leg outer vertex
      -0.005, 0.60, 0.0,
      0.02, 0.60, 0.0,
      0.03, 0.62, 0.0,
      0.03, 0.58, 0.0,
      0.04, 0.60, 0.02,
    ]);
    const garmentBase = new Float32Array([0.01, 0.60, 0.0]);
    const binding = computeWardrobeBinding(garmentBase, mannequinBase, 'bottom');
    // Must never pick vertex 0 (x = -0.005, opposite right leg)
    for (let k = 0; k < 4; k++) {
      expect(binding.indices[k]).not.toBe(0);
    }
  });
});

describe('built wardrobe GLB contracts on disk (unquantized metric + region-locked weights)', () => {
  it('verifies all 15 GLBs have zero KHR_mesh_quantization, metric alignment, and zero weight bleed', async () => {
    await MeshoptDecoder.ready;
    const io = new NodeIO()
      .registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

    const modelsDir = path.resolve(process.cwd(), 'public/models');
    const mannequinDoc = await io.read(path.resolve(process.cwd(), 'scripts/assets/reference/mannequin-v6.glb'));
    const mannequinSkin = mannequinDoc.getRoot().listSkins()[0]!;
    const jointNames = mannequinSkin.listJoints().map((j) => j.getName());
    const jIdx = (name: string) => jointNames.indexOf(name);

    const headIdx = jIdx('head');
    const footSet = new Set(['foot_l', 'foot_r', 'ball_l', 'ball_r'].map(jIdx));
    const leftLegSet = new Set(['thigh_l', 'calf_l', 'foot_l', 'ball_l'].map(jIdx));
    const rightLegSet = new Set(['thigh_r', 'calf_r', 'foot_r', 'ball_r'].map(jIdx));
    const identity = new THREE.Matrix4();

    const allSpecs: Array<{ category: 'clothing' | 'hair'; id: string }> = [
      ...WARDROBE_CLOTHING_IDS.map((id) => ({ category: 'clothing' as const, id })),
      ...WARDROBE_HAIR_IDS.map((id) => ({ category: 'hair' as const, id })),
    ];

    for (const { category, id } of allSpecs) {
      const glbPath = path.join(modelsDir, category, `${id}.glb`);
      const doc = await io.read(glbPath);
      const root = doc.getRoot();
      const tag = `${category}/${id}`;

      // 1. Zero KHR_mesh_quantization
      const extNames = root.listExtensionsUsed().map((e) => e.extensionName);
      expect(extNames, `${tag} must not use KHR_mesh_quantization`).not.toContain(
        'KHR_mesh_quantization',
      );

      // 2. Identity bind-pose IBMs matching mannequin's metric bind space
      const skin = root.listSkins()[0]!;
      const joints = skin.listJoints();
      expect(joints.map((j) => j.getName())).toEqual(jointNames);
      const ibmArr = skin.getInverseBindMatrices()!.getArray()!;
      for (let j = 0; j < joints.length; j++) {
        const sm = new THREE.Matrix4()
          .fromArray(joints[j]!.getWorldMatrix() as unknown as number[])
          .multiply(new THREE.Matrix4().fromArray(ibmArr, j * 16));
        for (let k = 0; k < 16; k++) {
          expect(Math.abs(sm.elements[k]! - identity.elements[k]!)).toBeLessThan(1e-3);
        }
      }

      // 3. Raw metric POSITION coordinates & region-locked skin weights
      const prim = root.listMeshes()[0]!.listPrimitives()[0]!;
      const posA = prim.getAttribute('POSITION')!;
      const jnA = prim.getAttribute('JOINTS_0')!;
      const wtA = prim.getAttribute('WEIGHTS_0')!;
      expect(posA.getNormalized(), `${tag} POSITION must be unquantized Float32`).toBe(false);

      let minY = Infinity;
      let maxY = -Infinity;
      let maxAbsX = 0;
      let headVerts = 0;
      let footVerts = 0;
      let lrCrossVerts = 0;
      const v = [0, 0, 0];
      const ja = [0, 0, 0, 0];
      const wa = [0, 0, 0, 0];

      for (let i = 0; i < posA.getCount(); i++) {
        posA.getElement(i, v);
        jnA.getElement(i, ja);
        wtA.getElement(i, wa);
        minY = Math.min(minY, v[1]!);
        maxY = Math.max(maxY, v[1]!);
        maxAbsX = Math.max(maxAbsX, Math.abs(v[0]!));

        let hasHead = false;
        let hasFoot = false;
        let hasL = false;
        let hasR = false;
        for (let k = 0; k < 4; k++) {
          if (wa[k]! <= 1e-4) continue;
          const ji = Math.round(ja[k]!);
          if (ji === headIdx) hasHead = true;
          if (footSet.has(ji)) hasFoot = true;
          if (leftLegSet.has(ji)) hasL = true;
          if (rightLegSet.has(ji)) hasR = true;
        }
        if (hasHead) headVerts++;
        if (hasFoot) footVerts++;
        if (hasL && hasR) lrCrossVerts++;
      }

      expect(minY, `${tag} minY must be metric >= 0`).toBeGreaterThanOrEqual(0);
      expect(maxY, `${tag} maxY must be metric <= 1.85`).toBeLessThanOrEqual(1.85);
      expect(maxAbsX, `${tag} |x| must be metric <= 0.8`).toBeLessThanOrEqual(0.8);

      if (id === 'tee' || id === 'sweater' || id === 'jacket') {
        expect(headVerts, `${tag} must have 0 head-weighted vertices`).toBe(0);
      }
      if (id === 'pants' || id === 'shorts' || id === 'skirt') {
        expect(footVerts, `${tag} must have 0 foot/ball-weighted vertices`).toBe(0);
      }
      if (id === 'pants' || id === 'shorts') {
        expect(lrCrossVerts, `${tag} must have 0 L+R leg cross-blended vertices`).toBe(0);
      }
    }
  });
});
