import * as THREE from 'three';
import type { AnimalSpecies, Quat, Vec3 } from '../doc/types';
import { decomposeSwingTwist } from '../rig/jointLimits';

export interface AnimalBoneDef {
  name: string;
  label: string;
  parent: string | null;
  position: Vec3;
  restQuat?: Quat;
  limit?: { swingX: number; swingZ: number; twist: number };
}

export interface AnimalPreset {
  id: string;
  label: string;
  pose: Partial<Record<string, Quat>>;
}

export interface AnimalRigManifest {
  species: AnimalSpecies;
  label: string;
  description: string;
  bones: readonly AnimalBoneDef[];
  presets: readonly AnimalPreset[];
}

export interface AnimalInstance {
  species: AnimalSpecies;
  root: THREE.Group;
  bones: THREE.Bone[];
  boneByName: Record<string, THREE.Bone>;
  restQuats: Map<string, THREE.Quaternion>;
  triangleCount: number;
  applyPose: (pose: Partial<Record<string, Quat>>) => void;
  dispose: () => void;
}

const deg = (d: number): number => (d * Math.PI) / 180;
const cleanZero = (n: number): number => (Math.abs(n) < 1e-10 ? 0 : Number(n.toFixed(6)));

const _euler = new THREE.Euler(0, 0, 0, 'XYZ');
const _qTmp = new THREE.Quaternion();

/** Local XYZ Euler degrees → unit quaternion `[x, y, z, w]`. */
function qDeg(x: number, y = 0, z = 0): Quat {
  _euler.set(deg(x), deg(y), deg(z), 'XYZ');
  _qTmp.setFromEuler(_euler).normalize();
  return [cleanZero(_qTmp.x), cleanZero(_qTmp.y), cleanZero(_qTmp.z), cleanZero(_qTmp.w)];
}

function normalizeQuatTuple(q: Quat): Quat {
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  if (!Number.isFinite(len) || len < 1e-12) return [0, 0, 0, 1];
  const inv = 1 / len;
  return [cleanZero(q[0] * inv), cleanZero(q[1] * inv), cleanZero(q[2] * inv), cleanZero(q[3] * inv)];
}

interface BoneSpec {
  name: string;
  label: string;
  parent: string | null;
  worldPos: Vec3;
  /** World-space direction that the bone's local +Y axis points along. */
  aim: Vec3;
  /** World-space direction roughly aligned with local +Z (`localX = normalize(localY × forwardHint)`). */
  forwardHint: Vec3;
  limit?: { swingX: number; swingZ: number; twist: number };
}

interface CompiledBone {
  def: AnimalBoneDef;
  worldPos: THREE.Vector3;
  worldQuat: THREE.Quaternion;
  length: number;
}

