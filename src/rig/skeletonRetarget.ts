import * as THREE from 'three';
import type { Quat } from '../doc/types';
import { getCanonicalRestWorldQuat, CANONICAL_LIMB_DIR, LIMB_POSTURE_BONES } from './canonicalRest';
import type { HumanBone } from './humanBones';
import { clampBoneRotation } from './jointLimits';

export interface BoneRetargetEntry {
  bone: HumanBone;
  node: THREE.Bone;
  restWorld: THREE.Quaternion;
  alignedWorld: THREE.Quaternion;
  alignedRestLocal: THREE.Quaternion;
  basisConv: THREE.Quaternion;
  basisConvInv: THREE.Quaternion;
  postureAlign: THREE.Quaternion;
}

export interface SkeletonRetarget {
  entries: Partial<Record<HumanBone, BoneRetargetEntry>>;
  unmappedRestLocal: Map<THREE.Bone, THREE.Quaternion>;
  rootRef: THREE.Object3D;
}

const IDENTITY = new THREE.Quaternion();
const MAX_POSTURE_ANGLE = (75 * Math.PI) / 180;

const LIMB_CHILD: Partial<Record<HumanBone, HumanBone>> = {
  leftUpperArm: 'leftLowerArm',
  leftLowerArm: 'leftHand',
  rightUpperArm: 'rightLowerArm',
  rightLowerArm: 'rightHand',
  leftUpperLeg: 'leftLowerLeg',
  leftLowerLeg: 'leftFoot',
  rightUpperLeg: 'rightLowerLeg',
  rightLowerLeg: 'rightFoot',
};

const LEFT_HAND_AND_FINGERS = new Set<HumanBone>([
  'leftHand',
  'leftThumbMetacarpal', 'leftThumbProximal', 'leftThumbDistal',
  'leftIndexProximal', 'leftIndexIntermediate', 'leftIndexDistal',
  'leftMiddleProximal', 'leftMiddleIntermediate', 'leftMiddleDistal',
  'leftRingProximal', 'leftRingIntermediate', 'leftRingDistal',
  'leftLittleProximal', 'leftLittleIntermediate', 'leftLittleDistal',
]);

const RIGHT_HAND_AND_FINGERS = new Set<HumanBone>([
  'rightHand',
  'rightThumbMetacarpal', 'rightThumbProximal', 'rightThumbDistal',
  'rightIndexProximal', 'rightIndexIntermediate', 'rightIndexDistal',
  'rightMiddleProximal', 'rightMiddleIntermediate', 'rightMiddleDistal',
  'rightRingProximal', 'rightRingIntermediate', 'rightRingDistal',
  'rightLittleProximal', 'rightLittleIntermediate', 'rightLittleDistal',
]);

function clampQuaternionAngle(q: THREE.Quaternion, maxAngle: number): THREE.Quaternion {
  if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
  const w = Math.min(1, Math.max(-1, q.w));
  const angle = 2 * Math.acos(w);
  if (angle <= maxAngle || angle < 1e-8) return q;
  return new THREE.Quaternion().slerpQuaternions(IDENTITY, q, maxAngle / angle).normalize();
}

function getRootSpaceWorldQuat(obj: THREE.Object3D, rootWorldInv: THREE.Quaternion): THREE.Quaternion {
  const wq = new THREE.Quaternion();
  obj.getWorldQuaternion(wq);
  return rootWorldInv.clone().multiply(wq).normalize();
}

/**
 * Builds a universal quaternion retargeting table between an arbitrary humanoid skeleton
 * (VRM 1.0, VRM 0.x, Mixamo, Rigify, Auto-Rig, or the built-in mannequin) and RipplePose's
 * canonical `HumanBone` pose space.
 */
