import * as THREE from 'three';
import type { PropAttachment, PropRefKind, Quat, Vec3 } from '../doc/types';
import { MIRROR, type HumanBone } from '../rig/humanBones';
import { PROP_LIBRARY } from './props';

const cleanZero = (n: number): number => (n === 0 ? 0 : n);

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scl = new THREE.Vector3();
const _euler = new THREE.Euler();
const _local = new THREE.Matrix4();
const _world = new THREE.Matrix4();
const _invBone = new THREE.Matrix4();

/**
 * Returns the bone-local socket `{ localPosition, localQuat }` for attaching `propKind` to `bone`.
 * Uses the prop's declared grip when targeting its preferred bone, mirrors X and quaternion
 * across the sagittal plane (`[x, -y, -z, w]`) for the opposite side, and falls back to
 * sensible anatomical defaults for any other bone.
 */
export function socketFor(
  propKind: PropRefKind,
  bone: HumanBone,
): { localPosition: Vec3; localQuat: Quat } {
  const grip = propKind !== 'custom' ? PROP_LIBRARY[propKind]?.grip : undefined;
  if (grip) {
    if (grip.preferredBone === bone) {
      return {
        localPosition: [grip.localPosition[0], grip.localPosition[1], grip.localPosition[2]],
        localQuat: [grip.localQuat[0], grip.localQuat[1], grip.localQuat[2], grip.localQuat[3]],
      };
    }
    if (MIRROR[grip.preferredBone] === bone && grip.preferredBone !== bone) {
      return {
        localPosition: [
          cleanZero(-grip.localPosition[0]),
          cleanZero(grip.localPosition[1]),
          cleanZero(grip.localPosition[2]),
        ],
        localQuat: [
          cleanZero(grip.localQuat[0]),
          cleanZero(-grip.localQuat[1]),
          cleanZero(-grip.localQuat[2]),
          cleanZero(grip.localQuat[3]),
        ],
      };
    }
  }

  if (bone === 'head') {
    return { localPosition: [0, 0.14, 0], localQuat: [0, 0, 0, 1] };
  }
  if (bone === 'leftHand' || bone === 'rightHand') {
    return { localPosition: [0, 0.06, 0.02], localQuat: [0, 0, 0, 1] };
  }
  return { localPosition: [0, 0, 0], localQuat: [0, 0, 0, 1] };
}

/**
 * Computes `boneWorldMatrix * localMatrix(localPosition, localQuat, propScale)` into `out`
 * without allocating temporary Three.js objects.
 */
export function resolveAttachedWorldMatrix(
  boneWorldMatrix: THREE.Matrix4,
  attachment: PropAttachment,
  propScale: Vec3,
  out: THREE.Matrix4 = new THREE.Matrix4(),
): THREE.Matrix4 {
  _pos.set(attachment.localPosition[0], attachment.localPosition[1], attachment.localPosition[2]);
  _quat
    .set(
      attachment.localQuat[0],
      attachment.localQuat[1],
      attachment.localQuat[2],
      attachment.localQuat[3],
    )
    .normalize();
  _scl.set(propScale[0], propScale[1], propScale[2]);
  _local.compose(_pos, _quat, _scl);
  return out.multiplyMatrices(boneWorldMatrix, _local);
}

/**
 * Converts a world-space position and XYZ Euler rotation into bone-local `{ localPosition, localQuat }`
 * relative to `boneWorldMatrix`, preserving the prop's current visual placement upon attachment.
 */
export function worldTransformToAttachment(
  boneWorldMatrix: THREE.Matrix4,
  worldPos: Vec3,
  worldRot: Vec3,
): { localPosition: Vec3; localQuat: Quat } {
  _pos.set(worldPos[0], worldPos[1], worldPos[2]);
  _euler.set(worldRot[0], worldRot[1], worldRot[2], 'XYZ');
  _quat.setFromEuler(_euler);
  _scl.set(1, 1, 1);
  _world.compose(_pos, _quat, _scl);

  _invBone.copy(boneWorldMatrix).invert();
  _local.multiplyMatrices(_invBone, _world);
  _local.decompose(_pos, _quat, _scl);
  _quat.normalize();

  return {
    localPosition: [cleanZero(_pos.x), cleanZero(_pos.y), cleanZero(_pos.z)],
    localQuat: [cleanZero(_quat.x), cleanZero(_quat.y), cleanZero(_quat.z), cleanZero(_quat.w)],
  };
}

/**
 * Extracts the current world-space `{ position, rotation }` (XYZ Euler) of an attached prop,
 * used by `detachProp` so detaching leaves the prop in the exact spot and orientation it appears.
 */
export function attachmentWorldPose(
  boneWorldMatrix: THREE.Matrix4,
  attachment: PropAttachment,
): { position: Vec3; rotation: Vec3 } {
  resolveAttachedWorldMatrix(boneWorldMatrix, attachment, [1, 1, 1], _world);
  _world.decompose(_pos, _quat, _scl);
  _quat.normalize();
  _euler.setFromQuaternion(_quat, 'XYZ');
  return {
    position: [cleanZero(_pos.x), cleanZero(_pos.y), cleanZero(_pos.z)],
    rotation: [cleanZero(_euler.x), cleanZero(_euler.y), cleanZero(_euler.z)],
  };
}
