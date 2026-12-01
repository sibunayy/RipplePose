/**
 * Builds the 4 Quaternius CC0 1.0 animal GLB assets and their .rig.json manifests into public/models/.
 *
 * Run: node scripts/assets/build-animals.ts
 * Requires: source GLBs in C:\Users\Nathan\AppData\Local\Temp\opencode\animals-inspect\
 *   (or pass SOURCE_DIR=<path>).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, Node, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import * as THREE from 'three';

type AnimalSpecies = 'cat' | 'dog' | 'bird' | 'horse';
type Quat = [number, number, number, number];
type Vec3 = [number, number, number];

interface BoneLimit {
  swingX: number;
  swingZ: number;
  twist: number;
}

interface AnimalBoneSpec {
  name: string;
  label: string;
  node: string;
  parent: string | null;
  limit?: BoneLimit;
}

interface AnimalBoneManifest extends AnimalBoneSpec {
  position: Vec3;
  restQuat?: Quat;
}

interface AnimalPresetManifest {
  id: string;
  label: string;
  pose: Record<string, Quat>;
}

interface AnimalRigManifest {
  version: 1;
  species: AnimalSpecies;
  label: string;
  description: string;
  normalize: {
    scale: number;
    rotationY: number;
    offsetY: number;
  };
  bones: AnimalBoneManifest[];
  presets: AnimalPresetManifest[];
}

const deg = (d: number): number => (d * Math.PI) / 180;
const cleanZero = (n: number): number => (Math.abs(n) < 1e-8 ? 0 : Number(n.toFixed(6)));

function qToTuple(q: THREE.Quaternion): Quat {
  const nq = q.clone().normalize();
  if (nq.w < 0) nq.set(-nq.x, -nq.y, -nq.z, -nq.w);
  return [cleanZero(nq.x), cleanZero(nq.y), cleanZero(nq.z), cleanZero(nq.w)];
}

function vToTuple(v: THREE.Vector3): Vec3 {
  return [cleanZero(v.x), cleanZero(v.y), cleanZero(v.z)];
}

const here = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(here, '../..');
const modelsDir = resolve(rootDir, 'public/models');
const sourceDir = process.env.SOURCE_DIR ?? 'C:\\Users\\Nathan\\AppData\\Local\\Temp\\opencode\\animals-inspect';

// ============================================================================
// Species Bone Mappings & Joint Limits
// ============================================================================

const CAT_BONES: readonly AnimalBoneSpec[] = [
  { name: 'hips', label: 'Hips', node: 'Bone', parent: null },
  { name: 'spine', label: 'Spine / Chest', node: 'Bone.001', parent: 'hips', limit: { swingX: deg(50), swingZ: deg(55), twist: deg(50) } },
  { name: 'neck', label: 'Neck', node: 'Bone.002', parent: 'spine', limit: { swingX: deg(55), swingZ: deg(60), twist: deg(50) } },
  { name: 'head', label: 'Head', node: 'Bone.003', parent: 'neck', limit: { swingX: deg(55), swingZ: deg(60), twist: deg(65) } },
  { name: 'tail1', label: 'Tail Base', node: 'Bone.004', parent: 'hips', limit: { swingX: deg(75), swingZ: deg(85), twist: deg(40) } },
  { name: 'tail2', label: 'Tail Lower', node: 'Bone.005', parent: 'tail1', limit: { swingX: deg(75), swingZ: deg(80), twist: deg(40) } },
  { name: 'tail3', label: 'Tail Mid', node: 'Bone.006', parent: 'tail2', limit: { swingX: deg(75), swingZ: deg(80), twist: deg(40) } },
  { name: 'tail4', label: 'Tail Tip', node: 'Bone.007', parent: 'tail3', limit: { swingX: deg(75), swingZ: deg(80), twist: deg(40) } },
  { name: 'frontLeftUpper', label: 'Front Left Upper', node: 'Bone.017', parent: 'spine', limit: { swingX: deg(50), swingZ: deg(105), twist: deg(45) } },
  { name: 'frontLeftLower', label: 'Front Left Lower', node: 'Bone.018', parent: 'frontLeftUpper', limit: { swingX: deg(60), swingZ: deg(125), twist: deg(45) } },
  { name: 'frontLeftPaw', label: 'Front Left Paw', node: 'Bone.019', parent: 'frontLeftLower', limit: { swingX: deg(60), swingZ: deg(95), twist: deg(40) } },
  { name: 'frontRightUpper', label: 'Front Right Upper', node: 'Bone.014', parent: 'spine', limit: { swingX: deg(50), swingZ: deg(105), twist: deg(45) } },
  { name: 'frontRightLower', label: 'Front Right Lower', node: 'Bone.015', parent: 'frontRightUpper', limit: { swingX: deg(60), swingZ: deg(125), twist: deg(45) } },
  { name: 'frontRightPaw', label: 'Front Right Paw', node: 'Bone.016', parent: 'frontRightLower', limit: { swingX: deg(55), swingZ: deg(95), twist: deg(35) } },
  { name: 'backLeftUpper', label: 'Back Left Upper', node: 'Bone.008', parent: 'hips', limit: { swingX: deg(50), swingZ: deg(110), twist: deg(45) } },
  { name: 'backLeftLower', label: 'Back Left Lower', node: 'Bone.009', parent: 'backLeftUpper', limit: { swingX: deg(35), swingZ: deg(125), twist: deg(35) } },
  { name: 'backLeftPaw', label: 'Back Left Paw', node: 'Bone.010', parent: 'backLeftLower', limit: { swingX: deg(55), swingZ: deg(95), twist: deg(35) } },
  { name: 'backRightUpper', label: 'Back Right Upper', node: 'Bone.011', parent: 'hips', limit: { swingX: deg(50), swingZ: deg(110), twist: deg(45) } },
  { name: 'backRightLower', label: 'Back Right Lower', node: 'Bone.012', parent: 'backRightUpper', limit: { swingX: deg(35), swingZ: deg(125), twist: deg(35) } },
  { name: 'backRightPaw', label: 'Back Right Paw', node: 'Bone.013', parent: 'backRightLower', limit: { swingX: deg(55), swingZ: deg(95), twist: deg(35) } },
];

const DOG_BONES: readonly AnimalBoneSpec[] = [
  { name: 'hips', label: 'Hips', node: 'Back', parent: null },
  { name: 'spine', label: 'Spine', node: 'Torso', parent: 'hips', limit: { swingX: deg(40), swingZ: deg(50), twist: deg(40) } },
  { name: 'chest', label: 'Chest', node: 'Torso2', parent: 'spine', limit: { swingX: deg(40), swingZ: deg(50), twist: deg(40) } },
  { name: 'shoulders', label: 'Shoulders', node: 'Torso3', parent: 'chest', limit: { swingX: deg(55), swingZ: deg(55), twist: deg(40) } },
  { name: 'neck1', label: 'Lower Neck', node: 'Neck1', parent: 'shoulders', limit: { swingX: deg(45), swingZ: deg(60), twist: deg(45) } },
  { name: 'neck2', label: 'Mid Neck', node: 'Neck2', parent: 'neck1', limit: { swingX: deg(45), swingZ: deg(60), twist: deg(45) } },
  { name: 'neck3', label: 'Upper Neck', node: 'Neck3', parent: 'neck2', limit: { swingX: deg(45), swingZ: deg(60), twist: deg(45) } },
  { name: 'head', label: 'Head', node: 'Head', parent: 'neck3', limit: { swingX: deg(50), swingZ: deg(55), twist: deg(60) } },
  { name: 'leftEar', label: 'Left Ear', node: 'Ear1.L', parent: 'neck3', limit: { swingX: deg(60), swingZ: deg(55), twist: deg(35) } },
  { name: 'rightEar', label: 'Right Ear', node: 'Ear1.R', parent: 'neck3', limit: { swingX: deg(60), swingZ: deg(55), twist: deg(35) } },
  { name: 'tail1', label: 'Tail Base', node: 'Tail1', parent: 'hips', limit: { swingX: deg(70), swingZ: deg(80), twist: deg(40) } },
  { name: 'tail2', label: 'Tail Mid', node: 'Tail2', parent: 'tail1', limit: { swingX: deg(70), swingZ: deg(75), twist: deg(40) } },
  { name: 'tail3', label: 'Tail Tip', node: 'Tail3', parent: 'tail2', limit: { swingX: deg(70), swingZ: deg(75), twist: deg(40) } },
  { name: 'frontLeftShoulder', label: 'Front Left Shoulder', node: 'FrontShoulder.L', parent: 'chest', limit: { swingX: deg(45), swingZ: deg(60), twist: deg(35) } },
  { name: 'frontLeftUpper', label: 'Front Left Upper', node: 'FrontUpperLeg.L', parent: 'frontLeftShoulder', limit: { swingX: deg(55), swingZ: deg(120), twist: deg(45) } },
  { name: 'frontLeftLower', label: 'Front Left Lower', node: 'FrontLowerLeg.L', parent: 'frontLeftUpper', limit: { swingX: deg(45), swingZ: deg(125), twist: deg(35) } },
  { name: 'frontLeftPaw', label: 'Front Left Paw', node: 'IKFrontLeg.L', parent: 'frontLeftLower', limit: { swingX: deg(75), swingZ: deg(145), twist: deg(60) } },
  { name: 'frontRightShoulder', label: 'Front Right Shoulder', node: 'FrontShoulder.R', parent: 'chest', limit: { swingX: deg(45), swingZ: deg(60), twist: deg(35) } },
  { name: 'frontRightUpper', label: 'Front Right Upper', node: 'FrontUpperLeg.R', parent: 'frontRightShoulder', limit: { swingX: deg(55), swingZ: deg(120), twist: deg(45) } },
  { name: 'frontRightLower', label: 'Front Right Lower', node: 'FrontLowerLeg.R', parent: 'frontRightUpper', limit: { swingX: deg(45), swingZ: deg(125), twist: deg(35) } },
  { name: 'frontRightPaw', label: 'Front Right Paw', node: 'IKFrontLeg.R', parent: 'frontRightLower', limit: { swingX: deg(75), swingZ: deg(145), twist: deg(60) } },
  { name: 'backLeftHip', label: 'Back Left Hip', node: 'BackShoulder.L', parent: 'hips', limit: { swingX: deg(75), swingZ: deg(85), twist: deg(65) } },
  { name: 'backLeftThigh', label: 'Back Left Thigh', node: 'BackLeg.L', parent: 'backLeftHip', limit: { swingX: deg(45), swingZ: deg(95), twist: deg(45) } },
  { name: 'backLeftUpper', label: 'Back Left Knee', node: 'BackUpperLeg.L', parent: 'backLeftThigh', limit: { swingX: deg(45), swingZ: deg(115), twist: deg(35) } },
  { name: 'backLeftLower', label: 'Back Left Lower', node: 'BackLowerLeg.L', parent: 'backLeftUpper', limit: { swingX: deg(45), swingZ: deg(125), twist: deg(35) } },
  { name: 'backLeftPaw', label: 'Back Left Paw', node: 'IKBackLeg.L', parent: 'backLeftLower', limit: { swingX: deg(75), swingZ: deg(145), twist: deg(60) } },
  { name: 'backRightHip', label: 'Back Right Hip', node: 'BackShoulder.R', parent: 'hips', limit: { swingX: deg(75), swingZ: deg(85), twist: deg(65) } },
  { name: 'backRightThigh', label: 'Back Right Thigh', node: 'BackLeg.R', parent: 'backRightHip', limit: { swingX: deg(45), swingZ: deg(95), twist: deg(45) } },
  { name: 'backRightUpper', label: 'Back Right Knee', node: 'BackUpperLeg.R', parent: 'backRightThigh', limit: { swingX: deg(45), swingZ: deg(115), twist: deg(35) } },
  { name: 'backRightLower', label: 'Back Right Lower', node: 'BackLowerLeg.R', parent: 'backRightUpper', limit: { swingX: deg(45), swingZ: deg(125), twist: deg(35) } },
  { name: 'backRightPaw', label: 'Back Right Paw', node: 'IKBackLeg.R', parent: 'backRightLower', limit: { swingX: deg(75), swingZ: deg(145), twist: deg(60) } },
];

const BIRD_BONES: readonly AnimalBoneSpec[] = [
  { name: 'hips', label: 'Hips', node: 'Bone', parent: null },
  { name: 'chest', label: 'Chest', node: 'Bone.001', parent: 'hips', limit: { swingX: deg(50), swingZ: deg(55), twist: deg(45) } },
  { name: 'neck', label: 'Neck', node: 'Bone.002', parent: 'chest', limit: { swingX: deg(55), swingZ: deg(65), twist: deg(55) } },
  { name: 'head', label: 'Head', node: 'Bone.003', parent: 'neck', limit: { swingX: deg(55), swingZ: deg(65), twist: deg(80) } },
  { name: 'tail', label: 'Tail Base', node: 'Bone.004', parent: 'hips', limit: { swingX: deg(60), swingZ: deg(70), twist: deg(40) } },
  { name: 'tailMid', label: 'Tail Mid', node: 'Bone.005', parent: 'tail', limit: { swingX: deg(50), swingZ: deg(60), twist: deg(35) } },
  { name: 'tailTip', label: 'Tail Tip', node: 'Bone.006', parent: 'tailMid', limit: { swingX: deg(50), swingZ: deg(60), twist: deg(35) } },
  // Raw -X -> +X (left) after rotationY = PI
  { name: 'leftWingInner', label: 'Left Wing Inner', node: 'Bone.012', parent: 'hips', limit: { swingX: deg(150), swingZ: deg(150), twist: deg(125) } },
  { name: 'leftWingOuter', label: 'Left Wing Outer', node: 'Bone.013', parent: 'leftWingInner', limit: { swingX: deg(130), swingZ: deg(130), twist: deg(100) } },
  { name: 'leftWingTip', label: 'Left Wing Tip', node: 'Bone.014', parent: 'leftWingOuter', limit: { swingX: deg(105), swingZ: deg(105), twist: deg(75) } },
  // Raw +X -> -X (right) after rotationY = PI
  { name: 'rightWingInner', label: 'Right Wing Inner', node: 'Bone.007', parent: 'hips', limit: { swingX: deg(150), swingZ: deg(150), twist: deg(125) } },
  { name: 'rightWingOuter', label: 'Right Wing Outer', node: 'Bone.008', parent: 'rightWingInner', limit: { swingX: deg(130), swingZ: deg(130), twist: deg(100) } },
  { name: 'rightWingTip', label: 'Right Wing Tip', node: 'Bone.009', parent: 'rightWingOuter', limit: { swingX: deg(105), swingZ: deg(105), twist: deg(75) } },
  // Legs: raw -X -> +X (left), +X -> -X (right)
  { name: 'leftLeg', label: 'Left Thigh', node: 'Bone.020', parent: 'hips', limit: { swingX: deg(55), swingZ: deg(95), twist: deg(40) } },
  { name: 'leftShin', label: 'Left Shin', node: 'Bone.021', parent: 'leftLeg', limit: { swingX: deg(40), swingZ: deg(110), twist: deg(30) } },
  { name: 'leftFoot', label: 'Left Talon', node: 'Bone.022', parent: 'leftShin', limit: { swingX: deg(55), swingZ: deg(95), twist: deg(30) } },
  { name: 'rightLeg', label: 'Right Thigh', node: 'Bone.016', parent: 'hips', limit: { swingX: deg(55), swingZ: deg(95), twist: deg(40) } },
  { name: 'rightShin', label: 'Right Shin', node: 'Bone.017', parent: 'rightLeg', limit: { swingX: deg(40), swingZ: deg(110), twist: deg(30) } },
  { name: 'rightFoot', label: 'Right Talon', node: 'Bone.018', parent: 'rightShin', limit: { swingX: deg(55), swingZ: deg(95), twist: deg(30) } },
];

const HORSE_BONES: readonly AnimalBoneSpec[] = [
  { name: 'hips', label: 'Hips', node: 'Back', parent: null },
  { name: 'spine', label: 'Spine', node: 'Torso', parent: 'hips', limit: { swingX: deg(35), swingZ: deg(40), twist: deg(30) } },
  { name: 'chest', label: 'Chest', node: 'Torso2', parent: 'spine', limit: { swingX: deg(35), swingZ: deg(40), twist: deg(30) } },
  { name: 'shoulders', label: 'Withers', node: 'Torso3', parent: 'chest', limit: { swingX: deg(45), swingZ: deg(45), twist: deg(35) } },
  { name: 'neck1', label: 'Lower Neck', node: 'Neck1', parent: 'shoulders', limit: { swingX: deg(55), swingZ: deg(85), twist: deg(45) } },
  { name: 'neck2', label: 'Mid Neck', node: 'Neck2', parent: 'neck1', limit: { swingX: deg(45), swingZ: deg(60), twist: deg(40) } },
  { name: 'neck3', label: 'Upper Neck', node: 'Neck3', parent: 'neck2', limit: { swingX: deg(45), swingZ: deg(60), twist: deg(40) } },
  { name: 'head', label: 'Head', node: 'Head', parent: 'neck3', limit: { swingX: deg(50), swingZ: deg(65), twist: deg(50) } },
  { name: 'leftEar', label: 'Left Ear', node: 'Ear1.L', parent: 'head', limit: { swingX: deg(50), swingZ: deg(50), twist: deg(30) } },
  { name: 'rightEar', label: 'Right Ear', node: 'Ear1.R', parent: 'head', limit: { swingX: deg(50), swingZ: deg(50), twist: deg(30) } },
  { name: 'tail1', label: 'Tail Dock', node: 'Tail1', parent: 'hips', limit: { swingX: deg(60), swingZ: deg(85), twist: deg(35) } },
  { name: 'tail2', label: 'Tail Upper', node: 'Tail2', parent: 'tail1', limit: { swingX: deg(60), swingZ: deg(80), twist: deg(35) } },
  { name: 'tail3', label: 'Tail Mid', node: 'Tail3', parent: 'tail2', limit: { swingX: deg(60), swingZ: deg(80), twist: deg(35) } },
  { name: 'tail4', label: 'Tail Lower', node: 'Tail5', parent: 'tail3', limit: { swingX: deg(60), swingZ: deg(80), twist: deg(35) } },
  { name: 'frontLeftShoulder', label: 'Front Left Shoulder', node: 'FrontShoulder.L', parent: 'chest', limit: { swingX: deg(40), swingZ: deg(50), twist: deg(30) } },
  { name: 'frontLeftUpper', label: 'Front Left Upper', node: 'FrontUpperLeg.L', parent: 'frontLeftShoulder', limit: { swingX: deg(45), swingZ: deg(100), twist: deg(35) } },
  { name: 'frontLeftLower', label: 'Front Left Lower', node: 'FrontLowerLeg.L', parent: 'frontLeftUpper', limit: { swingX: deg(35), swingZ: deg(120), twist: deg(25) } },
  { name: 'frontLeftHoof', label: 'Front Left Hoof', node: 'IKFrontLeg.L', parent: 'frontLeftLower', limit: { swingX: deg(75), swingZ: deg(145), twist: deg(60) } },
  { name: 'frontRightShoulder', label: 'Front Right Shoulder', node: 'FrontShoulder.R', parent: 'chest', limit: { swingX: deg(40), swingZ: deg(50), twist: deg(30) } },
  { name: 'frontRightUpper', label: 'Front Right Upper', node: 'FrontUpperLeg.R', parent: 'frontRightShoulder', limit: { swingX: deg(45), swingZ: deg(100), twist: deg(35) } },
  { name: 'frontRightLower', label: 'Front Right Lower', node: 'FrontLowerLeg.R', parent: 'frontRightUpper', limit: { swingX: deg(35), swingZ: deg(120), twist: deg(25) } },
  { name: 'frontRightHoof', label: 'Front Right Hoof', node: 'IKFrontLeg.R', parent: 'frontRightLower', limit: { swingX: deg(75), swingZ: deg(145), twist: deg(60) } },
  { name: 'backLeftHip', label: 'Back Left Hip', node: 'BackShoulder.L', parent: 'hips', limit: { swingX: deg(45), swingZ: deg(75), twist: deg(35) } },
  { name: 'backLeftThigh', label: 'Back Left Thigh', node: 'BackLeg.L', parent: 'backLeftHip', limit: { swingX: deg(40), swingZ: deg(85), twist: deg(35) } },
  { name: 'backLeftUpper', label: 'Back Left Stifle', node: 'BackUpperLeg.L', parent: 'backLeftThigh', limit: { swingX: deg(40), swingZ: deg(105), twist: deg(30) } },
  { name: 'backLeftLower', label: 'Back Left Hock', node: 'BackLowerLeg.L', parent: 'backLeftUpper', limit: { swingX: deg(40), swingZ: deg(120), twist: deg(30) } },
  { name: 'backLeftHoof', label: 'Back Left Hoof', node: 'IKBackLeg.L', parent: 'backLeftLower', limit: { swingX: deg(75), swingZ: deg(145), twist: deg(60) } },
  { name: 'backRightHip', label: 'Back Right Hip', node: 'BackShoulder.R', parent: 'hips', limit: { swingX: deg(45), swingZ: deg(75), twist: deg(35) } },
  { name: 'backRightThigh', label: 'Back Right Thigh', node: 'BackLeg.R', parent: 'backRightHip', limit: { swingX: deg(40), swingZ: deg(85), twist: deg(35) } },
  { name: 'backRightUpper', label: 'Back Right Stifle', node: 'BackUpperLeg.R', parent: 'backRightThigh', limit: { swingX: deg(40), swingZ: deg(105), twist: deg(30) } },
  { name: 'backRightLower', label: 'Back Right Hock', node: 'BackLowerLeg.R', parent: 'backRightUpper', limit: { swingX: deg(40), swingZ: deg(120), twist: deg(30) } },
  { name: 'backRightHoof', label: 'Back Right Hoof', node: 'IKBackLeg.R', parent: 'backRightLower', limit: { swingX: deg(75), swingZ: deg(145), twist: deg(60) } },
];

// ============================================================================
// Three.js Scene Graph & Skinning Helpers
// ============================================================================

interface ThreeSceneBuild {
  sceneRoot: THREE.Group;
  nodeMap: Map<Node, THREE.Object3D>;
  byName: Map<string, THREE.Object3D>;
}

function buildThreeFromDoc(doc: Document): ThreeSceneBuild {
  const root = doc.getRoot();
  const nodeMap = new Map<Node, THREE.Object3D>();
  const byName = new Map<string, THREE.Object3D>();

  for (const n of root.listNodes()) {
    const obj = new THREE.Object3D();
    obj.name = n.getName();
    obj.position.fromArray(n.getTranslation());
    obj.quaternion.fromArray(n.getRotation());
    obj.scale.fromArray(n.getScale());
    nodeMap.set(n, obj);
    if (obj.name) byName.set(obj.name, obj);
  }

  const sceneRoot = new THREE.Group();
  for (const n of root.listNodes()) {
    const obj = nodeMap.get(n)!;
    const p = n.getParentNode();
    if (p) nodeMap.get(p)!.add(obj);
    else sceneRoot.add(obj);
  }
  sceneRoot.updateMatrixWorld(true);
  return { sceneRoot, nodeMap, byName };
}

function sampleClipOntoScene(doc: Document, clipName: string, timeSec: number, nodeMap: Map<Node, THREE.Object3D>): void {
  const anim = doc.getRoot().listAnimations().find((a) => a.getName() === clipName);
  if (!anim) throw new Error(`Animation clip "${clipName}" not found`);

  for (const c of anim.listChannels()) {
    const target = c.getTargetNode();
    if (!target) continue;
    const obj = nodeMap.get(target);
    if (!obj) continue;

    const sampler = c.getSampler();
    if (!sampler) continue;
    const input = sampler.getInput();
    const output = sampler.getOutput();
    if (!input || !output) continue;

    const times = input.getArray();
    const out = output.getArray();
    if (!times || !out || times.length === 0) continue;

    let i0 = 0;
    for (let i = 0; i < times.length - 1; i++) {
      if (times[i + 1]! >= timeSec) {
        i0 = i;
        break;
      }
      i0 = i;
    }
    const i1 = Math.min(i0 + 1, times.length - 1);
    const dt = times[i1]! - times[i0]!;
    const alpha = dt > 1e-6 ? Math.max(0, Math.min(1, (timeSec - times[i0]!) / dt)) : 0;

    const path = c.getTargetPath();
    if (path === 'translation') {
      obj.position.set(
        out[i0 * 3]! + (out[i1 * 3]! - out[i0 * 3]!) * alpha,
        out[i0 * 3 + 1]! + (out[i1 * 3 + 1]! - out[i0 * 3 + 1]!) * alpha,
        out[i0 * 3 + 2]! + (out[i1 * 3 + 2]! - out[i0 * 3 + 2]!) * alpha,
      );
    } else if (path === 'rotation') {
      const q0 = new THREE.Quaternion(out[i0 * 4]!, out[i0 * 4 + 1]!, out[i0 * 4 + 2]!, out[i0 * 4 + 3]!).normalize();
      const q1 = new THREE.Quaternion(out[i1 * 4]!, out[i1 * 4 + 1]!, out[i1 * 4 + 2]!, out[i1 * 4 + 3]!).normalize();
      obj.quaternion.copy(q0).slerp(q1, alpha).normalize();
    } else if (path === 'scale') {
      obj.scale.set(
        out[i0 * 3]! + (out[i1 * 3]! - out[i0 * 3]!) * alpha,
        out[i0 * 3 + 1]! + (out[i1 * 3 + 1]! - out[i0 * 3 + 1]!) * alpha,
        out[i0 * 3 + 2]! + (out[i1 * 3 + 2]! - out[i0 * 3 + 2]!) * alpha,
      );
    }
  }
}

function getSkinnedPoints(
  doc: Document,
  sceneRoot: THREE.Group,
  nodeMap: Map<Node, THREE.Object3D>,
  extraTransform?: THREE.Matrix4,
): THREE.Vector3[] {
  sceneRoot.updateMatrixWorld(true);
  const skin = doc.getRoot().listSkins()[0]!;
  const joints = skin.listJoints();
  const ibmArr = skin.getInverseBindMatrices()?.getArray();
  if (!ibmArr) throw new Error('Missing inverseBindMatrices on skin');
  const skinMats = joints.map((j, i) => {
    const ibm = new THREE.Matrix4().fromArray(ibmArr, i * 16);
    const wm = nodeMap.get(j)!.matrixWorld;
    return extraTransform ? extraTransform.clone().multiply(wm).multiply(ibm) : wm.clone().multiply(ibm);
  });

  const pts: THREE.Vector3[] = [];
  const v = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  for (const node of doc.getRoot().listNodes()) {
    if (node.getSkin() !== skin) continue;
    const mesh = node.getMesh();
    if (!mesh) continue;
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION')!;
      const jn = prim.getAttribute('JOINTS_0')!;
      const wt = prim.getAttribute('WEIGHTS_0')!;
      const va = [0, 0, 0];
      const ja = [0, 0, 0, 0];
      const wa = [0, 0, 0, 0];
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, va);
        jn.getElement(i, ja);
        wt.getElement(i, wa);
        v.set(va[0]!, va[1]!, va[2]!);
        const acc = new THREE.Vector3();
        for (let k = 0; k < 4; k++) {
          const w = wa[k]!;
          if (!w) continue;
          tmp.copy(v).applyMatrix4(skinMats[ja[k]!]!);
          acc.addScaledVector(tmp, w);
        }
        pts.push(acc);
      }
    }
  }
  return pts;
}

function bboxFromPoints(pts: readonly THREE.Vector3[]): THREE.Box3 {
  const box = new THREE.Box3();
  for (const p of pts) box.expandByPoint(p);
  return box;
}

/**
 * Sets `node`'s local TRS from a target world matrix while preserving exact hierarchy world matrices.
 */
