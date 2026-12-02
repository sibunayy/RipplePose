import * as THREE from 'three';
import type { Quat, Vec3 } from '../doc/types';
import type { HumanBone } from './humanBones';

/**
 * Canonical rest world quaternions (`[x, y, z, w]`) in character-root space (+Y up, +Z forward,
 * +X character left) measured directly from `public/models/mannequin.glb` + `mannequin.rig.json`.
 */
export const CANONICAL_REST_WORLD_QUAT: Record<HumanBone, Quat> = {
  hips: [-0.2240943, 0, 0, 0.9745675],
  spine: [0.1140595, 0, 0, 0.9934739],
  chest: [0.0115338, 0, 0, 0.9999335],
  upperChest: [-0.0357846, 0, 0, 0.9993595],
  neck: [0.18416, 0, 0, 0.9828963],
  head: [-0.0234093, 0, 0, 0.999726],

  leftShoulder: [-0.0304437, -0.0159149, -0.7583604, 0.6509297],
  leftUpperArm: [0.0201839, 0.0095026, 0.9340725, -0.3563859],
  leftLowerArm: [-0.1129744, 0.350862, 0.8646114, -0.3414377],
  leftHand: [-0.504998, 0.267115, 0.6985537, -0.4308705],
  leftUpperLeg: [0.9711354, 0.0413589, -0.2290631, 0.0521104],
  leftLowerLeg: [0.9987414, 0.046795, -0.0000573, -0.0180519],
  leftFoot: [0.8533353, 0.0395598, 0.0249949, 0.5192583],
  leftToes: [0.6876436, 0.0181118, 0.062886, 0.723093],
  leftThumbMetacarpal: [0.7356165, -0.2215235, 0.315479, 0.5570177],
  leftThumbProximal: [0.8056323, -0.0697847, 0.2087298, 0.5500168],
  leftThumbDistal: [0.8788403, -0.0152322, 0.1944573, 0.435424],
  leftIndexProximal: [0.8209542, -0.1065928, -0.3432229, 0.4437006],
  leftIndexIntermediate: [0.8646541, -0.1470504, -0.3245169, 0.3541727],
  leftIndexDistal: [0.8824068, -0.1833597, -0.3078231, 0.3049303],
  leftMiddleProximal: [0.8203105, -0.058194, -0.4591768, 0.3359477],
  leftMiddleIntermediate: [0.8330091, -0.1089444, -0.4422179, 0.3141182],
  leftMiddleDistal: [0.8531467, -0.1339613, -0.4355855, 0.2538903],
  leftRingProximal: [0.8041091, 0.004053, -0.5149738, 0.296975],
  leftRingIntermediate: [0.8202394, -0.0607538, -0.500202, 0.2707661],
  leftRingDistal: [0.8362551, -0.0705599, -0.5021932, 0.2085684],
  leftLittleProximal: [0.7611382, -0.0007289, -0.6068292, 0.228968],
  leftLittleIntermediate: [0.7775412, -0.0686003, -0.598133, 0.1815503],
  leftLittleDistal: [0.776621, -0.0544852, -0.6007235, 0.1817209],

  rightShoulder: [-0.0304437, 0.0159149, 0.7583604, 0.6509297],
  rightUpperArm: [-0.0201839, 0.0095026, 0.9340725, 0.3563859],
  rightLowerArm: [0.1129744, 0.350862, 0.8646114, 0.3414377],
  rightHand: [0.504998, 0.267115, 0.6985537, 0.4308705],
  rightUpperLeg: [0.9711354, -0.0413589, 0.2290631, 0.0521104],
  rightLowerLeg: [0.9987414, -0.046795, 0.0000573, -0.0180519],
  rightFoot: [0.8533353, -0.0395598, -0.0249949, 0.5192583],
  rightToes: [0.6876436, -0.0181118, -0.062886, 0.723093],
  rightThumbMetacarpal: [0.7356165, 0.2215235, -0.315479, 0.5570177],
  rightThumbProximal: [0.8056323, 0.0697847, -0.2087298, 0.5500168],
  rightThumbDistal: [0.8788403, 0.0152322, -0.1944573, 0.435424],
  rightIndexProximal: [0.8209542, 0.1065928, 0.3432229, 0.4437006],
  rightIndexIntermediate: [0.8646541, 0.1470504, 0.3245169, 0.3541727],
  rightIndexDistal: [0.8824068, 0.1833597, 0.3078231, 0.3049303],
  rightMiddleProximal: [0.8203105, 0.058194, 0.4591768, 0.3359477],
  rightMiddleIntermediate: [0.8330091, 0.1089444, 0.4422179, 0.3141182],
  rightMiddleDistal: [0.8531467, 0.1339613, 0.4355855, 0.2538903],
  rightRingProximal: [0.8041091, -0.004053, 0.5149738, 0.296975],
  rightRingIntermediate: [0.8202394, 0.0607538, 0.500202, 0.2707661],
  rightRingDistal: [0.8362551, 0.0705599, 0.5021932, 0.2085684],
  rightLittleProximal: [0.7611382, 0.0007289, 0.6068292, 0.228968],
  rightLittleIntermediate: [0.7775412, 0.0686003, 0.598133, 0.1815503],
  rightLittleDistal: [0.776621, 0.0544852, 0.6007235, 0.1817209],
};

/** Limb bones whose bind posture is aligned to the mannequin's A-pose. */
export const LIMB_POSTURE_BONES: readonly HumanBone[] = [
  'leftUpperArm',
  'leftLowerArm',
  'rightUpperArm',
  'rightLowerArm',
  'leftUpperLeg',
  'leftLowerLeg',
  'rightUpperLeg',
  'rightLowerLeg',
] as const;

/**
 * Unit bone-direction vectors (parent head → child head) in character-root space
 * measured directly from `public/models/mannequin.glb`.
 */
export const CANONICAL_LIMB_DIR: Partial<Record<HumanBone, Vec3>> = {
  leftUpperArm: [0.6661639, -0.7457978, 0.0033657],
  leftLowerArm: [0.5111449, -0.5206319, 0.6838664],
  rightUpperArm: [-0.6661639, -0.7457978, 0.0033657],
  rightLowerArm: [-0.5111449, -0.5206319, 0.6838664],
  leftUpperLeg: [0.1042033, -0.9911479, 0.0822649],
  leftLowerLeg: [0.0934701, -0.9949687, -0.0360636],
  rightUpperLeg: [-0.1042033, -0.9911479, 0.0822649],
  rightLowerLeg: [-0.0934701, -0.9949687, -0.0360636],
};

/** Returns a fresh normalized `THREE.Quaternion` for `bone`'s canonical rest world orientation. */
export function getCanonicalRestWorldQuat(bone: HumanBone): THREE.Quaternion {
  const q = CANONICAL_REST_WORLD_QUAT[bone];
  return new THREE.Quaternion(q[0], q[1], q[2], q[3]).normalize();
}