function basisQuat(aim: Vec3, forwardHint: Vec3): THREE.Quaternion {
  const y = new THREE.Vector3(aim[0], aim[1], aim[2]).normalize();
  const f = new THREE.Vector3(forwardHint[0], forwardHint[1], forwardHint[2]).normalize();
  const x = new THREE.Vector3().crossVectors(y, f);
  if (x.lengthSq() < 1e-8) {
    // Fallback perpendicular hint if aim and forwardHint are parallel
    const alt = Math.abs(y.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    x.crossVectors(y, alt);
  }
  x.normalize();
  const z = new THREE.Vector3().crossVectors(x, y).normalize();
  const m = new THREE.Matrix4().makeBasis(x, y, z);
  return new THREE.Quaternion().setFromRotationMatrix(m).normalize();
}

function compileRigBones(specs: readonly BoneSpec[]): {
  defs: AnimalBoneDef[];
  byName: Map<string, CompiledBone>;
} {
  const byName = new Map<string, CompiledBone>();
  const defs: AnimalBoneDef[] = [];

  for (const s of specs) {
    const worldPos = new THREE.Vector3(s.worldPos[0], s.worldPos[1], s.worldPos[2]);
    const worldQuat = basisQuat(s.aim, s.forwardHint);
    let pos: Vec3;
    let restQ: Quat;

    if (s.parent === null) {
      pos = [cleanZero(worldPos.x), cleanZero(worldPos.y), cleanZero(worldPos.z)];
      restQ = [cleanZero(worldQuat.x), cleanZero(worldQuat.y), cleanZero(worldQuat.z), cleanZero(worldQuat.w)];
    } else {
      const p = byName.get(s.parent);
      if (!p) throw new Error(`Missing parent bone "${s.parent}" for "${s.name}"`);
      const pInv = p.worldQuat.clone().invert();
      const localPos = worldPos.clone().sub(p.worldPos).applyQuaternion(pInv);
      const localQuat = pInv.clone().multiply(worldQuat).normalize();
      pos = [cleanZero(localPos.x), cleanZero(localPos.y), cleanZero(localPos.z)];
      restQ = [cleanZero(localQuat.x), cleanZero(localQuat.y), cleanZero(localQuat.z), cleanZero(localQuat.w)];
    }

    const isIdentity =
      Math.abs(restQ[0]) < 1e-6 &&
      Math.abs(restQ[1]) < 1e-6 &&
      Math.abs(restQ[2]) < 1e-6 &&
      Math.abs(Math.abs(restQ[3]) - 1) < 1e-6;

    const def: AnimalBoneDef = {
      name: s.name,
      label: s.label,
      parent: s.parent,
      position: pos,
      ...(isIdentity ? {} : { restQuat: restQ }),
      ...(s.limit ? { limit: s.limit } : {}),
    };
    defs.push(def);
    byName.set(s.name, { def, worldPos, worldQuat, length: 0 });
  }

  return { defs, byName };
}

// ============================================================================
// Rig Manifests (Cat, Dog, Bird, Horse)
// Coordinate convention: +Z forward, +Y up, +X animal left
// ============================================================================

const CAT_SPECS: readonly BoneSpec[] = [
  { name: 'hips', label: 'Hips', parent: null, worldPos: [0, 0.255, -0.135], aim: [0, 1, 0], forwardHint: [0, 0, 1] },
  {
    name: 'spine',
    label: 'Spine',
    parent: 'hips',
    worldPos: [0, 0.260, -0.045],
    aim: [0, 0.08, 1],
    forwardHint: [0, -1, 0.08],
    limit: { swingX: deg(40), swingZ: deg(50), twist: deg(45) },
  },
  {
    name: 'chest',
    label: 'Chest',
    parent: 'spine',
    worldPos: [0, 0.270, 0.075],
    aim: [0, 0.14, 1],
    forwardHint: [0, -1, 0.14],
    limit: { swingX: deg(35), swingZ: deg(45), twist: deg(35) },
  },
  {
    name: 'neck',
    label: 'Neck',
    parent: 'chest',
    worldPos: [0, 0.290, 0.165],
    aim: [0, 0.85, 0.52],
    forwardHint: [0, -0.52, 0.85],
    limit: { swingX: deg(45), swingZ: deg(55), twist: deg(45) },
  },
  {
    name: 'head',
    label: 'Head',
    parent: 'neck',
    worldPos: [0, 0.348, 0.205],
    aim: [0, 1, 0.12],
    forwardHint: [0, -0.12, 1],
    limit: { swingX: deg(45), swingZ: deg(50), twist: deg(60) },
  },
  {
    name: 'leftEar',
    label: 'Left Ear',
    parent: 'head',
    worldPos: [0.028, 0.390, 0.198],
    aim: [0.22, 1, 0.08],
    forwardHint: [0, -0.08, 1],
    limit: { swingX: deg(35), swingZ: deg(35), twist: deg(20) },
  },
  {
    name: 'rightEar',
    label: 'Right Ear',
    parent: 'head',
    worldPos: [-0.028, 0.390, 0.198],
    aim: [-0.22, 1, 0.08],
    forwardHint: [0, -0.08, 1],
    limit: { swingX: deg(35), swingZ: deg(35), twist: deg(20) },
  },
  {
    name: 'tail1',
    label: 'Tail Base',
    parent: 'hips',
    worldPos: [0, 0.272, -0.195],
    aim: [0, 0.40, -1],
    forwardHint: [0, -1, -0.40],
    limit: { swingX: deg(60), swingZ: deg(75), twist: deg(30) },
  },
  {
    name: 'tail2',
    label: 'Tail Mid',
    parent: 'tail1',
    worldPos: [0, 0.304, -0.275],
    aim: [0, 0.82, -0.58],
    forwardHint: [0, -0.58, -0.82],
    limit: { swingX: deg(60), swingZ: deg(70), twist: deg(30) },
  },
  {
    name: 'tail3',
    label: 'Tail Tip',
    parent: 'tail2',
    worldPos: [0, 0.372, -0.323],
    aim: [0, 0.96, -0.25],
    forwardHint: [0, -0.25, -0.96],
    limit: { swingX: deg(60), swingZ: deg(70), twist: deg(30) },
  },
  {
    name: 'frontLeftUpper',
    label: 'Front Left Upper',
    parent: 'chest',
    worldPos: [0.048, 0.235, 0.125],
    aim: [0, -1, -0.08],
    forwardHint: [0, 0.08, -1],
    limit: { swingX: deg(40), swingZ: deg(95), twist: deg(35) },
  },
  {
    name: 'frontLeftLower',
    label: 'Front Left Lower',
    parent: 'frontLeftUpper',
    worldPos: [0.048, 0.125, 0.116],
    aim: [0, -1, 0.09],
    forwardHint: [0, -0.09, -1],
    limit: { swingX: deg(25), swingZ: deg(120), twist: deg(25) },
  },
  {
    name: 'frontRightUpper',
    label: 'Front Right Upper',
    parent: 'chest',
    worldPos: [-0.048, 0.235, 0.125],
    aim: [0, -1, -0.08],
    forwardHint: [0, 0.08, -1],
    limit: { swingX: deg(40), swingZ: deg(95), twist: deg(35) },
  },
  {
    name: 'frontRightLower',
    label: 'Front Right Lower',
    parent: 'frontRightUpper',
    worldPos: [-0.048, 0.125, 0.116],
    aim: [0, -1, 0.09],
    forwardHint: [0, -0.09, -1],
    limit: { swingX: deg(25), swingZ: deg(120), twist: deg(25) },
  },
  {
    name: 'backLeftUpper',
    label: 'Back Left Upper',
    parent: 'hips',
    worldPos: [0.052, 0.245, -0.140],
    aim: [0, -1, 0.16],
    forwardHint: [0, -0.16, -1],
    limit: { swingX: deg(40), swingZ: deg(105), twist: deg(35) },
  },
  {
    name: 'backLeftLower',
    label: 'Back Left Lower',
    parent: 'backLeftUpper',
    worldPos: [0.052, 0.130, -0.122],
    aim: [0, -1, -0.15],
    forwardHint: [0, 0.15, -1],
    limit: { swingX: deg(25), swingZ: deg(120), twist: deg(25) },
  },
  {
    name: 'backRightUpper',
    label: 'Back Right Upper',
    parent: 'hips',
    worldPos: [-0.052, 0.245, -0.140],
    aim: [0, -1, 0.16],
    forwardHint: [0, -0.16, -1],
    limit: { swingX: deg(40), swingZ: deg(105), twist: deg(35) },
  },
  {
    name: 'backRightLower',
    label: 'Back Right Lower',
    parent: 'backRightUpper',
    worldPos: [-0.052, 0.130, -0.122],
    aim: [0, -1, -0.15],
    forwardHint: [0, 0.15, -1],
    limit: { swingX: deg(25), swingZ: deg(120), twist: deg(25) },
  },
];

const DOG_SPECS: readonly BoneSpec[] = [
  { name: 'hips', label: 'Hips', parent: null, worldPos: [0, 0.440, -0.220], aim: [0, 1, 0], forwardHint: [0, 0, 1] },
  {
    name: 'spine',
    label: 'Spine',
    parent: 'hips',
    worldPos: [0, 0.445, -0.075],
    aim: [0, 0.08, 1],
    forwardHint: [0, -1, 0.08],
    limit: { swingX: deg(35), swingZ: deg(45), twist: deg(35) },
  },
  {
    name: 'chest',
    label: 'Chest',
    parent: 'spine',
    worldPos: [0, 0.460, 0.110],
    aim: [0, 0.12, 1],
    forwardHint: [0, -1, 0.12],
    limit: { swingX: deg(30), swingZ: deg(40), twist: deg(30) },
  },
  {
    name: 'neck',
    label: 'Neck',
    parent: 'chest',
    worldPos: [0, 0.495, 0.245],
    aim: [0, 0.84, 0.54],
    forwardHint: [0, -0.54, 0.84],
    limit: { swingX: deg(40), swingZ: deg(55), twist: deg(40) },
  },
  {
    name: 'head',
    label: 'Head',
    parent: 'neck',
    worldPos: [0, 0.595, 0.310],
    aim: [0, 1, 0.12],
    forwardHint: [0, -0.12, 1],
    limit: { swingX: deg(45), swingZ: deg(50), twist: deg(55) },
  },
  {
    name: 'leftEar',
    label: 'Left Ear',
    parent: 'head',
    worldPos: [0.048, 0.652, 0.300],
    aim: [0.35, 0.92, 0.12],
    forwardHint: [0, -0.12, 1],
    limit: { swingX: deg(55), swingZ: deg(45), twist: deg(25) },
  },
  {
    name: 'rightEar',
    label: 'Right Ear',
    parent: 'head',
    worldPos: [-0.048, 0.652, 0.300],
    aim: [-0.35, 0.92, 0.12],
    forwardHint: [0, -0.12, 1],
    limit: { swingX: deg(55), swingZ: deg(45), twist: deg(25) },
  },
  {
    name: 'tail1',
    label: 'Tail Base',
    parent: 'hips',
    worldPos: [0, 0.465, -0.315],
    aim: [0, 0.50, -0.86],
    forwardHint: [0, -0.86, -0.50],
    limit: { swingX: deg(65), swingZ: deg(75), twist: deg(30) },
  },
  {
    name: 'tail2',
    label: 'Tail Mid',
    parent: 'tail1',
    worldPos: [0, 0.515, -0.400],
    aim: [0, 0.78, -0.62],
    forwardHint: [0, -0.62, -0.78],
    limit: { swingX: deg(65), swingZ: deg(65), twist: deg(30) },
  },
  {
    name: 'tail3',
    label: 'Tail Tip',
    parent: 'tail2',
    worldPos: [0, 0.578, -0.450],
    aim: [0, 0.92, -0.38],
    forwardHint: [0, -0.38, -0.92],
    limit: { swingX: deg(65), swingZ: deg(65), twist: deg(30) },
  },
  {
    name: 'frontLeftUpper',
    label: 'Front Left Upper',
    parent: 'chest',
    worldPos: [0.082, 0.405, 0.190],
    aim: [0, -1, -0.06],
    forwardHint: [0, 0.06, -1],
    limit: { swingX: deg(35), swingZ: deg(95), twist: deg(30) },
  },
  {
    name: 'frontLeftLower',
    label: 'Front Left Lower',
    parent: 'frontLeftUpper',
    worldPos: [0.082, 0.215, 0.178],
    aim: [0, -1, 0.07],
    forwardHint: [0, -0.07, -1],
    limit: { swingX: deg(25), swingZ: deg(120), twist: deg(20) },
  },
  {
    name: 'frontRightUpper',
    label: 'Front Right Upper',
    parent: 'chest',
    worldPos: [-0.082, 0.405, 0.190],
    aim: [0, -1, -0.06],
    forwardHint: [0, 0.06, -1],
    limit: { swingX: deg(35), swingZ: deg(95), twist: deg(30) },
  },
  {
    name: 'frontRightLower',
    label: 'Front Right Lower',
    parent: 'frontRightUpper',
    worldPos: [-0.082, 0.215, 0.178],
    aim: [0, -1, 0.07],
    forwardHint: [0, -0.07, -1],
    limit: { swingX: deg(25), swingZ: deg(120), twist: deg(20) },
  },
  {
    name: 'backLeftUpper',
    label: 'Back Left Upper',
    parent: 'hips',
    worldPos: [0.088, 0.420, -0.225],
    aim: [0, -1, 0.15],
    forwardHint: [0, -0.15, -1],
    limit: { swingX: deg(35), swingZ: deg(105), twist: deg(30) },
  },
  {
    name: 'backLeftLower',
    label: 'Back Left Lower',
    parent: 'backLeftUpper',
    worldPos: [0.088, 0.225, -0.196],
    aim: [0, -1, -0.14],
    forwardHint: [0, 0.14, -1],
    limit: { swingX: deg(25), swingZ: deg(120), twist: deg(20) },
  },
  {
    name: 'backRightUpper',
    label: 'Back Right Upper',
    parent: 'hips',
    worldPos: [-0.088, 0.420, -0.225],
    aim: [0, -1, 0.15],
    forwardHint: [0, -0.15, -1],
    limit: { swingX: deg(35), swingZ: deg(105), twist: deg(30) },
  },
  {
    name: 'backRightLower',
    label: 'Back Right Lower',
    parent: 'backRightUpper',
    worldPos: [-0.088, 0.225, -0.196],
    aim: [0, -1, -0.14],
    forwardHint: [0, 0.14, -1],
    limit: { swingX: deg(25), swingZ: deg(120), twist: deg(20) },
  },
];

const BIRD_SPECS: readonly BoneSpec[] = [
  { name: 'hips', label: 'Hips', parent: null, worldPos: [0, 0.110, -0.015], aim: [0, 1, 0], forwardHint: [0, 0, 1] },
  {
    name: 'chest',
    label: 'Chest',
    parent: 'hips',
    worldPos: [0, 0.125, 0.020],
    aim: [0, 0.55, 0.83],
    forwardHint: [0, -0.83, 0.55],
    limit: { swingX: deg(35), swingZ: deg(45), twist: deg(35) },
  },
  {
    name: 'neck',
    label: 'Neck',
    parent: 'chest',
    worldPos: [0, 0.162, 0.056],
    aim: [0, 0.94, 0.34],
    forwardHint: [0, -0.34, 0.94],
    limit: { swingX: deg(45), swingZ: deg(60), twist: deg(50) },
  },
  {
    name: 'head',
    label: 'Head',
    parent: 'neck',
    worldPos: [0, 0.194, 0.068],
    aim: [0, 1, 0.10],
    forwardHint: [0, -0.10, 1],
    limit: { swingX: deg(45), swingZ: deg(55), twist: deg(75) },
  },
  {
    name: 'tail',
    label: 'Tail',
    parent: 'hips',
    worldPos: [0, 0.102, -0.068],
    aim: [0, -0.15, -0.98],
    forwardHint: [0, -0.98, 0.15],
    limit: { swingX: deg(45), swingZ: deg(60), twist: deg(30) },
  },
  {
    name: 'leftWingInner',
    label: 'Left Wing Inner',
    parent: 'chest',
    worldPos: [0.042, 0.145, 0.025],
    aim: [1, 0.04, -0.06],
    forwardHint: [0.06, 0, 1],
    limit: { swingX: deg(110), swingZ: deg(110), twist: deg(75) },
  },
  {
    name: 'leftWingOuter',
    label: 'Left Wing Outer',
    parent: 'leftWingInner',
    worldPos: [0.185, 0.151, 0.016],
    aim: [1, 0.02, -0.16],
    forwardHint: [0.16, 0, 1],
    limit: { swingX: deg(95), swingZ: deg(95), twist: deg(45) },
  },
  {
    name: 'rightWingInner',
    label: 'Right Wing Inner',
    parent: 'chest',
    worldPos: [-0.042, 0.145, 0.025],
    aim: [-1, 0.04, -0.06],
    forwardHint: [-0.06, 0, 1],
    limit: { swingX: deg(110), swingZ: deg(110), twist: deg(75) },
  },
  {
    name: 'rightWingOuter',
    label: 'Right Wing Outer',
    parent: 'rightWingInner',
    worldPos: [-0.185, 0.151, 0.016],
    aim: [-1, 0.02, -0.16],
    forwardHint: [-0.16, 0, 1],
    limit: { swingX: deg(95), swingZ: deg(95), twist: deg(45) },
  },
  {
    name: 'leftLeg',
    label: 'Left Leg',
    parent: 'hips',
    worldPos: [0.026, 0.088, 0.002],
    aim: [0, -1, 0.10],
    forwardHint: [0, -0.10, -1],
    limit: { swingX: deg(35), swingZ: deg(85), twist: deg(25) },
  },
  {
    name: 'rightLeg',
    label: 'Right Leg',
    parent: 'hips',
    worldPos: [-0.026, 0.088, 0.002],
    aim: [0, -1, 0.10],
    forwardHint: [0, -0.10, -1],
    limit: { swingX: deg(35), swingZ: deg(85), twist: deg(25) },
  },
];

const HORSE_SPECS: readonly BoneSpec[] = [
  { name: 'hips', label: 'Hips', parent: null, worldPos: [0, 1.38, -0.56], aim: [0, 1, 0], forwardHint: [0, 0, 1] },
  {
    name: 'spine',
    label: 'Spine',
    parent: 'hips',
    worldPos: [0, 1.37, -0.18],
    aim: [0, 0.02, 1],
    forwardHint: [0, -1, 0.02],
    limit: { swingX: deg(28), swingZ: deg(35), twist: deg(25) },
  },
  {
    name: 'chest',
    label: 'Chest',
    parent: 'spine',
    worldPos: [0, 1.38, 0.28],
    aim: [0, 0.12, 1],
    forwardHint: [0, -1, 0.12],
    limit: { swingX: deg(25), swingZ: deg(35), twist: deg(25) },
  },
  {
    name: 'neck1',
    label: 'Lower Neck',
    parent: 'chest',
    worldPos: [0, 1.44, 0.56],
    aim: [0, 0.78, 0.62],
    forwardHint: [0, -0.62, 0.78],
    limit: { swingX: deg(38), swingZ: deg(50), twist: deg(35) },
  },
  {
    name: 'neck2',
    label: 'Upper Neck',
    parent: 'neck1',
    worldPos: [0, 1.69, 0.76],
    aim: [0, 0.72, 0.69],
    forwardHint: [0, -0.69, 0.72],
    limit: { swingX: deg(35), swingZ: deg(48), twist: deg(35) },
  },
  {
    name: 'head',
    label: 'Head',
    parent: 'neck2',
    worldPos: [0, 1.88, 0.94],
    aim: [0, -0.78, 0.62],
    forwardHint: [0, 0.62, 0.78],
    limit: { swingX: deg(40), swingZ: deg(55), twist: deg(45) },
  },
  {
    name: 'leftEar',
    label: 'Left Ear',
    parent: 'head',
    worldPos: [0.062, 1.94, 0.93],
    aim: [0.16, 1, 0.15],
    forwardHint: [0, -0.15, 1],
    limit: { swingX: deg(35), swingZ: deg(35), twist: deg(20) },
  },
  {
    name: 'rightEar',
    label: 'Right Ear',
    parent: 'head',
    worldPos: [-0.062, 1.94, 0.93],
    aim: [-0.16, 1, 0.15],
    forwardHint: [0, -0.15, 1],
    limit: { swingX: deg(35), swingZ: deg(35), twist: deg(20) },
  },
  {
    name: 'tail1',
    label: 'Tail Dock',
    parent: 'hips',
    worldPos: [0, 1.41, -0.78],
    aim: [0, -0.62, -0.78],
    forwardHint: [0, 0.78, -0.62],
    limit: { swingX: deg(50), swingZ: deg(75), twist: deg(25) },
  },
  {
    name: 'tail2',
    label: 'Tail Flow',
    parent: 'tail1',
    worldPos: [0, 1.21, -1.03],
    aim: [0, -0.94, -0.34],
    forwardHint: [0, 0.34, -0.94],
    limit: { swingX: deg(50), swingZ: deg(65), twist: deg(25) },
  },
  {
    name: 'frontLeftUpper',
    label: 'Front Left Upper',
    parent: 'chest',
    worldPos: [0.175, 1.15, 0.48],
    aim: [0, -1, -0.03],
    forwardHint: [0, 0.03, -1],
    limit: { swingX: deg(28), swingZ: deg(95), twist: deg(20) },
  },
  {
    name: 'frontLeftLower',
    label: 'Front Left Lower',
    parent: 'frontLeftUpper',
    worldPos: [0.175, 0.58, 0.463],
    aim: [0, -1, 0.03],
    forwardHint: [0, -0.03, -1],
    limit: { swingX: deg(15), swingZ: deg(120), twist: deg(15) },
  },
  {
    name: 'frontRightUpper',
    label: 'Front Right Upper',
    parent: 'chest',
    worldPos: [-0.175, 1.15, 0.48],
    aim: [0, -1, -0.03],
    forwardHint: [0, 0.03, -1],
    limit: { swingX: deg(28), swingZ: deg(95), twist: deg(20) },
  },
  {
    name: 'frontRightLower',
    label: 'Front Right Lower',
    parent: 'frontRightUpper',
    worldPos: [-0.175, 0.58, 0.463],
    aim: [0, -1, 0.03],
    forwardHint: [0, -0.03, -1],
    limit: { swingX: deg(15), swingZ: deg(120), twist: deg(15) },
  },
  {
    name: 'backLeftUpper',
    label: 'Back Left Upper',
    parent: 'hips',
    worldPos: [0.185, 1.24, -0.56],
    aim: [0, -1, 0.14],
    forwardHint: [0, -0.14, -1],
    limit: { swingX: deg(28), swingZ: deg(95), twist: deg(20) },
  },
  {
    name: 'backLeftLower',
    label: 'Back Left Lower',
    parent: 'backLeftUpper',
    worldPos: [0.185, 0.62, -0.473],
    aim: [0, -1, -0.15],
    forwardHint: [0, 0.15, -1],
    limit: { swingX: deg(15), swingZ: deg(115), twist: deg(15) },
  },
  {
    name: 'backRightUpper',
    label: 'Back Right Upper',
    parent: 'hips',
    worldPos: [-0.185, 1.24, -0.56],
    aim: [0, -1, 0.14],
    forwardHint: [0, -0.14, -1],
    limit: { swingX: deg(28), swingZ: deg(95), twist: deg(20) },
  },
  {
    name: 'backRightLower',
    label: 'Back Right Lower',
    parent: 'backRightUpper',
    worldPos: [-0.185, 0.62, -0.473],
    aim: [0, -1, -0.15],
    forwardHint: [0, 0.15, -1],
    limit: { swingX: deg(15), swingZ: deg(115), twist: deg(15) },
  },
];

const CAT_COMPILED = compileRigBones(CAT_SPECS);
const DOG_COMPILED = compileRigBones(DOG_SPECS);
const BIRD_COMPILED = compileRigBones(BIRD_SPECS);
const HORSE_COMPILED = compileRigBones(HORSE_SPECS);

export const ANIMAL_RIGS: Record<AnimalSpecies, AnimalRigManifest> = {
  cat: {
    species: 'cat',
    label: 'Cat',
    description: 'Slender articulated feline with 3-segment tail, pointed ears, and multi-joint limbs.',
    bones: CAT_COMPILED.defs,
    presets: [
      {
        id: 'standing',
        label: 'Standing',
        pose: {
          neck: qDeg(-5, 0, 0),
          head: qDeg(6, 4, 0),
          tail1: qDeg(8, 0, 0),
          tail2: qDeg(10, 4, 0),
        },
      },
      {
        id: 'sitting',
        label: 'Sitting',
        pose: {
          hips: qDeg(-42, 0, 0),
          spine: qDeg(-18, 0, 0),
          chest: qDeg(-12, 0, 0),
          neck: qDeg(24, 0, 0),
          head: qDeg(20, 0, 0),
          backLeftUpper: qDeg(-68, 0, 12),
          backLeftLower: qDeg(102, 0, 0),
          backRightUpper: qDeg(-68, 0, -12),
          backRightLower: qDeg(102, 0, 0),
          frontLeftUpper: qDeg(28, 0, 0),
          frontLeftLower: qDeg(10, 0, 0),
          frontRightUpper: qDeg(28, 0, 0),
          frontRightLower: qDeg(10, 0, 0),
          tail1: qDeg(-25, 0, 28),
          tail2: qDeg(12, 0, 35),
          tail3: qDeg(8, 0, 25),
        },
      },
      {
        id: 'arching',
        label: 'Arching',
        pose: {
          hips: qDeg(14, 0, 0),
          spine: qDeg(-28, 0, 0),
          chest: qDeg(24, 0, 0),
          neck: qDeg(22, 0, 0),
          head: qDeg(-12, 0, 0),
          tail1: qDeg(48, 0, 0),
          tail2: qDeg(18, 0, 0),
          tail3: qDeg(-25, 0, 0),
          frontLeftUpper: qDeg(-18, 0, 0),
          frontLeftLower: qDeg(8, 0, 0),
          frontRightUpper: qDeg(-18, 0, 0),
          frontRightLower: qDeg(8, 0, 0),
          backLeftUpper: qDeg(12, 0, 0),
          backLeftLower: qDeg(-16, 0, 0),
          backRightUpper: qDeg(12, 0, 0),
          backRightLower: qDeg(-16, 0, 0),
        },
      },
    ],
  },

  dog: {
    species: 'dog',
    label: 'Dog',
    description: 'Deep-chested canine with articulated ears, muzzle head, 3-segment tail, and paws.',
    bones: DOG_COMPILED.defs,
    presets: [
      {
        id: 'standing',
        label: 'Standing',
        pose: {
          neck: qDeg(-4, 0, 0),
          head: qDeg(4, 0, 0),
          tail1: qDeg(12, 0, 0),
          tail2: qDeg(10, 0, 0),
        },
      },
      {
        id: 'sitting',
        label: 'Sitting',
        pose: {
          hips: qDeg(-40, 0, 0),
          spine: qDeg(-16, 0, 0),
          chest: qDeg(-10, 0, 0),
          neck: qDeg(22, 0, 0),
          head: qDeg(16, 0, 4),
          backLeftUpper: qDeg(-68, 0, 12),
          backLeftLower: qDeg(100, 0, 0),
          backRightUpper: qDeg(-68, 0, -12),
          backRightLower: qDeg(100, 0, 0),
          frontLeftUpper: qDeg(26, 0, 0),
          frontLeftLower: qDeg(8, 0, 0),
          frontRightUpper: qDeg(26, 0, 0),
          frontRightLower: qDeg(8, 0, 0),
          tail1: qDeg(-24, 0, 18),
          tail2: qDeg(15, 0, 14),
        },
      },
      {
        id: 'play-bow',
        label: 'Play Bow',
        pose: {
          hips: qDeg(18, 0, 0),
          spine: qDeg(24, 0, 0),
          chest: qDeg(12, 0, 0),
          neck: qDeg(-38, 0, 0),
          head: qDeg(-22, 0, 6),
          frontLeftUpper: qDeg(-62, 0, 8),
          frontLeftLower: qDeg(-28, 0, 0),
          frontRightUpper: qDeg(-62, 0, -8),
          frontRightLower: qDeg(-28, 0, 0),
          backLeftUpper: qDeg(-14, 0, 0),
          backLeftLower: qDeg(10, 0, 0),
          backRightUpper: qDeg(-14, 0, 0),
          backRightLower: qDeg(10, 0, 0),
          tail1: qDeg(36, 0, 12),
          tail2: qDeg(22, 0, 10),
        },
      },
    ],
  },

  bird: {
    species: 'bird',
    label: 'Bird',
    description: 'Avian rig with dual-segment folding wings, fanned tail, neck, head, and talons.',
    bones: BIRD_COMPILED.defs,
    presets: [
      {
        id: 'perched',
        label: 'Perched',
        pose: {
          chest: qDeg(-12, 0, 0),
          neck: qDeg(8, 0, 0),
          head: qDeg(6, 5, 0),
          tail: qDeg(-14, 0, 0),
          leftWingInner: qDeg(-76, 0, -68),
          leftWingOuter: qDeg(8, 0, -28),
          rightWingInner: qDeg(76, 0, 68),
          rightWingOuter: qDeg(-8, 0, 28),
        },
      },
      {
        id: 'wings-spread',
        label: 'Wings Spread',
        pose: {
          chest: qDeg(-10, 0, 0),
          neck: qDeg(6, 0, 0),
          head: qDeg(4, 0, 0),
          tail: qDeg(10, 0, 0),
          leftWingInner: qDeg(0, 0, 12),
          leftWingOuter: qDeg(0, 0, 6),
          rightWingInner: qDeg(0, 0, -12),
          rightWingOuter: qDeg(0, 0, -6),
        },
      },
      {
        id: 'soaring',
        label: 'Soaring',
        pose: {
          hips: qDeg(35, 0, 0),
          chest: qDeg(10, 0, 0),
          neck: qDeg(24, 0, 0),
          head: qDeg(16, 0, 0),
          tail: qDeg(-8, 0, 0),
          leftWingInner: qDeg(-18, 0, 10),
          leftWingOuter: qDeg(-14, 0, -8),
          rightWingInner: qDeg(18, 0, -10),
          rightWingOuter: qDeg(14, 0, 8),
          leftLeg: qDeg(62, 0, 0),
          rightLeg: qDeg(62, 0, 0),
        },
      },
    ],
  },

  horse: {
    species: 'horse',
    label: 'Horse',
    description: 'Human-scale equine rig with dual-segment arched neck, mane crest, hooves, and tail.',
    bones: HORSE_COMPILED.defs,
    presets: [
      {
        id: 'standing',
        label: 'Standing',
        pose: {
          neck1: qDeg(-4, 0, 0),
          neck2: qDeg(4, 0, 0),
          head: qDeg(6, 0, 0),
          tail1: qDeg(8, 0, 0),
        },
      },
      {
        id: 'rearing',
        label: 'Rearing',
        pose: {
          hips: qDeg(-46, 0, 0),
          spine: qDeg(-12, 0, 0),
          chest: qDeg(-10, 0, 0),
          neck1: qDeg(16, 0, 0),
          neck2: qDeg(14, 0, 0),
          head: qDeg(24, 0, 0),
          frontLeftUpper: qDeg(-58, 0, 4),
          frontLeftLower: qDeg(95, 0, 0),
          frontRightUpper: qDeg(-44, 0, -4),
          frontRightLower: qDeg(82, 0, 0),
          backLeftUpper: qDeg(36, 0, 0),
          backLeftLower: qDeg(12, 0, 0),
          backRightUpper: qDeg(36, 0, 0),
          backRightLower: qDeg(12, 0, 0),
          tail1: qDeg(24, 0, 0),
          tail2: qDeg(-14, 0, 0),
        },
      },
      {
        id: 'galloping',
        label: 'Galloping',
        pose: {
          hips: qDeg(6, 0, 0),
          spine: qDeg(12, 0, 0),
          chest: qDeg(-10, 0, 0),
          neck1: qDeg(26, 0, 0),
          neck2: qDeg(12, 0, 0),
          head: qDeg(-18, 0, 0),
          frontLeftUpper: qDeg(-55, 0, 0),
          frontLeftLower: qDeg(25, 0, 0),
          frontRightUpper: qDeg(-24, 0, 0),
          frontRightLower: qDeg(72, 0, 0),
          backLeftUpper: qDeg(42, 0, 0),
          backLeftLower: qDeg(18, 0, 0),
          backRightUpper: qDeg(20, 0, 0),
          backRightLower: qDeg(52, 0, 0),
          tail1: qDeg(48, 0, 0),
          tail2: qDeg(25, 0, 0),
        },
      },
    ],
  },
};

export const ANIMAL_SPECIES_LIST: readonly AnimalRigManifest[] = [
  ANIMAL_RIGS.cat,
  ANIMAL_RIGS.dog,
  ANIMAL_RIGS.bird,
  ANIMAL_RIGS.horse,
];

// ============================================================================
// Joint Limit Clamping
// ============================================================================

export function clampAnimalBone(species: AnimalSpecies, boneName: string, q: Quat): Quat {
  const nq = normalizeQuatTuple(q);
  const manifest = ANIMAL_RIGS[species];
  const def = manifest?.bones.find((b) => b.name === boneName);
  const lim = def?.limit;
  if (!lim) return nq;

  const { swing, twistAngle } = decomposeSwingTwist(nq, [0, 1, 0]);
  const sign = swing[3] < 0 ? -1 : 1;
  const sx = swing[0] * sign;
  const sz = swing[2] * sign;
  const sw = swing[3] * sign;
  const sLen = Math.hypot(sx, sz);

  let csx = sx;
  let csz = sz;
  let csw = sw;

  if (sLen >= 1e-12) {
    const theta = 2 * Math.atan2(sLen, sw);
    const ux = -sz / sLen;
    const uz = sx / sLen;
    let maxTheta: number;
    if (Math.abs(ux) < 1e-12) maxTheta = lim.swingZ;
    else if (Math.abs(uz) < 1e-12) maxTheta = lim.swingX;
    else if (lim.swingX <= 0 || lim.swingZ <= 0) maxTheta = 0;
    else maxTheta = 1 / Math.hypot(ux / lim.swingX, uz / lim.swingZ);

    if (theta > maxTheta) {
      if (maxTheta <= 0) {
        csx = 0;
        csz = 0;
        csw = 1;
      } else {
        const half = maxTheta * 0.5;
        const scale = Math.sin(half) / sLen;
        csx = sx * scale;
        csz = sz * scale;
        csw = Math.cos(half);
      }
    }
  }

  const clampedTwist = Math.max(-lim.twist, Math.min(lim.twist, twistAngle));
  const halfT = clampedTwist * 0.5;
  const qSwing = new THREE.Quaternion(csx, 0, csz, csw).normalize();
  const qTwist = new THREE.Quaternion(0, Math.sin(halfT), 0, Math.cos(halfT));
  const combined = qSwing.multiply(qTwist).normalize();
  return [cleanZero(combined.x), cleanZero(combined.y), cleanZero(combined.z), cleanZero(combined.w)];
}

// ============================================================================
// Procedural Matte-Clay Sculpted Geometry Helpers
// ============================================================================

const BASE_CLAY_COLOR = '#b9b4ad';
const ACCENT_CLAY_COLOR = '#9e978e';

function makeLatheSegment(
  profile: readonly [number, number][],
  radialSegs = 10,
  scaleX = 1,
  scaleZ = 1,
  yOffset = 0,
): THREE.BufferGeometry {
  const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y + yOffset));
  const geo = new THREE.LatheGeometry(pts, radialSegs);
  if (scaleX !== 1 || scaleZ !== 1) geo.scale(scaleX, 1, scaleZ);
  geo.computeVertexNormals();
  return geo;
}

