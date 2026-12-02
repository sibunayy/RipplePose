import * as THREE from 'three';
import { getCharacterRig, type CharacterRig } from '../character/Mannequin';
import type { CharacterObject, LimbId, PinEffector, PinTarget, Quat, Vec3 } from '../doc/types';
import { characterIn } from '../doc/types';
import type { HitTarget } from '../input/gestureArbiter';
import { getCanonicalRestWorldQuat } from '../rig/canonicalRest';
import { HUMAN_BONES, HUMAN_PARENT, type HumanBone } from '../rig/humanBones';
import type { BoneRetargetEntry, SkeletonRetarget } from '../rig/skeletonRetarget';
import {
  EFFECTOR_TO_LIMB,
  IK_LIMB_CHAINS,
  computeDefaultPole,
  evaluateRigFk,
  solveHipsWithPins,
  solveSpineIk,
  solveTwoBoneIk,
  type ActivePin,
  type IkBoneRest,
  type IkLimb,
  type IkRigData,
} from '../rig/ikSolver';
import { clampBoneRotation } from '../rig/jointLimits';
import { useScene, type Selection } from '../store/sceneStore';
import { DRAG_GATE_PX } from './gizmoMath';

export const IK_EFFECTORS = ['leftHand', 'rightHand', 'leftFoot', 'rightFoot', 'hips', 'head', 'chest'] as const;
export type IkHandleEffector = (typeof IK_EFFECTORS)[number];

export interface IkHandleScreenPoint {
  effector: IkHandleEffector;
  x: number;
  y: number;
  depth: number;
  pinned: boolean;
}

export interface PoleScreenPoint {
  limb: IkLimb;
  x: number;
  y: number;
  depth: number;
  anchorX: number;
  anchorY: number;
  anchorDepth: number;
}

export type IkUiTarget = Extract<HitTarget, { kind: 'ikHandle' | 'poleHandle' }>;

const HUMAN_BONE_SET = new Set<string>(HUMAN_BONES);

/** Pointer feedback shared by the input controller (writer) and JointHandles (reader). */
export const ikUi: { hover: IkUiTarget | null; active: IkUiTarget | null } = { hover: null, active: null };

const tmpWorld = new THREE.Vector3();
const tmpView = new THREE.Vector3();
const tmpPos = new THREE.Vector3();
const tmpScale = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpCharQuat = new THREE.Quaternion();
const tmpEuler = new THREE.Euler();
const tmpMat = new THREE.Matrix4();
const tmpCharMatInv = new THREE.Matrix4();
const tmpDelta = new THREE.Vector3();

function isPinEffector(e: IkHandleEffector): e is PinEffector {
  return e === 'leftHand' || e === 'rightHand' || e === 'leftFoot' || e === 'rightFoot';
}

export function limbForBone(bone: HumanBone): IkLimb | null {
  switch (bone) {
    case 'leftUpperArm':
    case 'leftLowerArm':
    case 'leftHand':
      return 'leftArm';
    case 'rightUpperArm':
    case 'rightLowerArm':
    case 'rightHand':
      return 'rightArm';
    case 'leftUpperLeg':
    case 'leftLowerLeg':
    case 'leftFoot':
      return 'leftLeg';
    case 'rightUpperLeg':
    case 'rightLowerLeg':
    case 'rightFoot':
      return 'rightLeg';
    default:
      return null;
  }
}

/** World matrix of the character's root group, from the doc transform (used when nothing is mounted). */
function getCharMatrixWorld(rig: CharacterRig, obj: CharacterObject, out: THREE.Matrix4): THREE.Matrix4 {
  if (rig.root.parent) {
    rig.root.parent.updateWorldMatrix(true, false);
    return out.copy(rig.root.parent.matrixWorld);
  }
  tmpPos.set(obj.position[0], obj.position[1], obj.position[2]);
  tmpEuler.set(obj.rotation[0], obj.rotation[1], obj.rotation[2], 'XYZ');
  tmpCharQuat.setFromEuler(tmpEuler);
  tmpScale.set(obj.scale[0], obj.scale[1], obj.scale[2]);
  return out.compose(tmpPos, tmpCharQuat, tmpScale);
}

