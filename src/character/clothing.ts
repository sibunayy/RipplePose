import * as THREE from 'three';
import type { ClothingConfig } from '../doc/types';
import type { HumanBone } from '../rig/humanBones';

export type ClothingPartKind =
  | 'tee'
  | 'sweater'
  | 'jacket'
  | 'shorts'
  | 'pants'
  | 'skirt'
  | 'cape';

const BONE_NAME_ALIASES: Record<string, HumanBone> = {
  // VRM / canonical names
  hips: 'hips',
  spine: 'spine',
  chest: 'chest',
  upperChest: 'upperChest',
  neck: 'neck',
  head: 'head',
  leftShoulder: 'leftShoulder',
  rightShoulder: 'rightShoulder',
  leftUpperArm: 'leftUpperArm',
  rightUpperArm: 'rightUpperArm',
  leftLowerArm: 'leftLowerArm',
  rightLowerArm: 'rightLowerArm',
  leftHand: 'leftHand',
  rightHand: 'rightHand',
  leftUpperLeg: 'leftUpperLeg',
  rightUpperLeg: 'rightUpperLeg',
  leftLowerLeg: 'leftLowerLeg',
  rightLowerLeg: 'rightLowerLeg',
  leftFoot: 'leftFoot',
  rightFoot: 'rightFoot',
  leftToes: 'leftToes',
  rightToes: 'rightToes',
  // MakeHuman / MPFB GLB node names
  pelvis: 'hips',
  spine_01: 'spine',
  spine_02: 'chest',
  spine_03: 'upperChest',
  neck_01: 'neck',
  clavicle_l: 'leftShoulder',
  clavicle_r: 'rightShoulder',
  upperarm_l: 'leftUpperArm',
  upperarm_r: 'rightUpperArm',
  lowerarm_l: 'leftLowerArm',
  lowerarm_r: 'rightLowerArm',
  hand_l: 'leftHand',
  hand_r: 'rightHand',
  thigh_l: 'leftUpperLeg',
  thigh_r: 'rightUpperLeg',
  calf_l: 'leftLowerLeg',
  calf_r: 'rightLowerLeg',
  foot_l: 'leftFoot',
  foot_r: 'rightFoot',
  ball_l: 'leftToes',
  ball_r: 'rightToes',
};

interface CapeRigLookup {
  boneIndex: Partial<Record<HumanBone, number>>;
  bonePos: Partial<Record<HumanBone, THREE.Vector3>>;
}

function resolveCapeRigLookup(mesh: THREE.SkinnedMesh): CapeRigLookup {
  const skel = mesh.skeleton;
  const boneIndex: Partial<Record<HumanBone, number>> = {};
  const bonePos: Partial<Record<HumanBone, THREE.Vector3>> = {};

  const invBind = new THREE.Matrix4();
  const meshInv = mesh.bindMatrixInverse.clone();
  const invWorld = new THREE.Matrix4();
  const hasMeshWorld = Math.abs(mesh.matrixWorld.determinant()) > 1e-10;
  if (hasMeshWorld) invWorld.copy(mesh.matrixWorld).invert();

  skel.bones.forEach((b, i) => {
    const human = BONE_NAME_ALIASES[b.name] ?? null;
    if (!human) return;
    boneIndex[human] = i;

    const bi = skel.boneInverses[i];
    if (bi && Math.abs(bi.determinant()) > 1e-10) {
      invBind.copy(bi).invert();
      const meshMat = meshInv.clone().multiply(invBind);
      bonePos[human] = new THREE.Vector3().setFromMatrixPosition(meshMat);
    } else {
      const wp = new THREE.Vector3();
      b.getWorldPosition(wp);
      if (hasMeshWorld) wp.applyMatrix4(invWorld);
      bonePos[human] = wp;
    }
  });

  return { boneIndex, bonePos };
}