function makeCapsuleSegment(rTop: number, rBot: number, length: number, radialSegs = 8): THREE.BufferGeometry {
  const cap = Math.max(0.002, Math.min(rBot, rTop) * 0.55);
  const profile: [number, number][] = [
    [0, -cap * 0.45],
    [rBot * 0.78, 0.01 * length],
    [rBot, length * 0.12],
    [rBot * 0.45 + rTop * 0.55, length * 0.55],
    [rTop, length * 0.88],
    [rTop * 0.78, 0.99 * length],
    [0, length + cap * 0.45],
  ];
  return makeLatheSegment(profile, radialSegs);
}

function makeEllipsoid(rx: number, ry: number, rz: number, widthSegs = 10, heightSegs = 6): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, widthSegs, heightSegs);
  geo.scale(rx, ry, rz);
  geo.computeVertexNormals();
  return geo;
}

function makeTriangularEar(width: number, height: number, depth: number): THREE.BufferGeometry {
  const geo = new THREE.ConeGeometry(width * 0.5, height, 6, 1);
  geo.translate(0, height * 0.5, 0);
  geo.scale(1, 1, depth / Math.max(width, 1e-4));
  geo.computeVertexNormals();
  return geo;
}

function makeWingBlade(span: number, chord: number, thickness: number, sweepBack = 0): THREE.BufferGeometry {
  // Wing extends along +Y (which is bone's span axis) and chord trails along -Z
  const geo = new THREE.BoxGeometry(thickness, span, chord, 1, 2, 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) + span * 0.5; // 0 .. span
    const t = y / Math.max(span, 1e-4);
    const z = pos.getZ(i);
    // Taper chord and thickness toward wingtip and shift trailing edge backward
    const chordScale = 1 - t * 0.42;
    const thickScale = 1 - t * 0.45;
    pos.setX(i, pos.getX(i) * thickScale);
    pos.setY(i, y);
    pos.setZ(i, (z - chord * 0.38) * chordScale - t * sweepBack);
  }
  geo.computeVertexNormals();
  return geo;
}