function buildRetargetedIkRigData(
  rig: CharacterRig,
  retarget: SkeletonRetarget,
  obj: CharacterObject,
): IkRigData {
  const scale = rig.rootScale || 1;
  const entryByNode = new Map<THREE.Object3D, BoneRetargetEntry>();
  for (const entry of Object.values(retarget.entries) as (BoneRetargetEntry | undefined)[]) {
    if (entry) entryByNode.set(entry.node, entry);
  }

  const hipsBone = rig.boneByHuman.hips;
  const hasRootOffset =
    obj.poseRootOffset[0] !== 0 || obj.poseRootOffset[1] !== 0 || obj.poseRootOffset[2] !== 0;

  const alignedWorldPos: Partial<Record<HumanBone, THREE.Vector3>> = {};
  const rootPos = new THREE.Vector3(0, 0, 0);
  const rootQuat = new THREE.Quaternion(0, 0, 0, 1);
  const rootScl = new THREE.Vector3(scale, scale, scale);

  const visit = (
    node: THREE.Object3D,
    pPos: THREE.Vector3,
    pQuat: THREE.Quaternion,
    pScale: THREE.Vector3,
  ) => {
    for (const child of node.children) {
      const localPos = child.position.clone();
      if (child === hipsBone && hasRootOffset) {
        const invParentQuat = pQuat.clone().invert();
        const delta = new THREE.Vector3(
          obj.poseRootOffset[0] / (pScale.x || 1),
          obj.poseRootOffset[1] / (pScale.y || 1),
          obj.poseRootOffset[2] / (pScale.z || 1),
        ).applyQuaternion(invParentQuat);
        localPos.sub(delta);
      }

      const scaledLocal = localPos.multiply(pScale).applyQuaternion(pQuat);
      const cPos = pPos.clone().add(scaledLocal);

      const entry = entryByNode.get(child);
      const localQuat = (child as THREE.Bone).isBone
        ? (entry?.alignedRestLocal ?? retarget.unmappedRestLocal.get(child as THREE.Bone) ?? child.quaternion)
        : child.quaternion;
      const cQuat = pQuat.clone().multiply(localQuat).normalize();
      const cScale = pScale.clone().multiply(child.scale);

      if (entry) {
        alignedWorldPos[entry.bone] = cPos;
      }

      visit(child, cPos, cQuat, cScale);
    }
  };

  visit(retarget.rootRef, rootPos, rootQuat, rootScl);

  const bones: Partial<Record<HumanBone, IkBoneRest>> = {};
  for (const bone of HUMAN_BONES) {
    const pos = alignedWorldPos[bone];
    if (!pos) continue;

    let parentHuman: HumanBone | null = HUMAN_PARENT[bone];
    while (parentHuman !== null && !alignedWorldPos[parentHuman]) {
      parentHuman = HUMAN_PARENT[parentHuman];
    }

    const M_b = getCanonicalRestWorldQuat(bone);
    if (parentHuman === null) {
      bones[bone] = {
        parent: null,
        restPosition: [pos.x, pos.y, pos.z],
        restQuat: [M_b.x, M_b.y, M_b.z, M_b.w],
      };
    } else {
      const parentPos = alignedWorldPos[parentHuman]!;
      const M_parentInv = getCanonicalRestWorldQuat(parentHuman).invert();
      const restLocal = M_parentInv.clone().multiply(M_b).normalize();
      const relPos = pos.clone().sub(parentPos).applyQuaternion(M_parentInv);
      bones[bone] = {
        parent: parentHuman,
        restPosition: [relPos.x, relPos.y, relPos.z],
        restQuat: [restLocal.x, restLocal.y, restLocal.z, restLocal.w],
      };
    }
  }

  return {
    bones,
    rootScale: rig.rootScale,
    footSoleOffset: rig.footSoleOffset,
  };
}

/**
 * Builds an `IkRigData` snapshot in character-root space from the live mounted mannequin rig,
 * reading each bone's rebound local position (with `poseRootOffset` backed out of `hips`) and
 * bind `restQuat` so `evaluateRigFk` matches live `Mannequin` bone world positions accurately.
 */
