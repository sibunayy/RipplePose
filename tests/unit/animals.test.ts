import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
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

const EXPECTED_BONES: Record<AnimalSpecies, readonly string[]> = {
  cat: [
    'hips', 'spine', 'chest', 'neck', 'head', 'leftEar', 'rightEar',
    'tail1', 'tail2', 'tail3',
    'frontLeftUpper', 'frontLeftLower', 'frontRightUpper', 'frontRightLower',
    'backLeftUpper', 'backLeftLower', 'backRightUpper', 'backRightLower',
  ],
  dog: [
    'hips', 'spine', 'chest', 'neck', 'head', 'leftEar', 'rightEar',
    'tail1', 'tail2', 'tail3',
    'frontLeftUpper', 'frontLeftLower', 'frontRightUpper', 'frontRightLower',
    'backLeftUpper', 'backLeftLower', 'backRightUpper', 'backRightLower',
  ],
  bird: [
    'hips', 'chest', 'neck', 'head', 'tail',
    'leftWingInner', 'leftWingOuter', 'rightWingInner', 'rightWingOuter',
    'leftLeg', 'rightLeg',
  ],
  horse: [
    'hips', 'spine', 'chest', 'neck1', 'neck2', 'head', 'leftEar', 'rightEar',
    'tail1', 'tail2',
    'frontLeftUpper', 'frontLeftLower', 'frontRightUpper', 'frontRightLower',
    'backLeftUpper', 'backLeftLower', 'backRightUpper', 'backRightLower',
  ],
};