export function buildSkeletonRetarget(
  root: THREE.Object3D,
  bones: Partial<Record<HumanBone, THREE.Bone>>,
): SkeletonRetarget {
  root.updateWorldMatrix(true, true);

  const rootWorldQuat = new THREE.Quaternion();
  root.getWorldQuaternion(rootWorldQuat);
  const rootWorldInv = rootWorldQuat.clone().invert();

  const boneToHuman = new Map<THREE.Bone, HumanBone>();
  for (const [hb, node] of Object.entries(bones) as [HumanBone, THREE.Bone | undefined][]) {
    if (node) boneToHuman.set(node, hb);
  }

  // 1. Compute posture alignment P_b for limb bones (handles T-pose vs mannequin A-pose).
  // Compute upper limb bones first, then compose lower limb alignment on top of the upper
  // limb's posture so T-pose -> A-pose alignment bends in-plane without axial elbow/knee twist.
  const limbPosture: Partial<Record<HumanBone, THREE.Quaternion>> = {};
  const pBone = new THREE.Vector3();
  const pChild = new THREE.Vector3();
  const dirTarget = new THREE.Vector3();
  const dirMann = new THREE.Vector3();

  const LIMB_PARENT: Partial<Record<HumanBone, HumanBone>> = {
    leftLowerArm: 'leftUpperArm',
    rightLowerArm: 'rightUpperArm',
    leftLowerLeg: 'leftUpperLeg',
    rightLowerLeg: 'rightUpperLeg',
  };

  for (const limbBone of LIMB_POSTURE_BONES) {
    const childBone = LIMB_CHILD[limbBone];
    const nodeA = bones[limbBone];
    const nodeB = childBone ? bones[childBone] : undefined;
    const mannVec = CANONICAL_LIMB_DIR[limbBone];
    if (!nodeA || !nodeB || !mannVec) continue;

    nodeA.getWorldPosition(pBone);
    nodeB.getWorldPosition(pChild);
    dirTarget.subVectors(pChild, pBone).applyQuaternion(rootWorldInv);
    if (dirTarget.lengthSq() < 1e-10) continue;

    dirTarget.normalize();
    dirMann.set(mannVec[0], mannVec[1], mannVec[2]).normalize();

    const parentLimb = LIMB_PARENT[limbBone];
    const parentPosture = parentLimb ? limbPosture[parentLimb] : undefined;
    if (parentPosture) {
      const dirAfterParent = dirTarget.clone().applyQuaternion(parentPosture).normalize();
      const hingeDelta = new THREE.Quaternion().setFromUnitVectors(dirAfterParent, dirMann);
      const composed = hingeDelta.multiply(parentPosture).normalize();
      limbPosture[limbBone] = clampQuaternionAngle(composed, MAX_POSTURE_ANGLE);
    } else {
      const p = new THREE.Quaternion().setFromUnitVectors(dirTarget, dirMann);
      limbPosture[limbBone] = clampQuaternionAngle(p, MAX_POSTURE_ANGLE);
    }
  }

  const postureForHuman = (human: HumanBone): THREE.Quaternion => {
    const direct = limbPosture[human];
    if (direct) return direct.clone();
    if (LEFT_HAND_AND_FINGERS.has(human)) return (limbPosture.leftLowerArm ?? IDENTITY).clone();
    if (RIGHT_HAND_AND_FINGERS.has(human)) return (limbPosture.rightLowerArm ?? IDENTITY).clone();
    return new THREE.Quaternion();
  };

  // 2. Walk hierarchy pre-order to compute aligned world/local frames & basis conversions.
  const entries: Partial<Record<HumanBone, BoneRetargetEntry>> = {};
  const unmappedRestLocal = new Map<THREE.Bone, THREE.Quaternion>();
  const alignedWorldByObj = new Map<THREE.Object3D, THREE.Quaternion>();
  const inheritedPostureByObj = new Map<THREE.Object3D, THREE.Quaternion>();

  alignedWorldByObj.set(root, new THREE.Quaternion());
  inheritedPostureByObj.set(root, new THREE.Quaternion());

  const visit = (obj: THREE.Object3D) => {
    if (obj !== root) {
      const restWorld = getRootSpaceWorldQuat(obj, rootWorldInv);
      if ((obj as THREE.Bone).isBone) {
        const bone = obj as THREE.Bone;
        const human = boneToHuman.get(bone);
        const parentPosture = (obj.parent ? inheritedPostureByObj.get(obj.parent) : undefined) ?? IDENTITY;
        const postureAlign = human ? postureForHuman(human) : parentPosture.clone();
        inheritedPostureByObj.set(obj, postureAlign);

        const alignedWorld = postureAlign.clone().multiply(restWorld).normalize();
        alignedWorldByObj.set(obj, alignedWorld);

        const parentAlignedWorld = obj.parent
          ? (alignedWorldByObj.get(obj.parent) ?? getRootSpaceWorldQuat(obj.parent, rootWorldInv))
          : IDENTITY;
        const alignedRestLocal = parentAlignedWorld.clone().invert().multiply(alignedWorld).normalize();

        if (human) {
          const M = getCanonicalRestWorldQuat(human);
          const basisConv = M.clone().invert().multiply(alignedWorld).normalize();
          const basisConvInv = basisConv.clone().invert();
          entries[human] = {
            bone: human,
            node: bone,
            restWorld,
            alignedWorld,
            alignedRestLocal,
            basisConv,
            basisConvInv,
            postureAlign,
          };
        } else {
          unmappedRestLocal.set(bone, alignedRestLocal);
        }
      } else {
        alignedWorldByObj.set(obj, restWorld);
        const parentPosture = (obj.parent ? inheritedPostureByObj.get(obj.parent) : undefined) ?? IDENTITY;
        inheritedPostureByObj.set(obj, parentPosture);
      }
    }

    for (const child of obj.children) {
      visit(child);
    }
  };

  visit(root);

  return { entries, unmappedRestLocal, rootRef: root };
}