export function buildIkRigData(objectId: string): IkRigData | null {
  const rig = getCharacterRig(objectId);
  const obj = characterIn(useScene.getState().doc, objectId);
  if (!rig || !obj) return null;

  if (rig.retarget) {
    return buildRetargetedIkRigData(rig, rig.retarget, obj);
  }
  if (!rig.bind) return null;

  const charRoot = rig.root.parent ?? rig.root;
  charRoot.updateWorldMatrix(true, true);
  const hasGroupParent = Boolean(rig.root.parent);
  getCharMatrixWorld(rig, obj, tmpMat);
  tmpCharMatInv.copy(tmpMat).invert();

  const bones: Partial<Record<HumanBone, IkBoneRest>> = {};
  const scale = rig.rootScale || 1;
  const invScale = 1 / scale;

  for (const bone of HUMAN_BONES) {
    const boneObj = rig.boneByHuman[bone];
    if (!boneObj) continue;
    const restQ = rig.bind.restQuats.get(boneObj);
    if (!restQ) continue;

    let parentHuman: HumanBone | null = HUMAN_PARENT[bone];
    while (parentHuman !== null && !rig.boneByHuman[parentHuman]) {
      parentHuman = HUMAN_PARENT[parentHuman];
    }

    if (parentHuman === null) {
      const localPos = boneObj.position.clone();
      if (
        bone === 'hips' &&
        (obj.poseRootOffset[0] !== 0 || obj.poseRootOffset[1] !== 0 || obj.poseRootOffset[2] !== 0)
      ) {
        const toLocal = rig.bind.toParentLocal.get(boneObj);
        if (toLocal) {
          tmpDelta
            .set(obj.poseRootOffset[0] * invScale, obj.poseRootOffset[1] * invScale, obj.poseRootOffset[2] * invScale)
            .applyMatrix3(toLocal);
          localPos.sub(tmpDelta);
        }
      }

      if (boneObj.parent) {
        const mParentToChar = new THREE.Matrix4().multiplyMatrices(
          hasGroupParent ? tmpCharMatInv : rig.root.matrixWorld.clone().invert(),
          boneObj.parent.matrixWorld,
        );
        localPos.applyMatrix4(mParentToChar);
        if (!hasGroupParent) localPos.multiplyScalar(scale);
        mParentToChar.decompose(tmpPos, tmpQuat, tmpScale);
        tmpQuat.multiply(restQ).normalize();
      } else {
        localPos.multiplyScalar(scale);
        tmpQuat.copy(restQ).normalize();
      }

      bones[bone] = {
        parent: null,
        restPosition: [localPos.x, localPos.y, localPos.z],
        restQuat: [tmpQuat.x, tmpQuat.y, tmpQuat.z, tmpQuat.w],
      };
    } else {
      const parentObj = rig.boneByHuman[parentHuman]!;
      if (boneObj.parent === parentObj) {
        bones[bone] = {
          parent: parentHuman,
          restPosition: [boneObj.position.x * scale, boneObj.position.y * scale, boneObj.position.z * scale],
          restQuat: [restQ.x, restQ.y, restQ.z, restQ.w],
        };
      } else {
        const mParentToBoneParent = new THREE.Matrix4().multiplyMatrices(
          parentObj.matrixWorld.clone().invert(),
          boneObj.parent ? boneObj.parent.matrixWorld : rig.root.matrixWorld,
        );
        const localPos = boneObj.position.clone().applyMatrix4(mParentToBoneParent).multiplyScalar(scale);
        mParentToBoneParent.decompose(tmpPos, tmpQuat, tmpScale);
        tmpQuat.multiply(restQ).normalize();
        bones[bone] = {
          parent: parentHuman,
          restPosition: [localPos.x, localPos.y, localPos.z],
          restQuat: [tmpQuat.x, tmpQuat.y, tmpQuat.z, tmpQuat.w],
        };
      }
    }
  }

  return {
    bones,
    rootScale: rig.rootScale,
    footSoleOffset: rig.footSoleOffset,
  };
}

function projectWorld(
  worldPos: THREE.Vector3,
  camera: THREE.Camera,
  size: { width: number; height: number },
): { x: number; y: number; depth: number } {
  tmpView.copy(worldPos).applyMatrix4(camera.matrixWorldInverse);
  tmpWorld.copy(worldPos).project(camera);
  return {
    x: ((tmpWorld.x + 1) / 2) * size.width,
    y: ((1 - tmpWorld.y) / 2) * size.height,
    depth: -tmpView.z,
  };
}