function setNodeLocalFromMatrix(node: Node, m: THREE.Matrix4): void {
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  m.decompose(p, q, s);
  node.setTranslation([p.x, p.y, p.z]);
  node.setRotation([q.x, q.y, q.z, q.w]);
  node.setScale([s.x, s.y, s.z]);
}

function findNode(doc: Document, name: string): Node {
  const n = doc.getRoot().listNodes().find((x) => x.getName() === name);
  if (!n) throw new Error(`Node "${name}" not found`);
  return n;
}

/**
 * Removes zero-weight helper joints from skin + scene, remapping JOINTS_0 and inverseBindMatrices.
 */
function pruneZeroWeightJoints(doc: Document, removeNames: ReadonlySet<string>): void {
  const root = doc.getRoot();
  const skin = root.listSkins()[0]!;
  const oldJoints = skin.listJoints();
  const oldIbm = skin.getInverseBindMatrices()!;
  const oldIbmArr = oldIbm.getArray();
  if (!oldIbmArr) throw new Error('Missing inverseBindMatrices array');

  const keepIndices: number[] = [];
  const remap = new Map<number, number>();
  const newJoints: Node[] = [];
  const newIbmData: number[] = [];

  oldJoints.forEach((joint, oldIdx) => {
    if (removeNames.has(joint.getName())) return;
    const newIdx = newJoints.length;
    remap.set(oldIdx, newIdx);
    keepIndices.push(oldIdx);
    newJoints.push(joint);
    for (let k = 0; k < 16; k++) {
      newIbmData.push(oldIbmArr[oldIdx * 16 + k]!);
    }
  });

  // Update JOINTS_0 on every skinned primitive
  for (const node of root.listNodes()) {
    if (node.getSkin() !== skin) continue;
    const mesh = node.getMesh();
    if (!mesh) continue;
    for (const prim of mesh.listPrimitives()) {
      const jAttr = prim.getAttribute('JOINTS_0')!;
      const wAttr = prim.getAttribute('WEIGHTS_0')!;
      const ja = [0, 0, 0, 0];
      const wa = [0, 0, 0, 0];
      for (let i = 0; i < jAttr.getCount(); i++) {
        jAttr.getElement(i, ja);
        wAttr.getElement(i, wa);
        for (let k = 0; k < 4; k++) {
          const mapped = remap.get(ja[k]!);
          if (mapped !== undefined) {
            ja[k] = mapped;
          } else if (wa[k]! > 1e-6) {
            throw new Error(`Removed joint ${oldJoints[ja[k]!]?.getName()} had non-zero weight ${wa[k]}`);
          } else {
            ja[k] = 0;
          }
        }
        jAttr.setElement(i, ja);
      }
    }
  }

  // Replace skin joints & IBM accessor
  for (const j of oldJoints) skin.removeJoint(j);
  for (const j of newJoints) skin.addJoint(j);
  const newIbmAcc = doc.createAccessor('inverseBindMatrices').setType('MAT4').setArray(new Float32Array(newIbmData));
  skin.setInverseBindMatrices(newIbmAcc);
  oldIbm.dispose();

  // Detach & dispose removed nodes (and their children like *_end)
  for (const name of removeNames) {
    const n = root.listNodes().find((x) => x.getName() === name);
    if (!n) continue;
    const detachTree = (cur: Node) => {
      for (const ch of [...cur.listChildren()]) detachTree(ch);
      cur.getParentNode()?.removeChild(cur);
      cur.dispose();
    };
    detachTree(n);
  }
}