interface MeshCollector {
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
  clay: THREE.MeshStandardMaterial;
  accent: THREE.MeshStandardMaterial;
  add: (
    bone: THREE.Bone,
    geo: THREE.BufferGeometry,
    opts?: { pos?: Vec3; rot?: Vec3; accent?: boolean },
  ) => THREE.Mesh;
}

function createCollector(): MeshCollector {
  const geometries: THREE.BufferGeometry[] = [];
  const clay = new THREE.MeshStandardMaterial({ color: BASE_CLAY_COLOR, roughness: 0.85, metalness: 0 });
  const accent = new THREE.MeshStandardMaterial({ color: ACCENT_CLAY_COLOR, roughness: 0.85, metalness: 0 });
  const materials: THREE.Material[] = [clay, accent];

  return {
    geometries,
    materials,
    clay,
    accent,
    add(bone, geo, opts) {
      geometries.push(geo);
      const mesh = new THREE.Mesh(geo, opts?.accent ? accent : clay);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (opts?.pos) mesh.position.set(opts.pos[0], opts.pos[1], opts.pos[2]);
      if (opts?.rot) mesh.rotation.set(opts.rot[0], opts.rot[1], opts.rot[2]);
      bone.add(mesh);
      return mesh;
    },
  };
}

function attachCatMeshes(bones: Record<string, THREE.Bone>, c: MeshCollector): void {
  // Hips / pelvis
  c.add(bones.hips!, makeEllipsoid(0.056, 0.052, 0.072, 10, 6), { pos: [0, 0.005, -0.01] });
  // Spine / waist (bone +Y points forward)
  c.add(bones.spine!, makeCapsuleSegment(0.054, 0.050, 0.125, 10), { pos: [0, -0.01, 0] });
  // Chest / ribcage
  c.add(bones.chest!, makeEllipsoid(0.056, 0.060, 0.078, 10, 6), { pos: [0, 0.048, 0.008] });
  // Neck
  c.add(bones.neck!, makeCapsuleSegment(0.032, 0.040, 0.070, 10));
  // Head + muzzle + nose
  c.add(bones.head!, makeEllipsoid(0.046, 0.042, 0.048, 10, 6), { pos: [0, 0.022, 0.006] });
  c.add(bones.head!, makeEllipsoid(0.024, 0.018, 0.024, 8, 5), { pos: [0, 0.008, 0.048] });
  c.add(bones.head!, makeEllipsoid(0.009, 0.007, 0.007, 6, 4), { pos: [0, 0.016, 0.069], accent: true });
  // Pointed feline ears
  c.add(bones.leftEar!, makeTriangularEar(0.028, 0.038, 0.014));
  c.add(bones.rightEar!, makeTriangularEar(0.028, 0.038, 0.014));
  // 3-segment sleek tail
  c.add(bones.tail1!, makeCapsuleSegment(0.013, 0.016, 0.088, 8));
  c.add(bones.tail2!, makeCapsuleSegment(0.011, 0.013, 0.084, 8));
  c.add(bones.tail3!, makeCapsuleSegment(0.008, 0.011, 0.075, 8));
  // Front legs + paws (bottom of paw sits exactly at y = 0 in world)
  for (const [u, l] of [
    ['frontLeftUpper', 'frontLeftLower'],
    ['frontRightUpper', 'frontRightLower'],
  ] as const) {
    c.add(bones[u]!, makeCapsuleSegment(0.017, 0.024, 0.112, 8));
    c.add(bones[l]!, makeCapsuleSegment(0.013, 0.016, 0.114, 8));
    c.add(bones[l]!, makeEllipsoid(0.018, 0.012, 0.022, 8, 4), { pos: [0, 0.114, -0.008], accent: true });
  }
  // Back legs + paws
  for (const [u, l] of [
    ['backLeftUpper', 'backLeftLower'],
    ['backRightUpper', 'backRightLower'],
  ] as const) {
    c.add(bones[u]!, makeCapsuleSegment(0.020, 0.032, 0.118, 8));
    c.add(bones[l]!, makeCapsuleSegment(0.013, 0.018, 0.120, 8));
    c.add(bones[l]!, makeEllipsoid(0.019, 0.012, 0.024, 8, 4), { pos: [0, 0.120, -0.008], accent: true });
  }
}