describe('ANIMAL_RIGS manifests', () => {
  it('covers all 4 species in ANIMAL_RIGS and ANIMAL_SPECIES_LIST', () => {
    expect(ANIMAL_SPECIES_LIST.map((m) => m.species)).toEqual([...ANIMAL_SPECIES]);
    for (const species of ANIMAL_SPECIES) {
      const m = ANIMAL_RIGS[species];
      expect(m).toBeDefined();
      expect(m.species).toBe(species);
      expect(m.label.length).toBeGreaterThan(0);
      expect(m.description.length).toBeGreaterThan(0);
    }
  });

  it('has valid tree-rooted bone hierarchies with no cycles or missing parents', () => {
    for (const species of ANIMAL_SPECIES) {
      const m = ANIMAL_RIGS[species];
      const names = m.bones.map((b) => b.name);
      expect(names).toEqual(EXPECTED_BONES[species]);
      expect(new Set(names).size).toBe(names.length);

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

  it('provides species presets including Perched and Wings Spread for bird', () => {
    expect(ANIMAL_RIGS.cat.presets.map((p) => p.label)).toEqual(['Standing', 'Sitting', 'Arching']);
    expect(ANIMAL_RIGS.dog.presets.map((p) => p.label)).toEqual(['Standing', 'Sitting', 'Play Bow']);
    expect(ANIMAL_RIGS.bird.presets.map((p) => p.label)).toEqual(['Perched', 'Wings Spread', 'Soaring']);
    expect(ANIMAL_RIGS.horse.presets.map((p) => p.label)).toEqual(['Standing', 'Rearing', 'Galloping']);

    for (const species of ANIMAL_SPECIES) {
      const boneSet = new Set(ANIMAL_RIGS[species].bones.map((b) => b.name));
      for (const preset of ANIMAL_RIGS[species].presets) {
        for (const bone of Object.keys(preset.pose)) {
          expect(boneSet.has(bone)).toBe(true);
        }
      }
    }
  });
});

describe('buildAnimalRigInstance', () => {
  it('builds <= 2500 triangles with matte clay shadow-casting meshes and grounded feet near y = 0', () => {
    for (const species of ANIMAL_SPECIES) {
      const inst = buildAnimalRigInstance(species);
      expect(inst.bones.length).toBe(ANIMAL_RIGS[species].bones.length);
      expect(inst.triangleCount).toBeGreaterThan(200);
      expect(inst.triangleCount).toBeLessThanOrEqual(2500);

      let meshCount = 0;
      inst.root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          meshCount++;
          const m = obj as THREE.Mesh;
          expect(m.castShadow).toBe(true);
          expect(m.receiveShadow).toBe(true);
          const mat = m.material as THREE.MeshStandardMaterial;
          expect(mat.roughness).toBe(0.85);
          expect(mat.metalness).toBe(0);
          expect(mat.map).toBeNull();
        }
      });
      expect(meshCount).toBeGreaterThan(0);

      const box = new THREE.Box3().setFromObject(inst.root);
      expect(box.min.y).toBeGreaterThanOrEqual(-0.01);
      expect(box.min.y).toBeLessThanOrEqual(0.01);

      const height = box.max.y - box.min.y;
      if (species === 'cat') expect(height).toBeGreaterThan(0.35);
      if (species === 'dog') expect(height).toBeGreaterThan(0.60);
      if (species === 'bird') expect(height).toBeGreaterThan(0.20);
      if (species === 'horse') expect(height).toBeGreaterThan(1.85);

      inst.dispose();
    }
  });

  it('applies pose rotations relative to restQuat and resets missing bones to rest', () => {
    const inst = buildAnimalRigInstance('cat');
    const neck = inst.boneByName.neck!;
    const restNeck = inst.restQuats.get('neck')!.clone();

    const delta: Quat = [0, 0, Math.sin(0.25), Math.cos(0.25)];
    inst.applyPose({ neck: delta });

    const expected = restNeck.clone().multiply(new THREE.Quaternion(...delta));
    expect(Math.abs(neck.quaternion.dot(expected))).toBeCloseTo(1, 5);

    inst.applyPose({});
    expect(Math.abs(neck.quaternion.dot(restNeck))).toBeCloseTo(1, 5);

    inst.dispose();
  });

  it('folds bird wings in Perched and opens full wingspan in Wings Spread', () => {
    const inst = buildAnimalRigInstance('bird');
    const perched = ANIMAL_RIGS.bird.presets.find((p) => p.label === 'Perched')!;
    const spread = ANIMAL_RIGS.bird.presets.find((p) => p.label === 'Wings Spread')!;

    inst.applyPose(perched.pose);
    const perchedBox = new THREE.Box3().setFromObject(inst.root);
    const perchedWidth = perchedBox.max.x - perchedBox.min.x;

    inst.applyPose(spread.pose);
    const spreadBox = new THREE.Box3().setFromObject(inst.root);
    const spreadWidth = spreadBox.max.x - spreadBox.min.x;

    expect(perchedWidth).toBeLessThan(0.26);
    expect(spreadWidth).toBeGreaterThan(0.60);
    expect(spreadWidth).toBeGreaterThan(perchedWidth * 2.2);

    inst.dispose();
  });

  it('clamps constrained bones via clampAnimalBone while keeping unit quaternions', () => {
    // 170 degrees around X exceeds cat spine swingZ limit (50 deg)
    const extremeX: Quat = [Math.sin(degToRad(85)), 0, 0, Math.cos(degToRad(85))];
    const clampedX = clampAnimalBone('cat', 'spine', extremeX);
    expect(Math.hypot(...clampedX)).toBeCloseTo(1, 5);
    const angleX = 2 * Math.acos(Math.min(1, Math.abs(clampedX[3])));
    expect(angleX).toBeLessThanOrEqual(degToRad(50) + 1e-4);

    // 140 degrees around Z exceeds cat spine swingX limit (40 deg)
    const extremeZ: Quat = [0, 0, Math.sin(degToRad(70)), Math.cos(degToRad(70))];
    const clampedZ = clampAnimalBone('cat', 'spine', extremeZ);
    expect(Math.hypot(...clampedZ)).toBeCloseTo(1, 5);
    const angleZ = 2 * Math.acos(Math.min(1, Math.abs(clampedZ[3])));
    expect(angleZ).toBeLessThanOrEqual(degToRad(40) + 1e-4);

    // 140 degrees twist around Y exceeds cat spine twist limit (45 deg)
    const extremeY: Quat = [0, Math.sin(degToRad(70)), 0, Math.cos(degToRad(70))];
    const clampedY = clampAnimalBone('cat', 'spine', extremeY);
    expect(Math.hypot(...clampedY)).toBeCloseTo(1, 5);
    const angleY = 2 * Math.acos(Math.min(1, Math.abs(clampedY[3])));
    expect(angleY).toBeLessThanOrEqual(degToRad(45) + 1e-4);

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
    const a = buildAnimalRigInstance('dog');
    const b = buildAnimalRigInstance('dog');

    const bMeshes: THREE.Mesh[] = [];
    b.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) bMeshes.push(o as THREE.Mesh);
    });
    const aMeshes: THREE.Mesh[] = [];
    a.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) aMeshes.push(o as THREE.Mesh);
    });

    expect(aMeshes.length).toBe(bMeshes.length);
    for (let i = 0; i < aMeshes.length; i++) {
      expect(aMeshes[i]!.geometry).not.toBe(bMeshes[i]!.geometry);
      expect(aMeshes[i]!.material).not.toBe(bMeshes[i]!.material);
    }

    a.dispose();

    // Instance #2 still has intact geometries, position attributes, and non-empty bounds
    for (const m of bMeshes) {
      expect(m.geometry.attributes.position.count).toBeGreaterThan(0);
      expect((m.material as THREE.MeshStandardMaterial).roughness).toBe(0.85);
    }
    const box = new THREE.Box3().setFromObject(b.root);
    expect(box.isEmpty()).toBe(false);
    expect(box.max.y - box.min.y).toBeGreaterThan(0.5);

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