/**
 * Cleans up Dog / Horse FBX-exported skeletons so:
 * - `Back` (`hips`) and the SkinnedMesh both live directly under `AnimalArmature`
 * - `IKFrontLeg.*` / `IKBackLeg.*` (paws/hooves) are parented under `FrontLowerLeg.*` / `BackLowerLeg.*`
 * - Zero-weight `Body` and `PoleTarget*` helpers are pruned
 */
function cleanQuadrupedArmature(doc: Document, meshNodeName: string): void {
  const { sceneRoot, nodeMap } = buildThreeFromDoc(doc);
  const beforePts = getSkinnedPoints(doc, sceneRoot, nodeMap);

  const armature = findNode(doc, 'AnimalArmature');
  const back = findNode(doc, 'Back');
  const meshNode = findNode(doc, meshNodeName);

  const armWorldInv = nodeMap.get(armature)!.matrixWorld.clone().invert();
  const backWorld = nodeMap.get(back)!.matrixWorld.clone();
  const meshWorld = nodeMap.get(meshNode)!.matrixWorld.clone();

  // Reparent Back and SkinnedMesh directly under AnimalArmature preserving world matrices
  back.getParentNode()?.removeChild(back);
  armature.addChild(back);
  setNodeLocalFromMatrix(back, armWorldInv.clone().multiply(backWorld));

  meshNode.getParentNode()?.removeChild(meshNode);
  armature.addChild(meshNode);
  setNodeLocalFromMatrix(meshNode, armWorldInv.clone().multiply(meshWorld));

  // Reparent IK paws/hooves under their respective LowerLeg bones preserving world matrices
  for (const [lowerName, ikName] of [
    ['FrontLowerLeg.L', 'IKFrontLeg.L'],
    ['FrontLowerLeg.R', 'IKFrontLeg.R'],
    ['BackLowerLeg.L', 'IKBackLeg.L'],
    ['BackLowerLeg.R', 'IKBackLeg.R'],
  ] as const) {
    const lowerNode = findNode(doc, lowerName);
    const ikNode = findNode(doc, ikName);
    const lowerWorldInv = nodeMap.get(lowerNode)!.matrixWorld.clone().invert();
    const ikWorld = nodeMap.get(ikNode)!.matrixWorld.clone();
    ikNode.getParentNode()?.removeChild(ikNode);
    lowerNode.addChild(ikNode);
    setNodeLocalFromMatrix(ikNode, lowerWorldInv.multiply(ikWorld));
  }

  pruneZeroWeightJoints(doc, new Set(['Body', 'PoleTarget.L', 'PoleTarget.R', 'PoleTargetBack.L', 'PoleTargetBack.R']));

  // Verify skinned vertices are 100% preserved
  const after = buildThreeFromDoc(doc);
  const afterPts = getSkinnedPoints(doc, after.sceneRoot, after.nodeMap);
  let maxErr = 0;
  for (let i = 0; i < beforePts.length; i++) {
    maxErr = Math.max(maxErr, beforePts[i]!.distanceTo(afterPts[i]!));
  }
  if (maxErr > 1e-4) {
    throw new Error(`cleanQuadrupedArmature(${meshNodeName}) shifted bind vertices by ${maxErr}`);
  }
}