/** Projects the 7 IK effectors for `objectId` to canvas CSS px + depth + pinned status. */
export function getIkHandleScreenPoints(
  objectId: string,
  camera: THREE.Camera,
  size: { width: number; height: number },
  out: IkHandleScreenPoint[] = [],
): IkHandleScreenPoint[] {
  const rig = getCharacterRig(objectId);
  const obj = characterIn(useScene.getState().doc, objectId);
  if (!rig || !obj) {
    out.length = 0;
    return out;
  }
  camera.updateMatrixWorld();
  let i = 0;
  for (const effector of IK_EFFECTORS) {
    const bone = rig.boneByHuman[effector];
    if (!bone) continue;
    bone.getWorldPosition(tmpPos);
    const proj = projectWorld(tmpPos, camera, size);
    const p = out[i] ?? (out[i] = { effector, x: 0, y: 0, depth: 0, pinned: false });
    p.effector = effector;
    p.x = proj.x;
    p.y = proj.y;
    p.depth = proj.depth;
    p.pinned = isPinEffector(effector) ? Boolean(obj.pins[effector]?.pinned) : false;
    i++;
  }
  out.length = i;
  return out;
}

/**
 * When `poseMode === 'ik'` and `selection` belongs to a limb (`Upper*`, `Lower*`, `Hand`/`Foot`),
 * computes the active limb's pole target and elbow/knee anchor projected to canvas CSS px.
 */
export function getActivePoleScreenPoint(
  objectId: string,
  selection: Selection,
  camera: THREE.Camera,
  size: { width: number; height: number },
): PoleScreenPoint | null {
  if (useScene.getState().poseMode !== 'ik') return null;
  if (!selection || selection.objectId !== objectId) return null;
  const obj = characterIn(useScene.getState().doc, objectId);
  if (!obj || !HUMAN_BONE_SET.has(selection.bone)) return null;
  const limb = limbForBone(selection.bone as HumanBone);
  if (!limb) return null;

  const rig = getCharacterRig(objectId);
  if (!rig) return null;

  const anchorBone = rig.boneByHuman[IK_LIMB_CHAINS[limb].lower];
  if (!anchorBone) return null;

  let poleChar = obj.ikPoles[limb];
  if (!poleChar) {
    const ikRig = buildIkRigData(objectId);
    if (!ikRig) return null;
    poleChar = computeDefaultPole(ikRig, obj.pose, limb, obj.poseRootOffset);
  }

  camera.updateMatrixWorld();
  getCharMatrixWorld(rig, obj, tmpMat);
  const poleWorld = new THREE.Vector3(poleChar[0], poleChar[1], poleChar[2]).applyMatrix4(tmpMat);
  const poleProj = projectWorld(poleWorld, camera, size);

  anchorBone.getWorldPosition(tmpPos);
  const anchorProj = projectWorld(tmpPos, camera, size);

  return {
    limb,
    x: poleProj.x,
    y: poleProj.y,
    depth: poleProj.depth,
    anchorX: anchorProj.x,
    anchorY: anchorProj.y,
    anchorDepth: anchorProj.depth,
  };
}

/**
 * Toggles `char.pins[effector]` inside a single `edit` transaction. When turning ON, captures the
 * effector's current character-root position and orientation so pinned feet stay flat and hands stay put.
 */
export function togglePinEffector(objectId: string, effector: PinEffector): void {
  const rig = getCharacterRig(objectId);
  const obj = characterIn(useScene.getState().doc, objectId);
  if (!obj) return;

  const currentlyPinned = Boolean(obj.pins[effector]?.pinned);
  if (currentlyPinned) {
    useScene.getState().edit((doc) => {
      const o = characterIn(doc, objectId);
      if (o) delete o.pins[effector];
    });
    return;
  }

  let position: Vec3 | null = null;
  let rotation: Quat | undefined;

  if (rig) {
    const bone = rig.boneByHuman[effector];
    if (bone) {
      getCharMatrixWorld(rig, obj, tmpMat);
      tmpCharMatInv.copy(tmpMat).invert();
      tmpMat.decompose(tmpPos, tmpCharQuat, tmpScale);

      bone.getWorldPosition(tmpWorld);
      tmpWorld.applyMatrix4(tmpCharMatInv);
      position = [tmpWorld.x, tmpWorld.y, tmpWorld.z];

      bone.getWorldQuaternion(tmpQuat);
      tmpCharQuat.invert().multiply(tmpQuat).normalize();
      const retargetEntry = rig.retarget?.entries[effector];
      if (retargetEntry) {
        tmpCharQuat.multiply(retargetEntry.basisConvInv).normalize();
      }
      rotation = [tmpCharQuat.x, tmpCharQuat.y, tmpCharQuat.z, tmpCharQuat.w];
    }
  }

  if (!position) {
    const ikRig = buildIkRigData(objectId);
    if (!ikRig) return;
    const fk = evaluateRigFk(ikRig, obj.pose, obj.poseRootOffset);
    const p = fk.worldPos[effector];
    if (!p) return;
    position = [...p];
    const q = fk.worldQuat[effector];
    if (q) rotation = [...q];
  }

  useScene.getState().edit((doc) => {
    const o = characterIn(doc, objectId);
    if (!o) return;
    o.pins[effector] = {
      position,
      ...(rotation ? { rotation } : {}),
      pinned: true,
    };
  });
}

