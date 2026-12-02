import * as THREE from 'three';
import type { ClothingConfig } from '../doc/types';
import type { HumanBone } from '../rig/humanBones';

export type ClothingPartKind =
  | 'tee'
  | 'hoodie'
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

interface RigLookup {
  boneIndex: Partial<Record<HumanBone, number>>;
  humanOfIndex: (HumanBone | null)[];
  bonePos: Partial<Record<HumanBone, THREE.Vector3>>;
}

function resolveRigLookup(mesh: THREE.SkinnedMesh): RigLookup {
  const skel = mesh.skeleton;
  const boneIndex: Partial<Record<HumanBone, number>> = {};
  const humanOfIndex: (HumanBone | null)[] = skel.bones.map(() => null);
  const bonePos: Partial<Record<HumanBone, THREE.Vector3>> = {};

  const invBind = new THREE.Matrix4();
  const meshInv = mesh.bindMatrixInverse.clone();
  const invWorld = new THREE.Matrix4();
  const hasMeshWorld = Math.abs(mesh.matrixWorld.determinant()) > 1e-10;
  if (hasMeshWorld) invWorld.copy(mesh.matrixWorld).invert();

  skel.bones.forEach((b, i) => {
    const human = BONE_NAME_ALIASES[b.name] ?? null;
    humanOfIndex[i] = human;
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

  return { boneIndex, humanOfIndex, bonePos };
}

function tAlongSegment(
  vx: number,
  vy: number,
  vz: number,
  a: THREE.Vector3 | undefined,
  b: THREE.Vector3 | undefined,
): number {
  if (!a || !b) return 0;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const lenSq = dx * dx + dy * dy + dz * dz;
  if (lenSq < 1e-8) return 0;
  return ((vx - a.x) * dx + (vy - a.y) * dy + (vz - a.z) * dz) / lenSq;
}

function createClothingMaterial(color: string): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.85,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
}

function finalizeSkinnedMesh(
  geo: THREE.BufferGeometry,
  mannequinMesh: THREE.SkinnedMesh,
  color: string,
  kind: ClothingPartKind,
): THREE.SkinnedMesh {
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  const mat = createClothingMaterial(color);
  const skinned = new THREE.SkinnedMesh(geo, mat);
  skinned.castShadow = true;
  skinned.receiveShadow = true;
  skinned.frustumCulled = false;
  skinned.userData.lookRole = 'subject';
  skinned.userData.clothingPart = kind;
  skinned.bind(mannequinMesh.skeleton, mannequinMesh.bindMatrix);
  return skinned;
}

interface VertexWeights {
  hips: number;
  torso: number;
  neck: number;
  head: number;
  lUpperArm: number;
  rUpperArm: number;
  lLowerArm: number;
  rLowerArm: number;
  lHand: number;
  rHand: number;
  lUpperLeg: number;
  rUpperLeg: number;
  lLowerLeg: number;
  rLowerLeg: number;
  lFoot: number;
  rFoot: number;
}

function readVertexWeights(
  v: number,
  siAttr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  swAttr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  humanOfIndex: (HumanBone | null)[],
  out: VertexWeights,
): void {
  out.hips = 0;
  out.torso = 0;
  out.neck = 0;
  out.head = 0;
  out.lUpperArm = 0;
  out.rUpperArm = 0;
  out.lLowerArm = 0;
  out.rLowerArm = 0;
  out.lHand = 0;
  out.rHand = 0;
  out.lUpperLeg = 0;
  out.rUpperLeg = 0;
  out.lLowerLeg = 0;
  out.rLowerLeg = 0;
  out.lFoot = 0;
  out.rFoot = 0;

  for (let j = 0; j < 4; j++) {
    const w = swAttr.getComponent(v, j);
    if (w <= 0) continue;
    const bi = Math.round(siAttr.getComponent(v, j));
    const h = humanOfIndex[bi];
    if (!h) continue;
    switch (h) {
      case 'hips':
        out.hips += w;
        break;
      case 'spine':
      case 'chest':
      case 'upperChest':
      case 'leftShoulder':
      case 'rightShoulder':
        out.torso += w;
        break;
      case 'neck':
        out.neck += w;
        break;
      case 'head':
        out.head += w;
        break;
      case 'leftUpperArm':
        out.lUpperArm += w;
        break;
      case 'rightUpperArm':
        out.rUpperArm += w;
        break;
      case 'leftLowerArm':
        out.lLowerArm += w;
        break;
      case 'rightLowerArm':
        out.rLowerArm += w;
        break;
      case 'leftHand':
        out.lHand += w;
        break;
      case 'rightHand':
        out.rHand += w;
        break;
      case 'leftUpperLeg':
        out.lUpperLeg += w;
        break;
      case 'rightUpperLeg':
        out.rUpperLeg += w;
        break;
      case 'leftLowerLeg':
        out.lLowerLeg += w;
        break;
      case 'rightLowerLeg':
        out.rLowerLeg += w;
        break;
      case 'leftFoot':
      case 'leftToes':
        out.lFoot += w;
        break;
      case 'rightFoot':
      case 'rightToes':
        out.rFoot += w;
        break;
      default:
        // Fingers belong to hands
        if (h.startsWith('left')) out.lHand += w;
        else if (h.startsWith('right')) out.rHand += w;
        break;
    }
  }
}

/**
 * Extracts a subset of triangles from `mannequinMesh.geometry` where `includeVertex(v)` is true
 * for all 3 vertices, pushes vertices outward along their normals, and preserves skinning.
 */
function extractGarmentShell(
  mannequinMesh: THREE.SkinnedMesh,
  includeVertex: (v: number, vx: number, vy: number, vz: number, w: VertexWeights) => boolean,
  offsetForVertex: (v: number, vx: number, vy: number, vz: number, w: VertexWeights) => number,
  humanOfIndex: (HumanBone | null)[],
): THREE.BufferGeometry | null {
  const srcGeo = mannequinMesh.geometry;
  const posAttr = srcGeo.getAttribute('position');
  const nrmAttr = srcGeo.getAttribute('normal');
  const siAttr = srcGeo.getAttribute('skinIndex');
  const swAttr = srcGeo.getAttribute('skinWeight');
  if (!posAttr || !siAttr || !swAttr) return null;

  const vCount = posAttr.count;
  const included = new Uint8Array(vCount);
  const offsets = new Float32Array(vCount);
  const vw: VertexWeights = {
    hips: 0, torso: 0, neck: 0, head: 0,
    lUpperArm: 0, rUpperArm: 0, lLowerArm: 0, rLowerArm: 0, lHand: 0, rHand: 0,
    lUpperLeg: 0, rUpperLeg: 0, lLowerLeg: 0, rLowerLeg: 0, lFoot: 0, rFoot: 0,
  };

  for (let v = 0; v < vCount; v++) {
    readVertexWeights(v, siAttr, swAttr, humanOfIndex, vw);
    const vx = posAttr.getX(v);
    const vy = posAttr.getY(v);
    const vz = posAttr.getZ(v);
    if (includeVertex(v, vx, vy, vz, vw)) {
      included[v] = 1;
      offsets[v] = offsetForVertex(v, vx, vy, vz, vw);
    }
  }

  const indexAttr = srcGeo.getIndex();
  const triCount = indexAttr ? Math.floor(indexAttr.count / 3) : Math.floor(vCount / 3);
  const remap = new Int32Array(vCount).fill(-1);
  const keptVerts: number[] = [];
  const outIndices: number[] = [];

  for (let t = 0; t < triCount; t++) {
    const a = indexAttr ? indexAttr.getX(t * 3) : t * 3;
    const b = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
    const c = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;
    if (!included[a] || !included[b] || !included[c]) continue;

    for (const orig of [a, b, c]) {
      let mapped = remap[orig]!;
      if (mapped < 0) {
        mapped = keptVerts.length;
        remap[orig] = mapped;
        keptVerts.push(orig);
      }
      outIndices.push(mapped);
    }
  }

  if (outIndices.length === 0 || keptVerts.length === 0) return null;

  const outCount = keptVerts.length;
  const outPos = new Float32Array(outCount * 3);
  const outSi = new Uint16Array(outCount * 4);
  const outSw = new Float32Array(outCount * 4);

  for (let i = 0; i < outCount; i++) {
    const srcV = keptVerts[i]!;
    const off = offsets[srcV]!;
    let nx = 0;
    let ny = 0;
    let nz = 0;
    if (nrmAttr) {
      nx = nrmAttr.getX(srcV);
      ny = nrmAttr.getY(srcV);
      nz = nrmAttr.getZ(srcV);
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;
    }
    outPos[i * 3] = posAttr.getX(srcV) + nx * off;
    outPos[i * 3 + 1] = posAttr.getY(srcV) + ny * off;
    outPos[i * 3 + 2] = posAttr.getZ(srcV) + nz * off;

    for (let j = 0; j < 4; j++) {
      outSi[i * 4 + j] = Math.round(siAttr.getComponent(srcV, j));
      outSw[i * 4 + j] = swAttr.getComponent(srcV, j);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setIndex(outIndices);
  geo.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(outSi, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(outSw, 4));
  return geo;
}

/** Procedural resting hood volume behind neck/upperChest for the hoodie. */
function buildHoodVolume(lookup: RigLookup): THREE.BufferGeometry | null {
  const upperChestIdx = lookup.boneIndex.upperChest ?? lookup.boneIndex.chest ?? lookup.boneIndex.spine;
  if (upperChestIdx === undefined) return null;
  const neckIdx = lookup.boneIndex.neck ?? upperChestIdx;
  const upperChestPos = lookup.bonePos.upperChest ?? lookup.bonePos.chest ?? new THREE.Vector3(0, 1.32, 0);
  const neckPos = lookup.bonePos.neck ?? new THREE.Vector3(0, 1.44, 0.01);

  const centerX = upperChestPos.x;
  const baseY = (upperChestPos.y + neckPos.y) * 0.5 + 0.02;
  const baseZ = neckPos.z - 0.04;

  const uSegs = 12;
  const vSegs = 6;
  const positions: number[] = [];
  const skinIndices: number[] = [];
  const skinWeights: number[] = [];
  const indices: number[] = [];

  for (let iv = 0; iv <= vSegs; iv++) {
    const v = iv / vSegs; // 0 = collar base, 1 = back hood fold
    const wNeck = 0.25 + 0.35 * (1 - v);
    const wChest = 1 - wNeck;
    for (let iu = 0; iu <= uSegs; iu++) {
      const u = iu / uSegs;
      const angle = (u - 0.5) * Math.PI * 1.25; // wraps around back & sides
      const r = 0.085 + 0.045 * Math.sin(v * Math.PI);
      const x = centerX + Math.sin(angle) * r;
      const z = baseZ - Math.cos(angle) * r * (0.65 + 0.55 * v);
      const y = baseY + 0.055 * (1 - v) - 0.065 * v + 0.015 * Math.cos(angle);
      positions.push(x, y, z);
      skinIndices.push(upperChestIdx, neckIdx, 0, 0);
      skinWeights.push(wChest, wNeck, 0, 0);
    }
  }

  for (let iv = 0; iv < vSegs; iv++) {
    for (let iu = 0; iu < uSegs; iu++) {
      const a = iv * (uSegs + 1) + iu;
      const b = a + 1;
      const c = a + (uSegs + 1);
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setIndex(indices);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  return geo;
}

/** Procedural A-line skirt mesh skinned to hips + upper legs. */
function buildSkirtMesh(
  mannequinMesh: THREE.SkinnedMesh,
  lookup: RigLookup,
  color: string,
): THREE.SkinnedMesh | null {
  const hipsIdx = lookup.boneIndex.hips;
  if (hipsIdx === undefined) return null;
  const lLegIdx = lookup.boneIndex.leftUpperLeg ?? hipsIdx;
  const rLegIdx = lookup.boneIndex.rightUpperLeg ?? hipsIdx;

  const hipsPos = lookup.bonePos.hips ?? new THREE.Vector3(0, 0.87, 0.01);
  const lLegPos = lookup.bonePos.leftUpperLeg;
  const rLegPos = lookup.bonePos.rightUpperLeg;
  const lKneePos = lookup.bonePos.leftLowerLeg;

  const hipHalfWidth = lLegPos && rLegPos ? Math.max(0.08, Math.abs(lLegPos.x - rLegPos.x) * 0.5) : 0.1;
  const waistRadiusX = hipHalfWidth * 1.48;
  const waistRadiusZ = hipHalfWidth * 1.15;
  const waistY = hipsPos.y + 0.045;
  const legMidY = lLegPos && lKneePos ? (lLegPos.y + lKneePos.y) * 0.5 : hipsPos.y - 0.22;
  const skirtLen = Math.max(0.24, waistY - legMidY + 0.04);

  const radialSegs = 28;
  const heightSegs = 7;
  const positions: number[] = [];
  const skinIndices: number[] = [];
  const skinWeights: number[] = [];
  const indices: number[] = [];

  for (let ih = 0; ih <= heightSegs; ih++) {
    const v = ih / heightSegs;
    const y = waistY - v * skirtLen;
    const flare = 1 + 0.62 * Math.pow(v, 1.1);
    const legFollow = v * v * 0.65; // smooth lift with thighs

    for (let ir = 0; ir <= radialSegs; ir++) {
      const theta = (ir / radialSegs) * Math.PI * 2;
      const pleat = 1 + 0.032 * v * Math.sin(theta * 10);
      const rx = waistRadiusX * flare * pleat;
      const rz = waistRadiusZ * flare * pleat;
      const x = hipsPos.x + Math.sin(theta) * rx;
      const z = hipsPos.z + Math.cos(theta) * rz;
      positions.push(x, y, z);

      // Blend hips + left/right thigh by X side
      const sideX = Math.sin(theta);
      if (Math.abs(sideX) < 0.15) {
        const half = legFollow * 0.5;
        skinIndices.push(hipsIdx, lLegIdx, rLegIdx, 0);
        skinWeights.push(1 - legFollow, half, half, 0);
      } else if (sideX > 0) {
        const wLeg = legFollow * Math.min(1, sideX * 1.15);
        skinIndices.push(hipsIdx, lLegIdx, 0, 0);
        skinWeights.push(1 - wLeg, wLeg, 0, 0);
      } else {
        const wLeg = legFollow * Math.min(1, -sideX * 1.15);
        skinIndices.push(hipsIdx, rLegIdx, 0, 0);
        skinWeights.push(1 - wLeg, wLeg, 0, 0);
      }
    }
  }

  for (let ih = 0; ih < heightSegs; ih++) {
    for (let ir = 0; ir < radialSegs; ir++) {
      const a = ih * (radialSegs + 1) + ir;
      const b = a + 1;
      const c = a + (radialSegs + 1);
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setIndex(indices);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

  return finalizeSkinnedMesh(geo, mannequinMesh, color, 'skirt');
}

/** Procedural draped cape mesh anchored at upperChest & shoulders, hanging down behind (-Z). */
function buildCapeMesh(
  mannequinMesh: THREE.SkinnedMesh,
  lookup: RigLookup,
  color: string,
): THREE.SkinnedMesh | null {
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

      // Skinning weights from top to bottom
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

  return finalizeSkinnedMesh(geo, mannequinMesh, color, 'cape');
}

/**
 * Builds fitted, pose-following `THREE.SkinnedMesh` garments directly from `mannequinMesh`'s
 * live geometry and skeleton. Returns `[]` when all clothing slots are `'none'`.
 */
export function buildClothingMeshes(
  mannequinMesh: THREE.SkinnedMesh,
  config: ClothingConfig,
): THREE.SkinnedMesh[] {
  if (config.top === 'none' && config.bottom === 'none' && config.outer === 'none') {
    return [];
  }

  const lookup = resolveRigLookup(mannequinMesh);
  const { humanOfIndex, bonePos } = lookup;
  const meshes: THREE.SkinnedMesh[] = [];

  const hipsY = bonePos.hips?.y ?? 0.87;
  const spineY = bonePos.spine?.y ?? 0.96;
  const chestX = bonePos.chest?.x ?? 0;
  const chestZ = bonePos.chest?.z ?? 0;
  const upperChestY = bonePos.upperChest?.y ?? 1.25;
  const neckY = bonePos.neck?.y ?? 1.42;

  // 1. TOP
  if (config.top === 'tee') {
    const geo = extractGarmentShell(
      mannequinMesh,
      (_v, _vx, vy, _vz, w) => {
        if (w.head > 0.15 || w.neck > 0.45) return false;
        const inTorso = w.torso > 0.35 || (w.hips > 0.25 && vy >= hipsY + 0.01);
        const inLArm =
          w.lUpperArm > 0.35 &&
          w.lLowerArm < 0.2 &&
          tAlongSegment(_vx, vy, _vz, bonePos.leftUpperArm, bonePos.leftLowerArm) <= 0.52;
        const inRArm =
          w.rUpperArm > 0.35 &&
          w.rLowerArm < 0.2 &&
          tAlongSegment(_vx, vy, _vz, bonePos.rightUpperArm, bonePos.rightLowerArm) <= 0.52;
        return inTorso || inLArm || inRArm;
      },
      () => 0.009,
      humanOfIndex,
    );
    if (geo) meshes.push(finalizeSkinnedMesh(geo, mannequinMesh, config.color, 'tee'));
  } else if (config.top === 'hoodie') {
    const geo = extractGarmentShell(
      mannequinMesh,
      (_v, vx, vy, vz, w) => {
        if (w.head > 0.15 || w.neck > 0.55) return false;
        const inTorso = w.torso > 0.3 || (w.hips > 0.2 && vy >= hipsY - 0.02);
        const inLArm =
          w.lUpperArm + w.lLowerArm > 0.35 &&
          w.lHand < 0.25 &&
          tAlongSegment(vx, vy, vz, bonePos.leftLowerArm, bonePos.leftHand) <= 0.92;
        const inRArm =
          w.rUpperArm + w.rLowerArm > 0.35 &&
          w.rHand < 0.25 &&
          tAlongSegment(vx, vy, vz, bonePos.rightLowerArm, bonePos.rightHand) <= 0.92;
        return inTorso || inLArm || inRArm;
      },
      () => 0.014,
      humanOfIndex,
    );
    if (geo) meshes.push(finalizeSkinnedMesh(geo, mannequinMesh, config.color, 'hoodie'));
    const hoodGeo = buildHoodVolume(lookup);
    if (hoodGeo) meshes.push(finalizeSkinnedMesh(hoodGeo, mannequinMesh, config.color, 'hoodie'));
  } else if (config.top === 'jacket') {
    const geo = extractGarmentShell(
      mannequinMesh,
      (_v, vx, vy, vz, w) => {
        if (w.head > 0.15 || w.neck > 0.55) return false;
        // Open-front lapel split along front +Z centerline
        if (vz > chestZ + 0.015 && Math.abs(vx - chestX) < 0.026 && vy < neckY - 0.01) {
          return false;
        }
        const inTorso = w.torso > 0.3 || (w.hips > 0.2 && vy >= hipsY - 0.02);
        const inLArm =
          w.lUpperArm + w.lLowerArm > 0.35 &&
          w.lHand < 0.25 &&
          tAlongSegment(vx, vy, vz, bonePos.leftLowerArm, bonePos.leftHand) <= 0.92;
        const inRArm =
          w.rUpperArm + w.rLowerArm > 0.35 &&
          w.rHand < 0.25 &&
          tAlongSegment(vx, vy, vz, bonePos.rightLowerArm, bonePos.rightHand) <= 0.92;
        return inTorso || inLArm || inRArm;
      },
      (_v, _vx, vy) => (vy >= upperChestY + 0.04 ? 0.017 : 0.013),
      humanOfIndex,
    );
    if (geo) meshes.push(finalizeSkinnedMesh(geo, mannequinMesh, config.color, 'jacket'));
  }

  // 2. BOTTOM
  if (config.bottom === 'shorts') {
    const geo = extractGarmentShell(
      mannequinMesh,
      (_v, vx, vy, vz, w) => {
        const inHips = w.hips > 0.3 && vy <= spineY + 0.02;
        const inLLeg =
          w.lUpperLeg > 0.35 &&
          w.lLowerLeg < 0.2 &&
          tAlongSegment(vx, vy, vz, bonePos.leftUpperLeg, bonePos.leftLowerLeg) <= 0.55;
        const inRLeg =
          w.rUpperLeg > 0.35 &&
          w.rLowerLeg < 0.2 &&
          tAlongSegment(vx, vy, vz, bonePos.rightUpperLeg, bonePos.rightLowerLeg) <= 0.55;
        return inHips || inLLeg || inRLeg;
      },
      () => 0.01,
      humanOfIndex,
    );
    if (geo) meshes.push(finalizeSkinnedMesh(geo, mannequinMesh, config.color, 'shorts'));
  } else if (config.bottom === 'pants') {
    const geo = extractGarmentShell(
      mannequinMesh,
      (_v, vx, vy, vz, w) => {
        if (w.lFoot > 0.25 || w.rFoot > 0.25) return false;
        const inHips = w.hips > 0.3 && vy <= spineY + 0.02;
        const inLLeg =
          w.lUpperLeg + w.lLowerLeg > 0.35 &&
          tAlongSegment(vx, vy, vz, bonePos.leftLowerLeg, bonePos.leftFoot) <= 0.92;
        const inRLeg =
          w.rUpperLeg + w.rLowerLeg > 0.35 &&
          tAlongSegment(vx, vy, vz, bonePos.rightLowerLeg, bonePos.rightFoot) <= 0.92;
        return inHips || inLLeg || inRLeg;
      },
      () => 0.011,
      humanOfIndex,
    );
    if (geo) meshes.push(finalizeSkinnedMesh(geo, mannequinMesh, config.color, 'pants'));
  } else if (config.bottom === 'skirt') {
    const skirt = buildSkirtMesh(mannequinMesh, lookup, config.color);
    if (skirt) meshes.push(skirt);
  }

  // 3. OUTER
  if (config.outer === 'cape') {
    const cape = buildCapeMesh(mannequinMesh, lookup, config.color);
    if (cape) meshes.push(cape);
  }

  return meshes;
}

/** Disposes geometries and materials of clothing meshes created by `buildClothingMeshes`. */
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
