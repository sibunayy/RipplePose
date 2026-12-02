import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ANIMAL_SPECIES, type AnimalSpecies, type Quat, type Vec3 } from '../../src/doc/types';
import {
  applyAnimalPose,
  getAnimalIkConfig,
  solveAnimalAimDrag,
  solveAnimalLimbIk,
  solveAnimalRootDrag,
  type AnimalLiveRig,
  type AnimalPin,
} from '../../src/rig/animalIk';
import { ANIMAL_RIGS, clampAnimalBone } from '../../src/scene/animals';

const IDENTITY_QUAT: Quat = [0, 0, 0, 1];

/**
 * Builds a deterministic live `THREE.Bone` hierarchy straight from the species' `rig.json` manifest
 * (positions + rest quats + parents), wrapped in the same normalize transform `buildAnimalRigInstance`
 * applies. This reproduces the live skeleton's bone lengths and rest directions without decoding GLB.
 */
function buildSyntheticRig(species: AnimalSpecies): { rig: AnimalLiveRig; root: THREE.Group } {
  const manifest = ANIMAL_RIGS[species];
  const root = new THREE.Group();
  const norm = new THREE.Group();
  norm.position.set(0, manifest.normalize.offsetY, 0);
  norm.rotation.set(0, manifest.normalize.rotationY, 0);
  norm.scale.setScalar(manifest.normalize.scale);
  root.add(norm);

  const boneByName: Record<string, THREE.Bone> = {};
  const restQuats = new Map<string, THREE.Quaternion>();
  for (const def of manifest.bones) {
    const bone = new THREE.Bone();
    bone.name = def.name;
    bone.position.set(def.position[0], def.position[1], def.position[2]);
    const rq = def.restQuat ?? IDENTITY_QUAT;
    bone.quaternion.set(rq[0], rq[1], rq[2], rq[3]);
    if (def.parent) boneByName[def.parent]!.add(bone);
    else norm.add(bone);
    boneByName[def.name] = bone;
    restQuats.set(def.name, new THREE.Quaternion(rq[0], rq[1], rq[2], rq[3]));
  }
  root.updateMatrixWorld(true);
  return { rig: { species, boneByName, restQuats, root }, root };
}

function clampFor(species: AnimalSpecies) {
  return (bone: string, q: Quat) => clampAnimalBone(species, bone, q);
}

function worldPos(rig: AnimalLiveRig, bone: string, out = new THREE.Vector3()): THREE.Vector3 {
  return rig.boneByName[bone]!.getWorldPosition(out);
}

function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/** World segment lengths along a limb chain [bones..., effector]; rotations never change these. */
function chainLengths(rig: AnimalLiveRig, chain: { bones: string[]; effector: string }): number[] {
  const names = [...chain.bones, chain.effector];
  const out: number[] = [];
  for (let i = 0; i < names.length - 1; i++) {
    out.push(worldPos(rig, names[i]!).distanceTo(worldPos(rig, names[i + 1]!)));
  }
  return out;
}

function expectChainLengthsPreserved(
  rig: AnimalLiveRig,
  chain: { bones: string[]; effector: string },
  before: number[],
): void {
  const after = chainLengths(rig, chain);
  expect(after.length).toBe(before.length);
  for (let i = 0; i < after.length; i++) {
    expect(after[i]!, `segment ${i} length`).toBeCloseTo(before[i]!, 4);
  }
}

function expectValidPoseQuats(patch: Partial<Record<string, Quat>>): void {
  for (const [bone, q] of Object.entries(patch)) {
    if (!q) continue;
    expect(q.every(Number.isFinite), `${bone} finite`).toBe(true);
    expect(Math.hypot(q[0], q[1], q[2], q[3]), `${bone} unit`).toBeCloseTo(1, 5);
  }
}