function fixMaterials(doc: Document, species: AnimalSpecies): void {
  for (const mat of doc.getRoot().listMaterials()) {
    mat.setMetallicFactor(0.0);
    mat.setRoughnessFactor(0.85);
    if (species === 'cat') {
      const name = mat.getName();
      if (name === 'Grey') mat.setBaseColorFactor([0.35, 0.36, 0.39, 1]);
      else if (name === 'White') mat.setBaseColorFactor([0.78, 0.76, 0.73, 1]);
      else if (name === 'Pink') mat.setBaseColorFactor([0.72, 0.42, 0.45, 1]);
    }
  }
}

/**
 * Computes bind-relative local `poseQuat = inv(qBindLocal) * qAnimLocal` for every mapped bone
 * by comparing a target posed scene against the cleaned rest scene. Uses the CLEANED parent node
 * name in both scenes so reparenting (e.g. Body->Back or LowerLeg->IKLeg) stays exact!
 */
function extractPoseRelativeToRest(
  bones: readonly AnimalBoneSpec[],
  restByName: Map<string, THREE.Object3D>,
  posedByName: Map<string, THREE.Object3D>,
  rootArmatureName: string,
  omitIdentity = true,
): Record<string, Quat> {
  const bySpecName = new Map(bones.map((b) => [b.name, b]));
  const pose: Record<string, Quat> = {};
  for (const b of bones) {
    const restObj = restByName.get(b.node);
    const posedObj = posedByName.get(b.node);
    if (!restObj || !posedObj) throw new Error(`Missing bone node "${b.node}"`);

    const parentNodeName = b.parent ? bySpecName.get(b.parent)!.node : rootArmatureName;
    const restParent = restByName.get(parentNodeName);
    const posedParent = posedByName.get(parentNodeName);

    const restParentQ = restParent ? restParent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
    const posedParentQ = posedParent ? posedParent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();

    const qBindLocal = restParentQ.clone().invert().multiply(restObj.getWorldQuaternion(new THREE.Quaternion())).normalize();
    const qPosedLocal = posedParentQ.clone().invert().multiply(posedObj.getWorldQuaternion(new THREE.Quaternion())).normalize();

    const delta = qBindLocal.clone().invert().multiply(qPosedLocal).normalize();
    if (omitIdentity) {
      const ang = 2 * Math.acos(Math.min(1, Math.abs(delta.w)));
      if (ang < 0.004) continue;
    }
    pose[b.name] = qToTuple(delta);
  }
  return pose;
}