function createCapeGeometry(mannequinMesh: THREE.SkinnedMesh): THREE.BufferGeometry | null {
  const lookup = resolveCapeRigLookup(mannequinMesh);
  const upperChestIdx = lookup.boneIndex.upperChest ?? lookup.boneIndex.chest ?? lookup.boneIndex.spine;
  if (upperChestIdx === undefined) return null;
  const chestIdx = lookup.boneIndex.chest ?? upperChestIdx;
  const spineIdx = lookup.boneIndex.spine ?? chestIdx;
  const hipsIdx = lookup.boneIndex.hips ?? spineIdx;
  const lShoulderIdx = lookup.boneIndex.leftShoulder ?? upperChestIdx;
  const rShoulderIdx = lookup.boneIndex.rightShoulder ?? upperChestIdx;

  const upperPos = lookup.bonePos.upperChest ?? lookup.bonePos.chest ?? new THREE.Vector3(0, 1.32, 0);
  const neckPos = lookup.bonePos.neck ?? new THREE.Vector3(0, 1.44, 0.01);
  const lArmPos = lookup.bonePos.leftUpperArm;
  const rArmPos = lookup.bonePos.rightUpperArm;
  const calfPos = lookup.bonePos.leftLowerLeg;

  const shoulderHalfW =
    lArmPos && rArmPos ? Math.max(0.16, Math.abs(lArmPos.x - rArmPos.x) * 0.52) : 0.2;
  const topY = neckPos.y - 0.01;
  const bottomY = calfPos ? calfPos.y + 0.06 : upperPos.y - 0.92;
  const dropLen = Math.max(0.65, topY - bottomY);

  const wSegs = 16;
  const hSegs = 14;
  const positions: number[] = [];
  const skinIndices: number[] = [];
  const skinWeights: number[] = [];
  const indices: number[] = [];

  for (let ih = 0; ih <= hSegs; ih++) {
    const v = ih / hSegs; // 0 = shoulders, 1 = hem
    const y = topY - v * dropLen;
    const widthScale = 1 + 0.42 * Math.pow(v, 0.9);
    const backOffset = 0.085 + 0.14 * Math.sin(v * Math.PI * 0.55) + 0.04 * v;

    for (let iw = 0; iw <= wSegs; iw++) {
      const u = iw / wSegs; // 0..1 left to right
      const s = (u - 0.5) * 2; // -1..1
      const x = upperPos.x + s * shoulderHalfW * widthScale;
      const shoulderWrapZ = (1 - v) * 0.045 * (1 - s * s);
      const fold = 0.016 * Math.pow(v, 0.7) * Math.sin(s * Math.PI * 3.5);
      const z = upperPos.z - backOffset + shoulderWrapZ + fold;
      const yCurve = y - (1 - v) * 0.025 * Math.abs(s);
      positions.push(x, yCurve, z);

      if (v < 0.25) {
        const edge = Math.min(1, Math.abs(s));
        const shoulderIdx = s >= 0 ? lShoulderIdx : rShoulderIdx;
        skinIndices.push(upperChestIdx, shoulderIdx, chestIdx, 0);
        skinWeights.push((1 - edge * 0.55) * 0.8, edge * 0.55 * 0.8, 0.2, 0);
      } else if (v < 0.6) {
        const t = (v - 0.25) / 0.35;
        skinIndices.push(upperChestIdx, chestIdx, spineIdx, 0);
        skinWeights.push((1 - t) * 0.5, 0.5, t * 0.5, 0);
      } else {
        const t = (v - 0.6) / 0.4;
        skinIndices.push(chestIdx, spineIdx, hipsIdx, 0);
        skinWeights.push((1 - t) * 0.35, 0.45, 0.2 + t * 0.35, 0);
      }
    }
  }

  for (let ih = 0; ih < hSegs; ih++) {
    for (let iw = 0; iw < wSegs; iw++) {
      const a = ih * (wSegs + 1) + iw;
      const b = a + 1;
      const c = a + (wSegs + 1);
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setIndex(indices);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Procedural draped cape anchored at upperChest & shoulders, hanging down behind (-Z).
 * Standard tops, bottoms, hats and hair use real CC0 sculpted GLBs in `src/character/wardrobe.ts`.
 */
export function buildCapeMesh(
  mannequinMesh: THREE.SkinnedMesh,
  color: string,
  objectId?: string,
): THREE.SkinnedMesh | null {
  const geo = createCapeGeometry(mannequinMesh);
  if (!geo) return null;

  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.72,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const skinned = new THREE.SkinnedMesh(geo, mat);
  skinned.name = 'wardrobe_cape';
  skinned.castShadow = true;
  skinned.receiveShadow = true;
  skinned.frustumCulled = false;
  skinned.userData.lookRole = 'subject';
  skinned.userData.clothingPart = 'cape';
  skinned.userData.wardrobeSlot = 'outer';
  if (objectId) skinned.userData.sceneObjectId = objectId;
  skinned.bind(mannequinMesh.skeleton, mannequinMesh.bindMatrix);
  return skinned;
}

/** Updates an existing cape mesh's geometry after a body morph/proportion bake. */
export function refitCapeMesh(
  capeMesh: THREE.SkinnedMesh,
  mannequinMesh: THREE.SkinnedMesh,
): void {
  const nextGeo = createCapeGeometry(mannequinMesh);
  if (!nextGeo) return;
  const oldGeo = capeMesh.geometry;
  capeMesh.geometry = nextGeo;
  oldGeo.dispose();
  capeMesh.bind(mannequinMesh.skeleton, mannequinMesh.bindMatrix);
}

/**
 * Synchronous procedural clothing hook kept for compatibility: returns the optional draped `cape`
 * when selected. Sculpted tops, bottoms, hair and hat GLBs are loaded via `src/character/wardrobe.ts`.
 */
export function buildClothingMeshes(
  mannequinMesh: THREE.SkinnedMesh,
  config: ClothingConfig,
  objectId?: string,
): THREE.SkinnedMesh[] {
  if (config.outer !== 'cape') return [];
  const cape = buildCapeMesh(mannequinMesh, config.color, objectId);
  return cape ? [cape] : [];
}

/** Disposes geometries and materials of clothing meshes cleanly. */
export function disposeClothingMeshes(meshes: readonly THREE.SkinnedMesh[]): void {
  for (const m of meshes) {
    m.geometry.dispose();
    if (Array.isArray(m.material)) {
      for (const mat of m.material) mat.dispose();
    } else {
      m.material.dispose();
    }
  }
}