function attachDogMeshes(bones: Record<string, THREE.Bone>, c: MeshCollector): void {
  // Hips (narrower than chest)
  c.add(bones.hips!, makeEllipsoid(0.092, 0.086, 0.115, 10, 6), { pos: [0, 0.008, -0.015] });
  // Waist / spine
  c.add(bones.spine!, makeCapsuleSegment(0.105, 0.084, 0.190, 10), { pos: [0, -0.01, 0.01] });
  // Deep canine chest
  c.add(bones.chest!, makeEllipsoid(0.108, 0.125, 0.135, 10, 6), { pos: [0, 0.075, 0.025] });
  // Sturdy neck
  c.add(bones.neck!, makeCapsuleSegment(0.058, 0.078, 0.122, 10));
  // Head + prominent canine snout + nose
  c.add(bones.head!, makeEllipsoid(0.072, 0.068, 0.076, 10, 6), { pos: [0, 0.035, 0.005] });
  c.add(bones.head!, makeCapsuleSegment(0.032, 0.044, 0.082, 8), {
    pos: [0, 0.022, 0.055],
    rot: [Math.PI * 0.52, 0, 0],
  });
  c.add(bones.head!, makeEllipsoid(0.016, 0.013, 0.014, 6, 4), { pos: [0, 0.024, 0.138], accent: true });
  // Semi-drooped expressive ears
  c.add(bones.leftEar!, makeTriangularEar(0.048, 0.075, 0.018), { rot: [0.35, 0, -0.25] });
  c.add(bones.rightEar!, makeTriangularEar(0.048, 0.075, 0.018), { rot: [0.35, 0, 0.25] });
  // 3-segment canine tail
  c.add(bones.tail1!, makeCapsuleSegment(0.021, 0.026, 0.102, 8));
  c.add(bones.tail2!, makeCapsuleSegment(0.016, 0.021, 0.085, 8));
  c.add(bones.tail3!, makeCapsuleSegment(0.010, 0.016, 0.070, 8));
  // Front legs + paws
  for (const [u, l] of [
    ['frontLeftUpper', 'frontLeftLower'],
    ['frontRightUpper', 'frontRightLower'],
  ] as const) {
    c.add(bones[u]!, makeCapsuleSegment(0.028, 0.040, 0.194, 8));
    c.add(bones[l]!, makeCapsuleSegment(0.022, 0.027, 0.198, 8));
    c.add(bones[l]!, makeEllipsoid(0.030, 0.018, 0.038, 8, 4), { pos: [0, 0.198, -0.012], accent: true });
  }
  // Back legs + paws
  for (const [u, l] of [
    ['backLeftUpper', 'backLeftLower'],
    ['backRightUpper', 'backRightLower'],
  ] as const) {
    c.add(bones[u]!, makeCapsuleSegment(0.032, 0.054, 0.200, 8));
    c.add(bones[l]!, makeCapsuleSegment(0.022, 0.030, 0.206, 8));
    c.add(bones[l]!, makeEllipsoid(0.030, 0.018, 0.040, 8, 4), { pos: [0, 0.206, -0.012], accent: true });
  }
}