function rotateWorldInScene(obj: THREE.Object3D, worldAxis: THREE.Vector3, degAngle: number): void {
  obj.updateMatrixWorld(true);
  const pw = obj.parent ? obj.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
  const bw = obj.getWorldQuaternion(new THREE.Quaternion());
  const rw = new THREE.Quaternion().setFromAxisAngle(worldAxis.clone().normalize(), deg(degAngle));
  const nextWorld = rw.multiply(bw);
  obj.quaternion.copy(pw.invert().multiply(nextWorld)).normalize();
  obj.updateMatrixWorld(true);
}

// ============================================================================
// Per-Species Builders
// ============================================================================

async function buildCat(io: NodeIO): Promise<AnimalRigManifest> {
  const doc = await io.read(resolve(sourceDir, 'Cat.glb'));
  fixMaterials(doc, 'cat');

  // Sample clips on the original doc before stripping
  const origIdle0 = buildThreeFromDoc(doc);
  sampleClipOntoScene(doc, 'Idle', 0.0, origIdle0.nodeMap);
  origIdle0.sceneRoot.updateMatrixWorld(true);

  const origIdleMid = buildThreeFromDoc(doc);
  sampleClipOntoScene(doc, 'Idle', 0.65, origIdleMid.nodeMap);
  origIdleMid.sceneRoot.updateMatrixWorld(true);

  const origWalk = buildThreeFromDoc(doc);
  sampleClipOntoScene(doc, 'Walking', 0.65, origWalk.nodeMap);
  origWalk.sceneRoot.updateMatrixWorld(true);

  // Clean zero-weight IK helpers & bake Idle t=0 into rest pose so all 4 paws sit flat on y=0
  pruneZeroWeightJoints(doc, new Set(['IKFrontRight', 'IKFrontLeft', 'IKBackLeft', 'IKBackRight']));
  for (const b of CAT_BONES) {
    const n = findNode(doc, b.node);
    const o = origIdle0.byName.get(b.node)!;
    n.setTranslation(o.position.toArray() as Vec3);
    n.setRotation(o.quaternion.toArray() as Quat);
  }

  const restScene = buildThreeFromDoc(doc);
  const rotY = -Math.PI / 2;
  const rotMat = new THREE.Matrix4().makeRotationY(rotY);
  const pts = getSkinnedPoints(doc, restScene.sceneRoot, restScene.nodeMap, rotMat);
  const box = bboxFromPoints(pts);

  // Cat body/head height ~0.35m (total height with upright tail ~0.48m)
  const scale = cleanZero(0.48 / (box.max.y - box.min.y));
  const offsetY = cleanZero(-box.min.y * scale);

  const standingPose = extractPoseRelativeToRest(CAT_BONES, restScene.byName, origIdleMid.byName, 'CatArmature');
  const walkingPose = extractPoseRelativeToRest(CAT_BONES, restScene.byName, origWalk.byName, 'CatArmature');

  // Stylized Alert pose relative to rest (cat faces +Z after rotY, raw faces +X)
  const alertScene = buildThreeFromDoc(doc);
  rotateWorldInScene(alertScene.byName.get('Bone')!, new THREE.Vector3(0, 0, 1), 10);
  rotateWorldInScene(alertScene.byName.get('Bone.001')!, new THREE.Vector3(0, 0, 1), 14);
  rotateWorldInScene(alertScene.byName.get('Bone.002')!, new THREE.Vector3(0, 0, 1), 10);
  rotateWorldInScene(alertScene.byName.get('Bone.003')!, new THREE.Vector3(0, 0, 1), -18);
  rotateWorldInScene(alertScene.byName.get('Bone.003')!, new THREE.Vector3(0, 1, 0), 14);
  rotateWorldInScene(alertScene.byName.get('Bone.008')!, new THREE.Vector3(0, 0, 1), -10);
  rotateWorldInScene(alertScene.byName.get('Bone.011')!, new THREE.Vector3(0, 0, 1), -10);
  rotateWorldInScene(alertScene.byName.get('Bone.014')!, new THREE.Vector3(0, 0, 1), -24);
  rotateWorldInScene(alertScene.byName.get('Bone.017')!, new THREE.Vector3(0, 0, 1), -24);
  rotateWorldInScene(alertScene.byName.get('Bone.004')!, new THREE.Vector3(0, 0, 1), 18);
  rotateWorldInScene(alertScene.byName.get('Bone.005')!, new THREE.Vector3(0, 1, 0), 18);
  rotateWorldInScene(alertScene.byName.get('Bone.006')!, new THREE.Vector3(0, 1, 0), 22);
  const alertPose = extractPoseRelativeToRest(CAT_BONES, restScene.byName, alertScene.byName, 'CatArmature');

  const bones: AnimalBoneManifest[] = CAT_BONES.map((b) => {
    const o = restScene.byName.get(b.node)!;
    const rq = qToTuple(o.quaternion);
    return {
      ...b,
      position: vToTuple(o.position),
      restQuat: rq,
    };
  });

  await writeCompressedAsset(io, doc, 'cat');
  return {
    version: 1,
    species: 'cat',
    label: 'Cat',
    description: 'Quaternius CC0 rigged feline with articulated spine, head, limbs, paws, and 4-segment tail.',
    normalize: { scale, rotationY: cleanZero(rotY), offsetY },
    bones,
    presets: [
      { id: 'standing', label: 'Standing', pose: standingPose },
      { id: 'walking', label: 'Walking', pose: walkingPose },
      { id: 'alert', label: 'Alert', pose: alertPose },
    ],
  };
}