describe('getAnimalIkConfig', () => {
  it('builds a config for all 4 species whose referenced bones all exist in the rig manifest', () => {
    for (const species of ANIMAL_SPECIES) {
      const config = getAnimalIkConfig(species);
      const names = new Set(ANIMAL_RIGS[species].bones.map((b) => b.name));

      expect(config.species).toBe(species);
      expect(config.root).toBe('hips');
      expect(names.has(config.root), `${species} root`).toBe(true);

      for (const chain of Object.values(config.limbs)) {
        expect(names.has(chain.effector), `${species} limb effector ${chain.effector}`).toBe(true);
        for (const bone of chain.bones) {
          expect(names.has(bone), `${species} limb ${chain.effector} bone ${bone}`).toBe(true);
        }
      }

      for (const aim of Object.values(config.aims)) {
        expect(names.has(aim.handle), `${species} aim handle ${aim.handle}`).toBe(true);
        for (const bone of aim.pivots) {
          expect(names.has(bone), `${species} aim ${aim.handle} pivot ${bone}`).toBe(true);
        }
      }

      for (const pin of config.pinEffectors) {
        expect(names.has(pin), `${species} pin effector ${pin}`).toBe(true);
        expect(config.limbs[pin], `${species} pin ${pin} is a limb`).toBeDefined();
      }
      for (const floor of config.floorEffectors) {
        expect(names.has(floor), `${species} floor effector ${floor}`).toBe(true);
      }
    }
  });

  it('declares the expected handle surfaces per species', () => {
    expect(Object.keys(getAnimalIkConfig('cat').limbs)).toEqual([
      'frontLeftPaw',
      'frontRightPaw',
      'backLeftPaw',
      'backRightPaw',
    ]);
    expect(Object.keys(getAnimalIkConfig('bird').limbs).sort()).toEqual([
      'leftFoot',
      'leftWingTip',
      'rightFoot',
      'rightWingTip',
    ]);
    expect(getAnimalIkConfig('horse').pinEffectors).toEqual([
      'frontLeftHoof',
      'frontRightHoof',
      'backLeftHoof',
      'backRightHoof',
    ]);
    expect(Object.keys(getAnimalIkConfig('dog').aims)).toEqual(['head', 'chest', 'tailTip']);
    expect(Object.keys(getAnimalIkConfig('bird').aims)).toEqual(['head', 'tailTip']);
  });
});

describe('solveAnimalLimbIk', () => {
  it('reaches a reachable cat paw target within 2 cm with no NaN and intact bone lengths', () => {
    const { rig } = buildSyntheticRig('cat');
    const config = getAnimalIkConfig('cat');
    const effector = 'frontLeftPaw';
    const chain = config.limbs[effector]!;

    const before = chainLengths(rig, chain);
    const start = worldPos(rig, effector);
    const target: Vec3 = [start.x + 0.02, start.y + 0.04, start.z + 0.02];

    const patch = solveAnimalLimbIk({ rig, config, effector, targetWorld: target, clamp: clampFor('cat') });
    rig.root.updateMatrixWorld(true);

    const end = worldPos(rig, effector);
    expect(dist3([end.x, end.y, end.z], target)).toBeLessThan(0.02);
    expectValidPoseQuats(patch);
    expectChainLengthsPreserved(rig, chain, before);
  });

  it('solves bird wing tip and talon chains without NaN or disconnect', () => {
    const { rig } = buildSyntheticRig('bird');
    const config = getAnimalIkConfig('bird');

    for (const effector of ['leftWingTip', 'leftFoot'] as const) {
      const chain = config.limbs[effector]!;
      const before = chainLengths(rig, chain);
      const start = worldPos(rig, effector);
      const target: Vec3 = [start.x + 0.03, start.y + 0.02, start.z - 0.03];

      const patch = solveAnimalLimbIk({ rig, config, effector, targetWorld: target, clamp: clampFor('bird') });
      rig.root.updateMatrixWorld(true);

      const end = worldPos(rig, effector);
      expect(dist3([end.x, end.y, end.z], target)).toBeLessThan(0.02);
      expectValidPoseQuats(patch);
      expectChainLengthsPreserved(rig, chain, before);
    }
  });

  it('never over-extends beyond 0.99 * reach for a far target', () => {
    const { rig } = buildSyntheticRig('cat');
    const config = getAnimalIkConfig('cat');
    const effector = 'frontLeftPaw';
    const chain = config.limbs[effector]!;
    const proximal = rig.boneByName[chain.bones[0]!]!;
    const reach = chainLengths(rig, chain).reduce((a, b) => a + b, 0);

    const start = worldPos(rig, effector);
    const far: Vec3 = [start.x + 1.0, start.y + 1.0, start.z + 1.0];
    const patch = solveAnimalLimbIk({ rig, config, effector, targetWorld: far, clamp: clampFor('cat') });
    rig.root.updateMatrixWorld(true);

    const span = worldPos(rig, effector).distanceTo(proximal.getWorldPosition(new THREE.Vector3()));
    expect(span).toBeLessThanOrEqual(reach * 0.99 + 1e-3);
    expectValidPoseQuats(patch);
  });
});

