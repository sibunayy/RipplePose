import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildCapeMesh,
  buildClothingMeshes,
  disposeClothingMeshes,
} from '../../src/character/clothing';
import { buildGlassesWearable } from '../../src/character/glasses';
import { disposeWardrobeGroup } from '../../src/character/mhWardrobe';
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
  CLOTHING_SHOES,
  CLOTHING_TOPS,
  HELD_ITEMS,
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
      shoes: 'none',
      shoesColor: '#2e2a27',
    });
    expect(DEFAULT_WEARABLES).toEqual({
      glasses: false,
      hat: false,
      hatColor: '#363940',
      glassesColor: '#1f2228',
    });
  });

  it('defaults hair to messy-layers for Female (gender < 0.4) and short-wavy for Neutral/Male (gender >= 0.4)', () => {
    expect(defaultHairForGender(0)).toEqual({ style: 'messy-layers', color: DEFAULT_HAIR_COLOR });
    expect(defaultHairForGender(0.39)).toEqual({ style: 'messy-layers', color: DEFAULT_HAIR_COLOR });
    expect(defaultHairForGender(0.4)).toEqual({ style: 'short-wavy', color: DEFAULT_HAIR_COLOR });
    expect(defaultHairForGender(0.5)).toEqual({ style: 'short-wavy', color: DEFAULT_HAIR_COLOR });
    expect(defaultHairForGender(1)).toEqual({ style: 'short-wavy', color: DEFAULT_HAIR_COLOR });

    const femaleChar = createDefaultCharacter('char-f', 'Female', { ...DEFAULT_BODY, gender: 0 });
    expect(femaleChar.hair).toEqual({ style: 'messy-layers', color: DEFAULT_HAIR_COLOR });

    const defaultDoc = createDefaultDoc();
    expect(characterIn(defaultDoc, 'char-1')?.hair).toEqual({
      style: 'short-wavy',
      color: DEFAULT_HAIR_COLOR,
    });
  });

  it('maps the hair styles of earlier versions onto the current set when a scene opens', () => {
    const legacy: Record<string, string> = {
      'short-clean': 'short-wavy',
      'short-messy': 'short-messy',
      'medium-clean': 'messy-layers',
      'medium-messy': 'messy-layers',
      'long-clean': 'straight-bangs',
      'long-messy': 'straight-bangs',
      'ponytail-short': 'messy-layers',
      'ponytail-long': 'messy-layers',
      'no-such-style': 'short-wavy',
    };
    for (const [old, now] of Object.entries(legacy)) {
      const raw = JSON.parse(JSON.stringify(createDefaultDoc()));
      raw.objects['char-1'].hair = { style: old, color: '#3a3430' };
      const parsed = parseSceneDoc(raw);
      expect(parsed.ok, old).toBe(true);
      if (parsed.ok) expect(characterIn(parsed.doc, 'char-1')?.hair?.style, old).toBe(now);
    }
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
      expect(ch.hair).toEqual({ style: 'messy-layers', color: DEFAULT_HAIR_COLOR });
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
        style: 'short-wavy',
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
      style: 'strawberry-cloud',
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
        shoes: 'none',
        shoesColor: '#2e2a27',
      });
      expect(validRes.doc.objects['char-1'].hair).toEqual({
        style: 'strawberry-cloud',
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
        style: 'short-wavy',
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
    expect(before).toEqual({ style: 'short-wavy', color: DEFAULT_HAIR_COLOR });

    setHairAction({ style: 'straight-bangs' }, 'char-1');
    expect(characterIn(useScene.getState().doc, 'char-1')!.hair).toEqual({
      style: 'straight-bangs',
      color: DEFAULT_HAIR_COLOR,
    });

    setHairAction({ color: '#c6a46d' }, 'char-1');
    expect(characterIn(useScene.getState().doc, 'char-1')!.hair).toEqual({
      style: 'straight-bangs',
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

describe('MakeHuman wardrobe (public/models/wardrobe) alignment with schema', () => {
  it('ships one fitted MakeHuman item for every top, bottom, shoe, hat and hair style', () => {
    const dir = path.resolve(process.cwd(), 'public/models/wardrobe');
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'wardrobe.json'), 'utf8')) as {
      items: Array<{ id: string; slot: string; file: string; vertices: number; triangles: number }>;
    };
    const byId = new Map(manifest.items.map((i) => [i.id, i]));
    const want: [string, readonly string[]][] = [
      ['top', CLOTHING_TOPS],
      ['bottom', CLOTHING_BOTTOMS],
      ['shoes', CLOTHING_SHOES],
      ['hair', HAIR_STYLES],
      ['hat', ['hat']],
      ['held', HELD_ITEMS],
    ];
    for (const [slot, ids] of want) {
      for (const id of ids) {
        if (id === 'none') continue;
        const item = byId.get(id);
        expect(item, `missing ${id}`).toBeDefined();
        expect(item!.slot).toBe(slot);
        expect(fs.existsSync(path.join(dir, item!.file))).toBe(true);
        expect(item!.vertices).toBeGreaterThan(0);
        expect(item!.triangles).toBeGreaterThan(0);
      }
    }
  });
});

describe('glasses wearable, cape & GPU disposal', () => {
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
});