function clonePins(pins: CharacterObject['pins']): Partial<Record<PinEffector, PinTarget>> {
  const out: Partial<Record<PinEffector, PinTarget>> = {};
  for (const [k, v] of Object.entries(pins) as [PinEffector, PinTarget | undefined][]) {
    if (!v) continue;
    out[k] = {
      position: [v.position[0], v.position[1], v.position[2]],
      ...(v.rotation ? { rotation: [v.rotation[0], v.rotation[1], v.rotation[2], v.rotation[3]] } : {}),
      pinned: v.pinned,
    };
  }
  return out;
}

function collectActivePins(
  pins: Partial<Record<PinEffector, PinTarget>>,
  ikPoles: Partial<Record<LimbId, Vec3>>,
): ActivePin[] {
  const out: ActivePin[] = [];
  for (const eff of ['leftHand', 'rightHand', 'leftFoot', 'rightFoot'] as const) {
    const p = pins[eff];
    if (!p?.pinned) continue;
    const pole = ikPoles[EFFECTOR_TO_LIMB[eff]];
    out.push({
      effector: eff,
      position: [...p.position],
      rotation: p.rotation ? [...p.rotation] : undefined,
      polePos: pole ? [...pole] : undefined,
    });
  }
  return out;
}

function clampCustomLimbTarget(
  rig: CharacterRig,
  charMatrixWorldInv: THREE.Matrix4,
  ikRig: IkRigData,
  pose: Partial<Record<HumanBone, Quat>>,
  rootOffset: Vec3,
  limb: IkLimb,
  targetPos: Vec3,
): Vec3 {
  if (!rig.retarget) return targetPos;
  const chain = IK_LIMB_CHAINS[limb];
  const upperBone = rig.boneByHuman[chain.upper];
  const lowerBone = rig.boneByHuman[chain.lower];
  const endBone = rig.boneByHuman[chain.end];
  if (!upperBone || !lowerBone || !endBone) return targetPos;

  const pUpper = new THREE.Vector3();
  const pLower = new THREE.Vector3();
  const pEnd = new THREE.Vector3();
  upperBone.getWorldPosition(pUpper).applyMatrix4(charMatrixWorldInv);
  lowerBone.getWorldPosition(pLower).applyMatrix4(charMatrixWorldInv);
  endBone.getWorldPosition(pEnd).applyMatrix4(charMatrixWorldInv);

  const l1 = pUpper.distanceTo(pLower);
  const l2 = pLower.distanceTo(pEnd);
  const total = l1 + l2;
  if (total < 1e-6) return targetPos;

  const fk = evaluateRigFk(ikRig, pose, rootOffset);
  const fkUpper = fk.worldPos[chain.upper];
  const anchor = fkUpper ? new THREE.Vector3(fkUpper[0], fkUpper[1], fkUpper[2]) : pUpper;

  const minReach = Math.min(0.992 * total, Math.max(Math.abs(l1 - l2) + 0.002, 0.15 * total));
  const maxReach = Math.max(minReach, 0.992 * total);

  const toTarget = new THREE.Vector3(targetPos[0], targetPos[1], targetPos[2]).sub(anchor);
  const dist = toTarget.length();
  if (dist < 1e-6) {
    const dir = pEnd.clone().sub(pUpper);
    if (dir.lengthSq() < 1e-10) dir.set(0, -1, 0);
    else dir.normalize();
    const clamped = anchor.clone().addScaledVector(dir, minReach);
    return [clamped.x, clamped.y, clamped.z];
  }

  if (dist < minReach || dist > maxReach) {
    const clampedDist = Math.min(maxReach, Math.max(minReach, dist));
    const clamped = anchor.clone().addScaledVector(toTarget.divideScalar(dist), clampedDist);
    return [clamped.x, clamped.y, clamped.z];
  }

  return targetPos;
}