describe('solveAnimalRootDrag', () => {
  it('keeps all 4 pinned paws anchored while lowering hips into a crouch, never clipping below y = 0', () => {
    const { rig, root } = buildSyntheticRig('cat');
    const config = getAnimalIkConfig('cat');

    // Ground the animal so the lowest paw rests exactly on y = 0.
    root.updateMatrixWorld(true);
    let minY = Infinity;
    for (const f of config.floorEffectors) {
      minY = Math.min(minY, worldPos(rig, f).y);
    }
    root.position.y = -minY;
    root.updateMatrixWorld(true);

    const pins: AnimalPin[] = config.pinEffectors.map((f) => {
      const p = worldPos(rig, f);
      return { effector: f, position: [p.x, p.y, p.z] as Vec3 };
    });

    const hipsWorld = worldPos(rig, 'hips');
    const hipsTarget: Vec3 = [hipsWorld.x, hipsWorld.y - 0.04, hipsWorld.z];

    const res = solveAnimalRootDrag({
      rig,
      config,
      position: [root.position.x, root.position.y, root.position.z],
      hipsWorldTarget: hipsTarget,
      pins,
      groundContact: true,
      clamp: clampFor('cat'),
    });

    root.position.set(res.position[0], res.position[1], res.position[2]);
    root.updateMatrixWorld(true);

    // Hips actually lowered.
    expect(worldPos(rig, 'hips').y).toBeLessThan(hipsWorld.y - 0.02);

    // Pinned paws stayed planted and nothing clipped below the floor.
    // (Anchor accuracy is bounded by the rig.json joint limits: with limits on, the leg can only
    // fold so far before `clampAnimalBone` binds, so we allow a small ~2 cm sink.)
    for (const pin of pins) {
      const p = worldPos(rig, pin.effector);
      expect(dist3([p.x, p.y, p.z], pin.position)).toBeLessThan(0.02);
      expect(p.y).toBeGreaterThanOrEqual(-0.02);
    }
    expectValidPoseQuats(res.pose);
  });
});

describe('solveAnimalAimDrag', () => {
  it('moves the cat head toward the target by bending neck and spine', () => {
    const { rig } = buildSyntheticRig('cat');
    const config = getAnimalIkConfig('cat');

    const start = worldPos(rig, 'head');
    const target: Vec3 = [start.x + 0.02, start.y + 0.015, start.z + 0.02];
    const initialDist = dist3([start.x, start.y, start.z], target);

    const patch = solveAnimalAimDrag({ rig, config, handle: 'head', targetWorld: target, clamp: clampFor('cat') });
    rig.root.updateMatrixWorld(true);

    const end = worldPos(rig, 'head');
    expect(dist3([end.x, end.y, end.z], target)).toBeLessThan(initialDist * 0.6);
    expectValidPoseQuats(patch);
  });

  it('curls the cat tail tip toward the target', () => {
    const { rig } = buildSyntheticRig('cat');
    const config = getAnimalIkConfig('cat');

    const start = worldPos(rig, 'tail4');
    const target: Vec3 = [start.x + 0.05, start.y - 0.02, start.z - 0.04];
    const initialDist = dist3([start.x, start.y, start.z], target);

    const patch = solveAnimalAimDrag({ rig, config, handle: 'tailTip', targetWorld: target, clamp: clampFor('cat') });
    rig.root.updateMatrixWorld(true);

    const end = worldPos(rig, 'tail4');
    expect(dist3([end.x, end.y, end.z], target)).toBeLessThan(initialDist * 0.4);
    expectValidPoseQuats(patch);
  });

  it('moves the bird head toward the target via chest and neck', () => {
    const { rig } = buildSyntheticRig('bird');
    const config = getAnimalIkConfig('bird');

    const start = worldPos(rig, 'head');
    const target: Vec3 = [start.x + 0.02, start.y + 0.015, start.z + 0.02];
    const initialDist = dist3([start.x, start.y, start.z], target);

    const patch = solveAnimalAimDrag({ rig, config, handle: 'head', targetWorld: target, clamp: clampFor('bird') });
    rig.root.updateMatrixWorld(true);

    const end = worldPos(rig, 'head');
    const finalDist = dist3([end.x, end.y, end.z], target);
    expect(finalDist).toBeLessThan(initialDist);
    expect(finalDist).toBeLessThan(initialDist - 0.003);
    expectValidPoseQuats(patch);
  });
});

describe('applyAnimalPose', () => {
  it('resets missing bones to rest and applies present bones as rest * pose', () => {
    const { rig } = buildSyntheticRig('cat');
    const restHead = rig.restQuats.get('head')!;
    const delta: Quat = [0, 0, Math.sin(0.2), Math.cos(0.2)];

    applyAnimalPose(rig, { head: delta });
    const expected = restHead.clone().multiply(new THREE.Quaternion(...delta));
    expect(Math.abs(rig.boneByName.head!.quaternion.dot(expected))).toBeCloseTo(1, 5);

    applyAnimalPose(rig, {});
    expect(Math.abs(rig.boneByName.head!.quaternion.dot(restHead))).toBeCloseTo(1, 5);
  });
});
