import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  getAnimalBounds,
  getAnimalJointObject,
  getAnimalJointScreenPoints,
  getAnimalVersion,
} from '../../src/character/AnimalFigure';
import { ANIMAL_SPECIES, type AnimalSpecies, type Quat } from '../../src/doc/types';
import {
  ANIMAL_RIGS,
  ANIMAL_SPECIES_LIST,
  buildAnimalRigInstance,
  clampAnimalBone,
} from '../../src/scene/animals';

const modelsDir = resolve(__dirname, '../../public/models');
const MAX_GLB_BYTES = 500 * 1024;
const MAX_TRIANGLES = 3000;

const gltfBySpecies = new Map<AnimalSpecies, GLTF>();

beforeAll(async () => {
  await MeshoptDecoder.ready;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  for (const species of ANIMAL_SPECIES) {
    const glbPath = resolve(modelsDir, `animal-${species}.glb`);
    const buf = readFileSync(glbPath);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const gltf = await loader.parseAsync(ab, '');
    gltfBySpecies.set(species, gltf);
  }
});

describe('ANIMAL_RIGS manifests & CC0 GLB assets', () => {
  it('covers all 4 species in ANIMAL_RIGS and ANIMAL_SPECIES_LIST with valid files under 500 KB', () => {
    expect(ANIMAL_SPECIES_LIST.map((m) => m.species)).toEqual([...ANIMAL_SPECIES]);
    for (const species of ANIMAL_SPECIES) {
      const m = ANIMAL_RIGS[species];
      expect(m).toBeDefined();
      expect(m.species).toBe(species);
      expect(m.label.length).toBeGreaterThan(0);
      expect(m.description.length).toBeGreaterThan(0);
      expect(m.normalize.scale).toBeGreaterThan(0);

      const glbPath = resolve(modelsDir, `animal-${species}.glb`);
      const rigPath = resolve(modelsDir, `animal-${species}.rig.json`);
      expect(existsSync(glbPath)).toBe(true);
      expect(existsSync(rigPath)).toBe(true);
      expect(statSync(glbPath).size).toBeLessThanOrEqual(MAX_GLB_BYTES);
    }
  });

  it('has valid tree-rooted bone hierarchies rooted at hips with no cycles or duplicate nodes', () => {
    for (const species of ANIMAL_SPECIES) {
      const m = ANIMAL_RIGS[species];
      const names = m.bones.map((b) => b.name);
      const nodes = m.bones.map((b) => b.node);
      expect(names[0]).toBe('hips');
      expect(new Set(names).size).toBe(names.length);
      expect(new Set(nodes).size).toBe(nodes.length);

      const seen = new Set<string>();
      let roots = 0;
      for (const b of m.bones) {
        if (b.parent === null) {
          roots++;
        } else {
          expect(seen.has(b.parent)).toBe(true);
        }
        seen.add(b.name);
      }
      expect(roots).toBe(1);
    }
  });

  it('provides species presets with valid unit quaternions including Perched and Wings Spread for bird', () => {
    expect(ANIMAL_RIGS.cat.presets.map((p) => p.id)).toEqual([
      'standing',
      'walking',
      'alert',
      'sitting',
      'sleepingUpsideDown',
      'running',
    ]);
    expect(ANIMAL_RIGS.cat.presets.map((p) => p.label)).toEqual([
      'Standing',
      'Walking',
      'Alert',
      'Sitting',
      'Sleeping Upside Down',
      'Running',
    ]);
    expect(ANIMAL_RIGS.dog.presets.map((p) => p.label)).toEqual(['Standing', 'Walking', 'Gallop', 'Eating']);
    expect(ANIMAL_RIGS.bird.presets.map((p) => p.label)).toEqual(['Perched', 'Wings Spread', 'Soaring']);
    expect(ANIMAL_RIGS.horse.presets.map((p) => p.label)).toEqual(['Standing', 'Walking', 'Galloping', 'Grazing']);

    for (const species of ANIMAL_SPECIES) {
      const boneSet = new Set(ANIMAL_RIGS[species].bones.map((b) => b.name));
      for (const preset of ANIMAL_RIGS[species].presets) {
        for (const [bone, q] of Object.entries(preset.pose)) {
          expect(boneSet.has(bone)).toBe(true);
          expect(q).toBeDefined();
          if (q) expect(Math.hypot(q[0], q[1], q[2], q[3])).toBeCloseTo(1, 4);
        }
      }
    }

    const perched = ANIMAL_RIGS.bird.presets.find((p) => p.id === 'perched')!;
    const spread = ANIMAL_RIGS.bird.presets.find((p) => p.id === 'wings-spread')!;
    expect(perched.pose.leftWingInner).toBeTruthy();
    expect(perched.pose.rightWingInner).toBeTruthy();
    expect(spread.pose.leftWingInner).toBeTruthy();
    expect(spread.pose.rightWingInner).toBeTruthy();
  });
});