function attachBirdMeshes(bones: Record<string, THREE.Bone>, c: MeshCollector): void {
  // Avian body core & plump breast
  c.add(bones.hips!, makeEllipsoid(0.042, 0.036, 0.056, 10, 6), { pos: [0, 0.002, -0.008] });
  c.add(bones.chest!, makeEllipsoid(0.046, 0.052, 0.044, 10, 6), { pos: [0, 0.022, 0.004] });
  // Neck & head + crisp conical beak
  c.add(bones.neck!, makeCapsuleSegment(0.022, 0.030, 0.036, 8));
  c.add(bones.head!, makeEllipsoid(0.027, 0.026, 0.030, 10, 6), { pos: [0, 0.016, 0.004] });
  c.add(bones.head!, makeTriangularEar(0.016, 0.038, 0.014), {
    pos: [0, 0.015, 0.026],
    rot: [Math.PI * 0.52, 0, 0],
    accent: true,
  });
  // Fanned tail feathers
  c.add(bones.tail!, makeWingBlade(0.085, 0.044, 0.007, 0.0), { pos: [0, 0, 0.015] });
  c.add(bones.tail!, makeWingBlade(0.076, 0.028, 0.006, 0.010), { pos: [0.016, 0, 0.014], rot: [0, 0, -0.22] });
  c.add(bones.tail!, makeWingBlade(0.076, 0.028, 0.006, 0.010), { pos: [-0.016, 0, 0.014], rot: [0, 0, 0.22] });
  // Dual-segment sculpted wings (left & right)
  c.add(bones.leftWingInner!, makeWingBlade(0.145, 0.076, 0.011, 0.012));
  c.add(bones.leftWingOuter!, makeWingBlade(0.158, 0.062, 0.008, 0.026));
  c.add(bones.rightWingInner!, makeWingBlade(0.145, 0.076, 0.011, 0.012));
  c.add(bones.rightWingOuter!, makeWingBlade(0.158, 0.062, 0.008, 0.026));
  // Slender legs + 3-toed clay foot pads sitting at y = 0
  for (const leg of ['leftLeg', 'rightLeg'] as const) {
    c.add(bones[leg]!, makeCapsuleSegment(0.006, 0.009, 0.084, 6), { accent: true });
    c.add(bones[leg]!, makeEllipsoid(0.014, 0.005, 0.020, 6, 4), { pos: [0, 0.084, -0.007], accent: true });
  }
}