async function buildDog(io: NodeIO): Promise<AnimalRigManifest> {
  const doc = await io.read(resolve(sourceDir, 'ShibaInu.glb'));
  fixMaterials(doc, 'dog');

  // Sample clips from original scene BEFORE reparenting Body/IK so clip channels target exact nodes
  const origIdle = buildThreeFromDoc(doc);
  sampleClipOntoScene(doc, 'AnimalArmature|Idle', 1.2, origIdle.nodeMap);
  origIdle.sceneRoot.updateMatrixWorld(true);

  const origWalk = buildThreeFromDoc(doc);
  sampleClipOntoScene(doc, 'AnimalArmature|Walk', 0.32, origWalk.nodeMap);
  origWalk.sceneRoot.updateMatrixWorld(true);

  const origGallop = buildThreeFromDoc(doc);
  sampleClipOntoScene(doc, 'AnimalArmature|Gallop', 0.24, origGallop.nodeMap);
  origGallop.sceneRoot.updateMatrixWorld(true);

  const origEating = buildThreeFromDoc(doc);
  sampleClipOntoScene(doc, 'AnimalArmature|Eating', 1.2, origEating.nodeMap);
  origEating.sceneRoot.updateMatrixWorld(true);

  cleanQuadrupedArmature(doc, 'ShibaInu');

  const restScene = buildThreeFromDoc(doc);
  const pts = getSkinnedPoints(doc, restScene.sceneRoot, restScene.nodeMap);
  const box = bboxFromPoints(pts);

  // Shiba Inu ~0.55m head height
  const scale = cleanZero(0.55 / (box.max.y - box.min.y));
  const offsetY = cleanZero(-box.min.y * scale);

  const standingPose = extractPoseRelativeToRest(DOG_BONES, restScene.byName, origIdle.byName, 'AnimalArmature');
  const walkingPose = extractPoseRelativeToRest(DOG_BONES, restScene.byName, origWalk.byName, 'AnimalArmature');
  const gallopPose = extractPoseRelativeToRest(DOG_BONES, restScene.byName, origGallop.byName, 'AnimalArmature');
  const eatingPose = extractPoseRelativeToRest(DOG_BONES, restScene.byName, origEating.byName, 'AnimalArmature');

  const bones: AnimalBoneManifest[] = DOG_BONES.map((b) => {
    const o = restScene.byName.get(b.node)!;
    return {
      ...b,
      position: vToTuple(o.position),
      restQuat: qToTuple(o.quaternion),
    };
  });

  await writeCompressedAsset(io, doc, 'dog');
  return {
    version: 1,
    species: 'dog',
    label: 'Dog',
    description: 'Quaternius CC0 rigged Shiba Inu with articulated spine, neck, ears, tail, shoulders, legs, and paws.',
    normalize: { scale, rotationY: 0, offsetY },
    bones,
    presets: [
      { id: 'standing', label: 'Standing', pose: standingPose },
      { id: 'walking', label: 'Walking', pose: walkingPose },
      { id: 'gallop', label: 'Gallop', pose: gallopPose },
      { id: 'eating', label: 'Eating', pose: eatingPose },
    ],
  };
}