const tmpPoseQ = new THREE.Quaternion();
const tmpLocalDelta = new THREE.Quaternion();

const CLAMPED_RETARGET_BONES = new Set<HumanBone>([
  'leftUpperArm', 'leftLowerArm', 'leftHand',
  'rightUpperArm', 'rightLowerArm', 'rightHand',
  'leftUpperLeg', 'leftLowerLeg', 'leftFoot',
  'rightUpperLeg', 'rightLowerLeg', 'rightFoot',
]);

/**
 * Safely clamps a canonical bone delta quaternion for retargeted characters, preventing
 * > 155 deg elbow/knee hyperflexion, backwards hyperextension, and > 110 deg axial limb twist.
 */
export function clampRetargetedBoneDelta(bone: HumanBone, q: Quat): Quat {
  if (!CLAMPED_RETARGET_BONES.has(bone)) return q;
  return clampBoneRotation(bone, q);
}

/**
 * Applies a canonical `HumanBone` pose dictionary to a retargeted skeleton.
 * Unmapped bones are reset to their posture-aligned rest local quaternions.
 * Only mutates `bone.quaternion` — never touches bone positions or scales.
 */
export function applyRetargetedPose(
  retarget: SkeletonRetarget,
  pose: Partial<Record<HumanBone, Quat>>,
  options?: { clamp?: boolean },
): void {
  const shouldClamp = options?.clamp ?? false;

  for (const [bone, restLocal] of retarget.unmappedRestLocal) {
    bone.quaternion.copy(restLocal);
  }

  for (const entry of Object.values(retarget.entries) as (BoneRetargetEntry | undefined)[]) {
    if (!entry) continue;
    const rawQ = pose[entry.bone];
    if (rawQ) {
      const q = shouldClamp ? clampRetargetedBoneDelta(entry.bone, rawQ) : rawQ;
      tmpPoseQ.set(q[0], q[1], q[2], q[3]).normalize();
      tmpLocalDelta.copy(entry.basisConvInv).multiply(tmpPoseQ).multiply(entry.basisConv);
      entry.node.quaternion.copy(entry.alignedRestLocal).multiply(tmpLocalDelta).normalize();
    } else {
      entry.node.quaternion.copy(entry.alignedRestLocal);
    }
  }
}

/**
 * Exact inverse of `applyRetargetedPose`: given a target bone's local quaternion,
 * recovers the canonical `doc.pose[bone]` quaternion `[x, y, z, w]`.
 */
export function canonicalDeltaFromTargetLocal(
  entry: BoneRetargetEntry,
  targetLocalQuat: THREE.Quaternion,
): Quat {
  const deltaTarget = entry.alignedRestLocal.clone().invert().multiply(targetLocalQuat);
  const qCanonical = entry.basisConv.clone().multiply(deltaTarget).multiply(entry.basisConvInv).normalize();
  return [qCanonical.x, qCanonical.y, qCanonical.z, qCanonical.w];
}

/**
 * Computes the canonical world frame for `RotateGizmo` so dragging FK rotation rings on any
 * retargeted bone writes exact canonical `doc.pose[bone]` deltas.
 * `frame = boneWorldQuat * basisConvInv * pose0^-1`.
 */
export function canonicalWorldFrameForBone(
  entry: BoneRetargetEntry,
  boneWorldQuat: THREE.Quaternion,
  currentPoseQuat?: Quat,
): THREE.Quaternion {
  const pose0Inv = currentPoseQuat
    ? new THREE.Quaternion(currentPoseQuat[0], currentPoseQuat[1], currentPoseQuat[2], currentPoseQuat[3])
        .normalize()
        .invert()
    : new THREE.Quaternion();
  return boneWorldQuat.clone().multiply(entry.basisConvInv).multiply(pose0Inv).normalize();
}

/**
 * Converts a world-space rotation delta applied to a bone into the updated canonical
 * `doc.pose[bone]` quaternion `[x, y, z, w]`.
 */
export function retargetWorldDeltaToCanonical(
  entry: BoneRetargetEntry,
  worldDelta: THREE.Quaternion,
  currentBoneWorldQuat: THREE.Quaternion,
  currentPoseQuat?: Quat,
): Quat {
  const pose0 = currentPoseQuat
    ? new THREE.Quaternion(currentPoseQuat[0], currentPoseQuat[1], currentPoseQuat[2], currentPoseQuat[3]).normalize()
    : new THREE.Quaternion();
  const frame = canonicalWorldFrameForBone(entry, currentBoneWorldQuat, currentPoseQuat);
  const pose1 = frame.clone().invert().multiply(worldDelta).multiply(frame).multiply(pose0).normalize();
  return [pose1.x, pose1.y, pose1.z, pose1.w];
}