function attachHorseMeshes(bones: Record<string, THREE.Bone>, c: MeshCollector): void {
  // Muscular hindquarters
  c.add(bones.hips!, makeEllipsoid(0.24, 0.24, 0.30, 10, 6), { pos: [0, -0.02, -0.04] });
  // Barrel spine + chest
  c.add(bones.spine!, makeCapsuleSegment(0.25, 0.23, 0.48, 10), { pos: [0, -0.02, 0.02] });
  c.add(bones.chest!, makeEllipsoid(0.25, 0.29, 0.32, 10, 6), { pos: [0, 0.14, 0.04] });
  // Arched equine neck + mane crest
  c.add(bones.neck1!, makeCapsuleSegment(0.135, 0.195, 0.34, 10));
  c.add(bones.neck1!, makeEllipsoid(0.032, 0.16, 0.06, 6, 4), { pos: [0, 0.16, 0.14], accent: true });
  c.add(bones.neck2!, makeCapsuleSegment(0.105, 0.135, 0.29, 10));
  c.add(bones.neck2!, makeEllipsoid(0.028, 0.14, 0.05, 6, 4), { pos: [0, 0.13, 0.11], accent: true });
  // Elongated equine head + muzzle + ears
  c.add(bones.head!, makeEllipsoid(0.108, 0.115, 0.125, 10, 6), { pos: [0, 0.02, 0.01] });
  c.add(bones.head!, makeCapsuleSegment(0.062, 0.095, 0.32, 10), { pos: [0, 0.04, 0.0] });
  c.add(bones.head!, makeEllipsoid(0.062, 0.055, 0.065, 8, 5), { pos: [0, 0.35, 0.008], accent: true });
  c.add(bones.leftEar!, makeTriangularEar(0.048, 0.115, 0.026));
  c.add(bones.rightEar!, makeTriangularEar(0.048, 0.115, 0.026));
  // Flowing equine tail
  c.add(bones.tail1!, makeCapsuleSegment(0.048, 0.042, 0.33, 8), { accent: true });
  c.add(bones.tail2!, makeCapsuleSegment(0.026, 0.058, 0.56, 8), { accent: true });
  // Long equine legs + hooves at y = 0
  for (const [u, l] of [
    ['frontLeftUpper', 'frontLeftLower'],
    ['frontRightUpper', 'frontRightLower'],
  ] as const) {
    c.add(bones[u]!, makeCapsuleSegment(0.048, 0.095, 0.575, 8));
    c.add(bones[l]!, makeCapsuleSegment(0.036, 0.046, 0.535, 8));
    c.add(bones[l]!, makeCapsuleSegment(0.054, 0.042, 0.052, 8), { pos: [0, 0.515, -0.012], accent: true });
  }
  for (const [u, l] of [
    ['backLeftUpper', 'backLeftLower'],
    ['backRightUpper', 'backRightLower'],
  ] as const) {
    c.add(bones[u]!, makeCapsuleSegment(0.054, 0.135, 0.630, 8));
    c.add(bones[l]!, makeCapsuleSegment(0.038, 0.050, 0.580, 8));
    c.add(bones[l]!, makeCapsuleSegment(0.056, 0.044, 0.054, 8), { pos: [0, 0.560, -0.012], accent: true });
  }
}