async function buildBird(io: NodeIO): Promise<AnimalRigManifest> {
  const doc = await io.read(resolve(sourceDir, 'Eagle.glb'));
  fixMaterials(doc, 'bird');

  // Sample Flying frames on original doc before modifying rest pose
  const origSpread = buildThreeFromDoc(doc);
  sampleClipOntoScene(doc, 'Flying', 0.04, origSpread.nodeMap);
  origSpread.sceneRoot.updateMatrixWorld(true);

  const origSoaring = buildThreeFromDoc(doc);
  sampleClipOntoScene(doc, 'Flying', 0.31, origSoaring.nodeMap);
  origSoaring.sceneRoot.updateMatrixWorld(true);

  const origIdle = buildThreeFromDoc(doc);
  sampleClipOntoScene(doc, 'Idle', 0.0, origIdle.nodeMap);
  origIdle.sceneRoot.updateMatrixWorld(true);

  // Bake a clean tucked-wing perched base into Eagle's rest pose so obj.pose={} stands cleanly on y=0
  // (raw Eagle.glb droops wings 4 units below claws).
  const baseScene = buildThreeFromDoc(doc);
  rotateWorldInScene(baseScene.byName.get('Bone')!, new THREE.Vector3(1, 0, 0), 16);
  rotateWorldInScene(baseScene.byName.get('Bone.016')!, new THREE.Vector3(1, 0, 0), -16);
  rotateWorldInScene(baseScene.byName.get('Bone.020')!, new THREE.Vector3(1, 0, 0), -16);
  rotateWorldInScene(baseScene.byName.get('Bone.003')!, new THREE.Vector3(1, 0, 0), -12);
  rotateWorldInScene(baseScene.byName.get('Bone.004')!, new THREE.Vector3(1, 0, 0), -26);
  // Tuck right wing (Bone.007..009) back & inward above claws
  rotateWorldInScene(baseScene.byName.get('Bone.007')!, new THREE.Vector3(1, 0, 0), -95);
  rotateWorldInScene(baseScene.byName.get('Bone.007')!, new THREE.Vector3(0, 1, 0), -22);
  rotateWorldInScene(baseScene.byName.get('Bone.008')!, new THREE.Vector3(1, 0, 0), -18);
  rotateWorldInScene(baseScene.byName.get('Bone.008')!, new THREE.Vector3(0, 1, 0), -16);
  // Tuck left wing (Bone.012..014) back & inward above claws
  rotateWorldInScene(baseScene.byName.get('Bone.012')!, new THREE.Vector3(1, 0, 0), -95);
  rotateWorldInScene(baseScene.byName.get('Bone.012')!, new THREE.Vector3(0, 1, 0), 22);
  rotateWorldInScene(baseScene.byName.get('Bone.013')!, new THREE.Vector3(1, 0, 0), -18);
  rotateWorldInScene(baseScene.byName.get('Bone.013')!, new THREE.Vector3(0, 1, 0), 16);

  for (const b of BIRD_BONES) {
    const n = findNode(doc, b.node);
    const o = baseScene.byName.get(b.node)!;
    n.setRotation(o.quaternion.toArray() as Quat);
  }

  const restScene = buildThreeFromDoc(doc);
  const rotY = Math.PI;
  const rotMat = new THREE.Matrix4().makeRotationY(rotY);
  const restPts = getSkinnedPoints(doc, restScene.sceneRoot, restScene.nodeMap, rotMat);
  const restBox = bboxFromPoints(restPts);

  // ~0.36m perched height (~1.2m wingspan when spread)
  const scale = cleanZero(0.36 / (restBox.max.y - restBox.min.y));
  const offsetY = cleanZero(-restBox.min.y * scale);

  // Perched preset: subtle upright alert head turn & neatly tucked wings (so leftWingInner/rightWingInner are clearly defined)
  const perchedScene = buildThreeFromDoc(doc);
  rotateWorldInScene(perchedScene.byName.get('Bone.003')!, new THREE.Vector3(0, 1, 0), 10);
  rotateWorldInScene(perchedScene.byName.get('Bone.007')!, new THREE.Vector3(1, 0, 0), 12);
  rotateWorldInScene(perchedScene.byName.get('Bone.007')!, new THREE.Vector3(0, 1, 0), 8);
  rotateWorldInScene(perchedScene.byName.get('Bone.008')!, new THREE.Vector3(1, 0, 0), -10);
  rotateWorldInScene(perchedScene.byName.get('Bone.012')!, new THREE.Vector3(1, 0, 0), 12);
  rotateWorldInScene(perchedScene.byName.get('Bone.012')!, new THREE.Vector3(0, 1, 0), -8);
  rotateWorldInScene(perchedScene.byName.get('Bone.013')!, new THREE.Vector3(1, 0, 0), -10);

  const perchedPose = extractPoseRelativeToRest(BIRD_BONES, restScene.byName, perchedScene.byName, 'EagleArmature');
  const spreadPose = extractPoseRelativeToRest(BIRD_BONES, restScene.byName, origSpread.byName, 'EagleArmature');
  const soaringPose = extractPoseRelativeToRest(BIRD_BONES, restScene.byName, origSoaring.byName, 'EagleArmature');

  // Sanity check perched vs spread wing angle (> 0.5 rad required by E2E test)
  for (const w of ['leftWingInner', 'rightWingInner'] as const) {
    const qp = new THREE.Quaternion(...(perchedPose[w] ?? [0, 0, 0, 1]));
    const qs = new THREE.Quaternion(...(spreadPose[w] ?? [0, 0, 0, 1]));
    const ang = 2 * Math.acos(Math.min(1, Math.abs(qp.dot(qs))));
    if (ang <= 0.5) {
      throw new Error(`Bird ${w} perched->spread angle ${ang.toFixed(3)} rad <= 0.5`);
    }
  }

  const bones: AnimalBoneManifest[] = BIRD_BONES.map((b) => {
    const o = restScene.byName.get(b.node)!;
    return {
      ...b,
      position: vToTuple(o.position),
      restQuat: qToTuple(o.quaternion),
    };
  });

  await writeCompressedAsset(io, doc, 'bird');
  return {
    version: 1,
    species: 'bird',
    label: 'Bird',
    description: 'Quaternius CC0 rigged eagle with articulated multi-joint wings, fanned tail, neck, head, and talons.',
    normalize: { scale, rotationY: cleanZero(rotY), offsetY },
    bones,
    presets: [
      { id: 'perched', label: 'Perched', pose: perchedPose },
      { id: 'wings-spread', label: 'Wings Spread', pose: spreadPose },
      { id: 'soaring', label: 'Soaring', pose: soaringPose },
    ],
  };
}