export interface IkDragSession {
  move(px: [number, number]): void;
  label: string;
}

/**
 * Starts an IK handle or pole handle drag. Intersects the pointer ray with a camera-parallel plane
 * through the handle's starting world position and solves from the drag-start snapshot so there is
 * zero drift and a single undo entry per drag.
 */
export function beginIkHandleDrag(
  objectId: string,
  target: Extract<HitTarget, { kind: 'ikHandle' | 'poleHandle' }>,
  startPx: [number, number],
  camera: THREE.Camera,
  size: { width: number; height: number },
): IkDragSession | null {
  if (size.width <= 0 || size.height <= 0) return null;
  const rig = getCharacterRig(objectId);
  const ikRig = buildIkRigData(objectId);
  const obj = characterIn(useScene.getState().doc, objectId);
  if (!rig || !ikRig || !obj) return null;

  const startPose: Partial<Record<HumanBone, Quat>> = {};
  for (const [b, q] of Object.entries(obj.pose) as [HumanBone, Quat | undefined][]) {
    if (q) startPose[b] = [q[0], q[1], q[2], q[3]];
  }
  const startRootOffset: Vec3 = [obj.poseRootOffset[0], obj.poseRootOffset[1], obj.poseRootOffset[2]];
  const startPins = clonePins(obj.pins);
  const startIkPoles: Partial<Record<LimbId, Vec3>> = {};
  for (const [l, v] of Object.entries(obj.ikPoles) as [LimbId, Vec3 | undefined][]) {
    if (v) startIkPoles[l] = [v[0], v[1], v[2]];
  }

  const charMatrixWorld = getCharMatrixWorld(rig, obj, new THREE.Matrix4()).clone();
  const charMatrixWorldInv = charMatrixWorld.clone().invert();

  const startWorldPos = new THREE.Vector3();
  let startHipsCharPos: Vec3 = [0, 0, 0];
  let startEndCharPos: Vec3 = [0, 0, 0];

  if (target.kind === 'ikHandle') {
    const bone = rig.boneByHuman[target.effector];
    if (!bone) return null;
    bone.getWorldPosition(startWorldPos);
    if (target.effector === 'hips') {
      const p = startWorldPos.clone().applyMatrix4(charMatrixWorldInv);
      startHipsCharPos = [p.x, p.y, p.z];
    }
  } else {
    const poleChar =
      startIkPoles[target.limb] ?? computeDefaultPole(ikRig, startPose, target.limb, startRootOffset);
    startWorldPos.set(poleChar[0], poleChar[1], poleChar[2]).applyMatrix4(charMatrixWorld);
    const fk0 = evaluateRigFk(ikRig, startPose, startRootOffset);
    const endPos = fk0.worldPos[IK_LIMB_CHAINS[target.limb].end];
    if (!endPos) return null;
    startEndCharPos = [...endPos];
  }

  camera.updateMatrixWorld();
  const planeNormal = camera.getWorldDirection(new THREE.Vector3());
  const dragPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(planeNormal, startWorldPos);

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const rayToPlane = (px: [number, number], out: THREE.Vector3): boolean => {
    ndc.set((px[0] / size.width) * 2 - 1, 1 - (px[1] / size.height) * 2);
    raycaster.setFromCamera(ndc, camera);
    return raycaster.ray.intersectPlane(dragPlane, out) !== null;
  };

  const startHitWorld = new THREE.Vector3();
  if (!rayToPlane(startPx, startHitWorld)) startHitWorld.copy(startWorldPos);

  const curHitWorld = new THREE.Vector3();
  const targetWorld = new THREE.Vector3();
  const targetChar = new THREE.Vector3();
  let open = false;

  const label =
    target.kind === 'poleHandle' ? `Adjust ${target.limb} pole` : `Move ${target.effector}`;

  return {
    label,
    move(px) {
      if (!open) {
        if (Math.hypot(px[0] - startPx[0], px[1] - startPx[1]) <= DRAG_GATE_PX) return;
        open = true;
      }
      if (!rayToPlane(px, curHitWorld)) return;
      targetWorld.copy(startWorldPos).add(curHitWorld).sub(startHitWorld);
      targetChar.copy(targetWorld).applyMatrix4(charMatrixWorldInv);
      const targetPos: Vec3 = [targetChar.x, targetChar.y, targetChar.z];

      const { jointLimits, groundContact } = useScene.getState().doc.posing;
      const clampBone = jointLimits || rig.retarget ? clampBoneRotation : undefined;

      if (target.kind === 'poleHandle') {
        const limb = target.limb;
        const chain = IK_LIMB_CHAINS[limb];
        const pin = startPins[chain.effector];
        const nextPose = solveTwoBoneIk({
          rig: ikRig,
          pose: startPose,
          rootOffset: startRootOffset,
          limb,
          targetPos: startEndCharPos,
          polePos: targetPos,
          preserveEndWorldQuat: pin?.pinned ? pin.rotation : undefined,
          clampBone,
        });
        useScene.getState().edit((doc) => {
          const o = characterIn(doc, objectId);
          if (!o) return;
          o.ikPoles[limb] = targetPos;
          o.pose = nextPose;
        });
        return;
      }

      const effector = target.effector;
      if (isPinEffector(effector)) {
        const limb = EFFECTOR_TO_LIMB[effector];
        if (groundContact && (effector === 'leftFoot' || effector === 'rightFoot')) {
          targetPos[1] = Math.max(ikRig.footSoleOffset, targetPos[1]);
        }
        const safeTarget = clampCustomLimbTarget(
          rig,
          charMatrixWorldInv,
          ikRig,
          startPose,
          startRootOffset,
          limb,
          targetPos,
        );
        const pin = startPins[effector];
        const nextPose = solveTwoBoneIk({
          rig: ikRig,
          pose: startPose,
          rootOffset: startRootOffset,
          limb,
          targetPos: safeTarget,
          polePos: startIkPoles[limb],
          preserveEndWorldQuat: pin?.pinned ? pin.rotation : undefined,
          clampBone,
        });
        useScene.getState().edit((doc) => {
          const o = characterIn(doc, objectId);
          if (!o) return;
          o.pose = nextPose;
          if (pin?.pinned && o.pins[effector]) {
            o.pins[effector]!.position = safeTarget;
          }
        });
        return;
      }

      if (effector === 'hips') {
        const newRootOffset: Vec3 = [
          startRootOffset[0] + (targetPos[0] - startHipsCharPos[0]),
          startRootOffset[1] + (targetPos[1] - startHipsCharPos[1]),
          startRootOffset[2] + (targetPos[2] - startHipsCharPos[2]),
        ];
        const pins = collectActivePins(startPins, startIkPoles);
        const res = solveHipsWithPins({
          rig: ikRig,
          pose: startPose,
          rootOffset: startRootOffset,
          newRootOffset,
          pins,
          groundContact,
          clampBone,
        });
        useScene.getState().edit((doc) => {
          const o = characterIn(doc, objectId);
          if (!o) return;
          o.pose = res.pose;
          o.poseRootOffset = res.rootOffset;
        });
        return;
      }

      // head / chest -> spine IK + re-solve any pinned hands so they stay put when leaning.
      let nextPose = solveSpineIk({
        rig: ikRig,
        pose: startPose,
        rootOffset: startRootOffset,
        targetBone: effector,
        targetPos,
        clampBone,
      });
      for (const hand of ['leftHand', 'rightHand'] as const) {
        const pin = startPins[hand];
        if (!pin?.pinned) continue;
        const limb = EFFECTOR_TO_LIMB[hand];
        const safePinTarget = clampCustomLimbTarget(
          rig,
          charMatrixWorldInv,
          ikRig,
          nextPose,
          startRootOffset,
          limb,
          pin.position,
        );
        nextPose = solveTwoBoneIk({
          rig: ikRig,
          pose: nextPose,
          rootOffset: startRootOffset,
          limb,
          targetPos: safePinTarget,
          polePos: startIkPoles[limb],
          preserveEndWorldQuat: pin.rotation,
          clampBone,
        });
      }
      useScene.getState().edit((doc) => {
        const o = characterIn(doc, objectId);
        if (!o) return;
        o.pose = nextPose;
      });
    },
  };
}