describe('buildAnimalRigInstance (real CC0 GLBs)', () => {
  it('builds <= 3000 triangles with 1 skin, matte shadow-casting meshes, and grounded stance near y = 0', () => {
    for (const species of ANIMAL_SPECIES) {
      const inst = buildAnimalRigInstance(species, gltfBySpecies.get(species)!.scene);
      expect(inst.bones.length).toBe(ANIMAL_RIGS[species].bones.length);
      expect(inst.triangleCount).toBeGreaterThan(500);
      expect(inst.triangleCount).toBeLessThanOrEqual(MAX_TRIANGLES);
      expect(inst.meshes.length).toBeGreaterThanOrEqual(1);

      const hipsParent = inst.boneByName.hips!.parent!;
      for (const sm of inst.meshes) {
        expect(sm.castShadow).toBe(true);
        expect(sm.receiveShadow).toBe(true);
        const mats = Array.isArray(sm.material) ? sm.material : [sm.material];
        expect(mats.length).toBeGreaterThan(0);
        for (const mat of mats) {
          const std = mat as THREE.MeshStandardMaterial;
          expect(std.roughness).toBeCloseTo(0.85, 2);
          expect(std.metalness).toBe(0);
          expect(std.map).toBeNull();
        }

        // SceneObjects.tsx raycasts `hips.parent` — ensure every SkinnedMesh lives inside it.
        let foundMeshUnderHipsParent = false;
        hipsParent.traverse((o) => {
          if (o === sm) foundMeshUnderHipsParent = true;
        });
        expect(foundMeshUnderHipsParent).toBe(true);
      }

      const box = inst.computeBounds();
      expect(box.min.y).toBeGreaterThanOrEqual(-0.02);
      expect(box.min.y).toBeLessThanOrEqual(0.02);

      const height = box.max.y - box.min.y;
      if (species === 'cat') expect(height).toBeGreaterThan(0.35);
      if (species === 'dog') expect(height).toBeGreaterThan(0.50);
      if (species === 'bird') expect(height).toBeGreaterThan(0.30);
      if (species === 'horse') expect(height).toBeGreaterThan(1.70);

      inst.dispose();
    }
  });

  it('applies pose rotations relative to restQuat and resets missing bones to rest', () => {
    const inst = buildAnimalRigInstance('cat', gltfBySpecies.get('cat')!.scene);
    const head = inst.boneByName.head!;
    const restHead = inst.restQuats.get('head')!.clone();

    const delta: Quat = [0, 0, Math.sin(0.25), Math.cos(0.25)];
    inst.applyPose({ head: delta });

    const expected = restHead.clone().multiply(new THREE.Quaternion(...delta));
    expect(Math.abs(head.quaternion.dot(expected))).toBeCloseTo(1, 5);

    inst.applyPose({});
    expect(Math.abs(head.quaternion.dot(restHead))).toBeCloseTo(1, 5);

    inst.dispose();
  });

  it('folds bird wings in Perched and opens full wingspan in Wings Spread', () => {
    const inst = buildAnimalRigInstance('bird', gltfBySpecies.get('bird')!.scene);
    const perched = ANIMAL_RIGS.bird.presets.find((p) => p.label === 'Perched')!;
    const spread = ANIMAL_RIGS.bird.presets.find((p) => p.label === 'Wings Spread')!;

    inst.applyPose(perched.pose);
    const perchedBox = inst.computeBounds();
    const perchedWidth = perchedBox.max.x - perchedBox.min.x;

    inst.applyPose(spread.pose);
    const spreadBox = inst.computeBounds();
    const spreadWidth = spreadBox.max.x - spreadBox.min.x;

    expect(perchedWidth).toBeLessThan(0.36);
    expect(spreadWidth).toBeGreaterThan(1.0);
    expect(spreadWidth).toBeGreaterThan(perchedWidth * 2.5);

    inst.dispose();
  });

  it('clamps constrained bones via clampAnimalBone while keeping unit quaternions', () => {
    // 170 degrees around X exceeds cat spine swingZ limit (55 deg)
    const extremeX: Quat = [Math.sin(degToRad(85)), 0, 0, Math.cos(degToRad(85))];
    const clampedX = clampAnimalBone('cat', 'spine', extremeX);
    expect(Math.hypot(...clampedX)).toBeCloseTo(1, 5);
    const angleX = 2 * Math.acos(Math.min(1, Math.abs(clampedX[3])));
    expect(angleX).toBeLessThanOrEqual(degToRad(55) + 1e-4);

    // 140 degrees around Z exceeds cat spine swingX limit (50 deg)
    const extremeZ: Quat = [0, 0, Math.sin(degToRad(70)), Math.cos(degToRad(70))];
    const clampedZ = clampAnimalBone('cat', 'spine', extremeZ);
    expect(Math.hypot(...clampedZ)).toBeCloseTo(1, 5);
    const angleZ = 2 * Math.acos(Math.min(1, Math.abs(clampedZ[3])));
    expect(angleZ).toBeLessThanOrEqual(degToRad(50) + 1e-4);

    // 140 degrees twist around Y exceeds cat spine twist limit (50 deg)
    const extremeY: Quat = [0, Math.sin(degToRad(70)), 0, Math.cos(degToRad(70))];
    const clampedY = clampAnimalBone('cat', 'spine', extremeY);
    expect(Math.hypot(...clampedY)).toBeCloseTo(1, 5);
    const angleY = 2 * Math.acos(Math.min(1, Math.abs(clampedY[3])));
    expect(angleY).toBeLessThanOrEqual(degToRad(50) + 1e-4);

    // Unconstrained hips stays unchanged (modulo unit normalization)
    const hipsRes = clampAnimalBone('cat', 'hips', extremeX);
    expect(Math.abs(hipsRes[0] * extremeX[0] + hipsRes[3] * extremeX[3])).toBeCloseTo(1, 5);
  });

  it('keeps every preset rotation within its declared joint limits', () => {
    for (const species of ANIMAL_SPECIES) {
      for (const preset of ANIMAL_RIGS[species].presets) {
        for (const [bone, q] of Object.entries(preset.pose)) {
          if (!q) continue;
          const clamped = clampAnimalBone(species, bone, q);
          const dot = Math.abs(
            q[0] * clamped[0] + q[1] * clamped[1] + q[2] * clamped[2] + q[3] * clamped[3],
          );
          expect(dot, `${species}.${preset.id}.${bone}`).toBeGreaterThan(0.999);
        }
      }
    }
  });

  it('disposing instance #1 never corrupts instance #2', () => {
    const src = gltfBySpecies.get('dog')!.scene;
    const a = buildAnimalRigInstance('dog', src);
    const b = buildAnimalRigInstance('dog', src);

    expect(a.meshes.length).toBe(b.meshes.length);
    for (let i = 0; i < a.meshes.length; i++) {
      expect(a.meshes[i]!.geometry).not.toBe(b.meshes[i]!.geometry);
      expect(a.meshes[i]!.material).not.toBe(b.meshes[i]!.material);
      expect(a.meshes[i]!.skeleton.boneInverses[0]).not.toBe(b.meshes[i]!.skeleton.boneInverses[0]);
    }

    a.dispose();

    for (const m of b.meshes) {
      expect(m.geometry.attributes.position.count).toBeGreaterThan(0);
    }
    const box = b.computeBounds();
    expect(box.isEmpty()).toBe(false);
    expect(box.max.y - box.min.y).toBeGreaterThan(0.45);

    b.dispose();
  });
});

describe('AnimalFigure registry API', () => {
  it('returns safe empty/null results for unmounted ids and exposes numeric version', () => {
    const cam = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
    expect(typeof getAnimalVersion()).toBe('number');
    expect(getAnimalJointScreenPoints('missing-animal', cam, { width: 800, height: 600 })).toEqual([]);
    expect(getAnimalJointObject('missing-animal', 'hips')).toBeNull();
    expect(getAnimalBounds('missing-animal')).toBeNull();
  });
});

function degToRad(d: number): number {
  return (d * Math.PI) / 180;
}