async function buildHorse(io: NodeIO): Promise<AnimalRigManifest> {
  const doc = await io.read(resolve(sourceDir, 'Horse.glb'));
  fixMaterials(doc, 'horse');

  const origIdle = buildThreeFromDoc(doc);
  sampleClipOntoScene(doc, 'AnimalArmature|Idle', 1.0, origIdle.nodeMap);
  origIdle.sceneRoot.updateMatrixWorld(true);

  const origWalk = buildThreeFromDoc(doc);
  sampleClipOntoScene(doc, 'AnimalArmature|Walk', 0.32, origWalk.nodeMap);
  origWalk.sceneRoot.updateMatrixWorld(true);

  const origGallop = buildThreeFromDoc(doc);
  sampleClipOntoScene(doc, 'AnimalArmature|Gallop', 0.25, origGallop.nodeMap);
  origGallop.sceneRoot.updateMatrixWorld(true);

  const origEating = buildThreeFromDoc(doc);
  sampleClipOntoScene(doc, 'AnimalArmature|Eating', 2.0, origEating.nodeMap);
  origEating.sceneRoot.updateMatrixWorld(true);

  cleanQuadrupedArmature(doc, 'Horse');

  const restScene = buildThreeFromDoc(doc);
  const pts = getSkinnedPoints(doc, restScene.sceneRoot, restScene.nodeMap);
  const box = bboxFromPoints(pts);

  // Horse ~1.80m head height (~1.50m withers)
  const scale = cleanZero(1.80 / (box.max.y - box.min.y));
  const offsetY = cleanZero(-box.min.y * scale);

  const standingPose = extractPoseRelativeToRest(HORSE_BONES, restScene.byName, origIdle.byName, 'AnimalArmature');
  const walkingPose = extractPoseRelativeToRest(HORSE_BONES, restScene.byName, origWalk.byName, 'AnimalArmature');
  const gallopingPose = extractPoseRelativeToRest(HORSE_BONES, restScene.byName, origGallop.byName, 'AnimalArmature');
  const grazingPose = extractPoseRelativeToRest(HORSE_BONES, restScene.byName, origEating.byName, 'AnimalArmature');

  const bones: AnimalBoneManifest[] = HORSE_BONES.map((b) => {
    const o = restScene.byName.get(b.node)!;
    return {
      ...b,
      position: vToTuple(o.position),
      restQuat: qToTuple(o.quaternion),
    };
  });

  await writeCompressedAsset(io, doc, 'horse');
  return {
    version: 1,
    species: 'horse',
    label: 'Horse',
    description: 'Quaternius CC0 rigged horse with human-scale proportions, arched neck, mane, tail, legs, and hooves.',
    normalize: { scale, rotationY: 0, offsetY },
    bones,
    presets: [
      { id: 'standing', label: 'Standing', pose: standingPose },
      { id: 'walking', label: 'Walking', pose: walkingPose },
      { id: 'galloping', label: 'Galloping', pose: gallopingPose },
      { id: 'grazing', label: 'Grazing', pose: grazingPose },
    ],
  };
}

async function writeCompressedAsset(io: NodeIO, doc: Document, species: AnimalSpecies): Promise<void> {
  for (const anim of [...doc.getRoot().listAnimations()]) {
    anim.dispose();
  }
  const workTmp = existsSync('C:\\Users\\Nathan\\AppData\\Local\\Temp\\opencode')
    ? 'C:\\Users\\Nathan\\AppData\\Local\\Temp\\opencode'
    : tmpdir();
  const tmpRaw = resolve(workTmp, `ripplepose-animal-${species}-raw.glb`);
  const outGlb = resolve(modelsDir, `animal-${species}.glb`);
  const cliJs = resolve(rootDir, 'node_modules/@gltf-transform/cli/bin/cli.js');
  await io.write(tmpRaw, doc);
  execFileSync(process.execPath, [cliJs, 'meshopt', tmpRaw, outGlb, '--level', 'high'], {
    cwd: rootDir,
    stdio: 'pipe',
  });
  rmSync(tmpRaw, { force: true });
}

async function main(): Promise<void> {
  if (!existsSync(sourceDir)) {
    throw new Error(`Source directory does not exist: ${sourceDir}`);
  }
  mkdirSync(modelsDir, { recursive: true });
  await MeshoptDecoder.ready;
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

  const manifests = {
    cat: await buildCat(io),
    dog: await buildDog(io),
    bird: await buildBird(io),
    horse: await buildHorse(io),
  };

  for (const [species, manifest] of Object.entries(manifests)) {
    const rigPath = resolve(modelsDir, `animal-${species}.rig.json`);
    const glbPath = resolve(modelsDir, `animal-${species}.glb`);
    writeFileSync(rigPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    const kb = (statSync(glbPath).size / 1024).toFixed(1);
    console.log(
      `Built ${species}: ${kb} KB, ${manifest.bones.length} bones, presets=[${manifest.presets.map((p) => p.label).join(', ')}], normalize=${JSON.stringify(manifest.normalize)}`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