// ============================================================================
// Instance Builder
// ============================================================================

export function buildAnimalRigInstance(species: AnimalSpecies): AnimalInstance {
  const manifest = ANIMAL_RIGS[species];
  const root = new THREE.Group();
  root.name = `animal-${species}`;

  const bones: THREE.Bone[] = [];
  const boneByName: Record<string, THREE.Bone> = {};
  const restQuats = new Map<string, THREE.Quaternion>();

  for (const def of manifest.bones) {
    const bone = new THREE.Bone();
    bone.name = def.name;
    bone.position.set(def.position[0], def.position[1], def.position[2]);
    const rq = def.restQuat
      ? new THREE.Quaternion(def.restQuat[0], def.restQuat[1], def.restQuat[2], def.restQuat[3]).normalize()
      : new THREE.Quaternion();
    bone.quaternion.copy(rq);
    restQuats.set(def.name, rq.clone());
    boneByName[def.name] = bone;
    bones.push(bone);

    if (def.parent === null) {
      root.add(bone);
    } else {
      const parent = boneByName[def.parent];
      if (!parent) throw new Error(`Animal rig "${species}": missing parent "${def.parent}" for "${def.name}"`);
      parent.add(bone);
    }
  }

  const collector = createCollector();
  if (species === 'cat') attachCatMeshes(boneByName, collector);
  else if (species === 'dog') attachDogMeshes(boneByName, collector);
  else if (species === 'bird') attachBirdMeshes(boneByName, collector);
  else attachHorseMeshes(boneByName, collector);

  let triangleCount = 0;
  for (const geo of collector.geometries) {
    triangleCount += geo.index ? geo.index.count / 3 : geo.attributes.position.count / 3;
  }

  const tmpPoseQ = new THREE.Quaternion();
  const applyPose = (pose: Partial<Record<string, Quat>>) => {
    for (const def of manifest.bones) {
      const bone = boneByName[def.name]!;
      const rest = restQuats.get(def.name)!;
      const pq = pose[def.name];
      if (pq) {
        const len = Math.hypot(pq[0], pq[1], pq[2], pq[3]);
        if (Number.isFinite(len) && len > 1e-12) {
          tmpPoseQ.set(pq[0] / len, pq[1] / len, pq[2] / len, pq[3] / len);
          bone.quaternion.copy(rest).multiply(tmpPoseQ);
        } else {
          bone.quaternion.copy(rest);
        }
      } else {
        bone.quaternion.copy(rest);
      }
    }
    root.updateMatrixWorld(true);
  };

  root.updateMatrixWorld(true);

  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const g of collector.geometries) g.dispose();
    for (const m of collector.materials) m.dispose();
  };

  return {
    species,
    root,
    bones,
    boneByName,
    restQuats,
    triangleCount,
    applyPose,
    dispose,
  };
}
