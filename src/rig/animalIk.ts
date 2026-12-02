import * as THREE from 'three';
import type { AnimalSpecies, Quat, Vec3 } from '../doc/types';

/**
 * Reactive IK & paw-pinning engine for the four CC0 rigged animals.
 *
 * Unlike the human `ikSolver` (which works on a pure `IkRigData` snapshot), the animal engine
 * solves directly on the live `THREE.Bone` hierarchy registered by `AnimalFigure` and reads/writes
 * bone local quaternions with the `bone.quaternion = restQuat * pose` convention. Every solver is
 * NaN-safe, clamps each rotation through an optional `clamp` callback (the species' `rig.json`
 * joint limits), and only ever rotates bones — positions stay connected by construction.
 */

// ============================================================================
// Types
// ============================================================================

/** A rotational chain from the body to an effector (paw / hoof / foot / wing tip). */
export interface AnimalLimbChain {
  /** Effector bone name (the terminal bone the drag moves). */
  effector: string;
  /** Rotational bones, proximal → distal (the effector itself is not rotated for position). */
  bones: string[];
}

/** An aim handle: rotate `pivots` so `handle`'s world position tracks the target. */
export interface AnimalAimChain {
  /** The handle bone whose position tracks the pointer. */
  handle: string;
  /** Bones rotated by CCD (proximal → distal), excluding `handle`. */
  pivots: string[];
  /** When true, also aim the handle bone's local +Y at the target (head). */
  aimHandle?: boolean;
}

export interface AnimalIkConfig {
  species: AnimalSpecies;
  /** The global/root node (always `hips`); dragging it moves the whole animal. */
  root: string;
  /** Effector drag chains, keyed by effector bone name. */
  limbs: Record<string, AnimalLimbChain>;
  /** Aim drag chains, keyed by handle bone name. */
  aims: Record<string, AnimalAimChain>;
  /** Effectors that can be pinned (paws / feet / hooves). */
  pinEffectors: readonly string[];
  /** Effectors treated as "feet" for floor contact. */
  floorEffectors: readonly string[];
}

/** Minimal live-rig view the engine needs. `AnimalInstance` satisfies this structurally. */
export interface AnimalLiveRig {
  species: AnimalSpecies;
  boneByName: Record<string, THREE.Bone>;
  restQuats: Map<string, THREE.Quaternion>;
  root: THREE.Object3D;
}

/** Clamps a bone's local pose quaternion to the species' joint limits. */
export type AnimalClampBone = (bone: string, q: Quat) => Quat;

/** A pinned effector locked to a world position. */
export interface AnimalPin {
  effector: string;
  /** Locked world position. */
  position: Vec3;
  /** Optional locked world orientation (paws stay flat while re-solved). */
  rotation?: Quat;
}

// ============================================================================
// Per-species IK handle maps (bone names read from the animal-*.rig.json files)
// ============================================================================

const QUAD_PAW_LIMBS = {
  frontLeftPaw: { effector: 'frontLeftPaw', bones: ['frontLeftUpper', 'frontLeftLower'] },
  frontRightPaw: { effector: 'frontRightPaw', bones: ['frontRightUpper', 'frontRightLower'] },
  backLeftPaw: { effector: 'backLeftPaw', bones: ['backLeftUpper', 'backLeftLower'] },
  backRightPaw: { effector: 'backRightPaw', bones: ['backRightUpper', 'backRightLower'] },
} satisfies Record<string, AnimalLimbChain>;

const DOG_HORSE_FRONT_LIMBS = {
  frontLeftPaw: { effector: 'frontLeftPaw', bones: ['frontLeftShoulder', 'frontLeftUpper', 'frontLeftLower'] },
  frontRightPaw: { effector: 'frontRightPaw', bones: ['frontRightShoulder', 'frontRightUpper', 'frontRightLower'] },
  backLeftPaw: {
    effector: 'backLeftPaw',
    bones: ['backLeftHip', 'backLeftThigh', 'backLeftUpper', 'backLeftLower'],
  },
  backRightPaw: {
    effector: 'backRightPaw',
    bones: ['backRightHip', 'backRightThigh', 'backRightUpper', 'backRightLower'],
  },
} satisfies Record<string, AnimalLimbChain>;

const DOG_HORSE_FRONT_HOOF = {
  frontLeftHoof: { effector: 'frontLeftHoof', bones: ['frontLeftShoulder', 'frontLeftUpper', 'frontLeftLower'] },
  frontRightHoof: { effector: 'frontRightHoof', bones: ['frontRightShoulder', 'frontRightUpper', 'frontRightLower'] },
  backLeftHoof: {
    effector: 'backLeftHoof',
    bones: ['backLeftHip', 'backLeftThigh', 'backLeftUpper', 'backLeftLower'],
  },
  backRightHoof: {
    effector: 'backRightHoof',
    bones: ['backRightHip', 'backRightThigh', 'backRightUpper', 'backRightLower'],
  },
} satisfies Record<string, AnimalLimbChain>;

const BIRD_LIMBS = {
  leftFoot: { effector: 'leftFoot', bones: ['leftLeg', 'leftShin'] },
  rightFoot: { effector: 'rightFoot', bones: ['rightLeg', 'rightShin'] },
  leftWingTip: { effector: 'leftWingTip', bones: ['leftWingInner', 'leftWingOuter'] },
  rightWingTip: { effector: 'rightWingTip', bones: ['rightWingInner', 'rightWingOuter'] },
} satisfies Record<string, AnimalLimbChain>;

const QUAD_PAW_PINS = ['frontLeftPaw', 'frontRightPaw', 'backLeftPaw', 'backRightPaw'] as const;
const QUAD_HOOF_PINS = ['frontLeftHoof', 'frontRightHoof', 'backLeftHoof', 'backRightHoof'] as const;

export const ANIMAL_IK_CONFIGS: Record<AnimalSpecies, AnimalIkConfig> = {
  cat: {
    species: 'cat',
    root: 'hips',
    limbs: QUAD_PAW_LIMBS,
    aims: {
      head: { handle: 'head', pivots: ['spine', 'neck'], aimHandle: true },
      tailTip: { handle: 'tail4', pivots: ['tail1', 'tail2', 'tail3'] },
    },
    pinEffectors: QUAD_PAW_PINS,
    floorEffectors: QUAD_PAW_PINS,
  },
  dog: {
    species: 'dog',
    root: 'hips',
    limbs: DOG_HORSE_FRONT_LIMBS,
    aims: {
      head: { handle: 'head', pivots: ['neck1', 'neck2', 'neck3'], aimHandle: true },
      chest: { handle: 'chest', pivots: ['spine'] },
      tailTip: { handle: 'tail3', pivots: ['tail1', 'tail2'] },
    },
    pinEffectors: QUAD_PAW_PINS,
    floorEffectors: QUAD_PAW_PINS,
  },
  bird: {
    species: 'bird',
    root: 'hips',
    limbs: BIRD_LIMBS,
    aims: {
      head: { handle: 'head', pivots: ['chest', 'neck'], aimHandle: true },
      tailTip: { handle: 'tailTip', pivots: ['tail', 'tailMid'] },
    },
    pinEffectors: ['leftFoot', 'rightFoot'],
    floorEffectors: ['leftFoot', 'rightFoot'],
  },
  horse: {
    species: 'horse',
    root: 'hips',
    limbs: DOG_HORSE_FRONT_HOOF,
    aims: {
      head: { handle: 'head', pivots: ['neck1', 'neck2', 'neck3'], aimHandle: true },
      chest: { handle: 'chest', pivots: ['spine'] },
      tailTip: { handle: 'tail4', pivots: ['tail1', 'tail2', 'tail3'] },
    },
    pinEffectors: QUAD_HOOF_PINS,
    floorEffectors: QUAD_HOOF_PINS,
  },
};

export function getAnimalIkConfig(species: AnimalSpecies): AnimalIkConfig {
  return ANIMAL_IK_CONFIGS[species];
}

// ============================================================================
// Small pure helpers
// ============================================================================

const IDENTITY_Q = new THREE.Quaternion(0, 0, 0, 1);

function isFiniteVec3(v: Vec3): boolean {
  return Number.isFinite(v[0]) && Number.isFinite(v[1]) && Number.isFinite(v[2]);
}

function isFiniteQuat(q: Quat): boolean {
  return Number.isFinite(q[0]) && Number.isFinite(q[1]) && Number.isFinite(q[2]) && Number.isFinite(q[3]);
}

function normalizeQuatTuple(q: Quat): Quat {
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  if (!Number.isFinite(len) || len < 1e-12) return [0, 0, 0, 1];
  const inv = 1 / len;
  return [q[0] * inv, q[1] * inv, q[2] * inv, q[3] * inv];
}

/**
 * Sets every bone to `restQuat * pose` (or rest when absent) and refreshes world matrices. This is
 * the animal equivalent of `AnimalInstance.applyPose`, usable on any live rig (including synthetic
 * test hierarchies built from the rig manifest).
 */
export function applyAnimalPose(rig: AnimalLiveRig, pose: Partial<Record<string, Quat>>): void {
  const tmp = new THREE.Quaternion();
  for (const [name, bone] of Object.entries(rig.boneByName)) {
    const rest = rig.restQuats.get(name) ?? IDENTITY_Q;
    const pq = pose[name];
    if (pq) {
      tmp.set(pq[0], pq[1], pq[2], pq[3]).normalize();
      bone.quaternion.copy(rest).multiply(tmp);
    } else {
      bone.quaternion.copy(rest);
    }
  }
  rig.root.updateMatrixWorld(true);
}

/** Sum of segment lengths from the first chain bone's origin to the effector's origin. */
function chainReach(rig: AnimalLiveRig, bones: readonly string[], effector: string): number {
  const first = rig.boneByName[bones[0] ?? ''];
  const end = rig.boneByName[effector];
  if (!first || !end) return 0;

  const prev = new THREE.Vector3();
  const cur = new THREE.Vector3();
  first.getWorldPosition(prev);
  let reach = 0;
  for (let i = 1; i < bones.length; i++) {
    const b = rig.boneByName[bones[i]!];
    if (!b) continue;
    b.getWorldPosition(cur);
    reach += prev.distanceTo(cur);
    prev.copy(cur);
  }
  end.getWorldPosition(cur);
  reach += prev.distanceTo(cur);
  return reach;
}

/** Clamps `target` so the effector never stretches past `0.99 * reach` from the chain origin. */
function clampTargetToReach(
  rig: AnimalLiveRig,
  bones: readonly string[],
  effector: string,
  target: Vec3,
): Vec3 {
  const first = rig.boneByName[bones[0] ?? ''];
  const end = rig.boneByName[effector];
  if (!first || !end) return target;
  const reach = chainReach(rig, bones, effector);
  const maxDist = Math.max(1e-4, reach * 0.99);

  const origin = new THREE.Vector3();
  first.getWorldPosition(origin);
  const toT = new THREE.Vector3(target[0], target[1], target[2]).sub(origin);
  const dist = toT.length();
  if (dist <= maxDist) return target;
  if (dist < 1e-9) {
    // Degenerate: place the target along -Y at max reach.
    return [origin.x, origin.y - maxDist, origin.z];
  }
  const k = maxDist / dist;
  return [origin.x + toT.x * k, origin.y + toT.y * k, origin.z + toT.z * k];
}

// ============================================================================
// CCD core (operates directly on the live THREE.Bone hierarchy)
// ============================================================================

const _j = new THREE.Vector3();
const _e = new THREE.Vector3();
const _vCur = new THREE.Vector3();
const _vTgt = new THREE.Vector3();
const _qFull = new THREE.Quaternion();
const _qStep = new THREE.Quaternion();
const _jw = new THREE.Quaternion();
const _newWorld = new THREE.Quaternion();
const _parentQ = new THREE.Quaternion();
const _restQ = new THREE.Quaternion();
const _invParent = new THREE.Quaternion();
const _invRest = new THREE.Quaternion();
const _poseQ = new THREE.Quaternion();

/**
 * Rotates `bones` (distal → proximal) so `effector`'s world position tracks `target`. Each rotation
 * is converted to the bone's local pose (`rest⁻¹ · parent⁻¹ · world`), clamped, then applied.
 * Returns the changed bones' pose quats only (a patch to merge into the doc pose).
 */
function solveChainIk(
  rig: AnimalLiveRig,
  bones: readonly string[],
  effectorName: string,
  target: Vec3,
  clamp: AnimalClampBone | undefined,
  iterations: number,
  damping: number,
): Partial<Record<string, Quat>> {
  const out: Partial<Record<string, Quat>> = {};
  const effector = rig.boneByName[effectorName];
  if (!effector || bones.length === 0) return out;

  const targetV = new THREE.Vector3(target[0], target[1], target[2]);
  const id = new THREE.Quaternion(0, 0, 0, 1);

  for (let iter = 0; iter < iterations; iter++) {
    effector.getWorldPosition(_e);
    if (_e.distanceToSquared(targetV) < 1e-12) break;

    let moved = false;
    for (let i = bones.length - 1; i >= 0; i--) {
      const bone = rig.boneByName[bones[i]!];
      if (!bone) continue;

      bone.getWorldPosition(_j);
      effector.getWorldPosition(_e);
      _vCur.copy(_e).sub(_j);
      _vTgt.copy(targetV).sub(_j);
      if (_vCur.lengthSq() < 1e-12 || _vTgt.lengthSq() < 1e-12) continue;
      _vCur.normalize();
      _vTgt.normalize();
      if (_vCur.dot(_vTgt) > 1 - 1e-8) continue;

      _qFull.setFromUnitVectors(_vCur, _vTgt);
      _qStep.slerpQuaternions(id, _qFull, damping);
      bone.getWorldQuaternion(_jw);
      _newWorld.copy(_qStep).multiply(_jw).normalize();

      if (bone.parent) bone.parent.getWorldQuaternion(_parentQ);
      else _parentQ.copy(id);
      _restQ.copy(rig.restQuats.get(bone.name) ?? id);
      _invParent.copy(_parentQ).invert();
      _invRest.copy(_restQ).invert();
      _poseQ.copy(_invRest).multiply(_invParent).multiply(_newWorld).normalize();

      const raw: Quat = [_poseQ.x, _poseQ.y, _poseQ.z, _poseQ.w];
      const clamped = normalizeQuatTuple(clamp ? clamp(bone.name, raw) : raw);
      const cq = new THREE.Quaternion(clamped[0], clamped[1], clamped[2], clamped[3]).normalize();
      bone.quaternion.copy(_restQ).multiply(cq);
      out[bone.name] = [cq.x, cq.y, cq.z, cq.w];
      moved = true;
    }
    if (!moved) break;
  }

  return out;
}

/** Re-aims `effectorName`'s local +Y (its long axis) at `target`, returning the pose patch. */
function aimHandleAt(
  rig: AnimalLiveRig,
  effectorName: string,
  target: Vec3,
  clamp: AnimalClampBone | undefined,
): Partial<Record<string, Quat>> {
  const bone = rig.boneByName[effectorName];
  if (!bone) return {};

  const pos = new THREE.Vector3();
  bone.getWorldPosition(pos);
  const dir = new THREE.Vector3(target[0], target[1], target[2]).sub(pos);
  if (dir.lengthSq() < 1e-12) return {};
  dir.normalize();

  const boneWorld = new THREE.Quaternion();
  bone.getWorldQuaternion(boneWorld);
  const curFwd = new THREE.Vector3(0, 1, 0).applyQuaternion(boneWorld).normalize();
  if (curFwd.dot(dir) > 1 - 1e-8) return {};

  const qAlign = new THREE.Quaternion().setFromUnitVectors(curFwd, dir);
  const newWorld = qAlign.multiply(boneWorld).normalize();

  const id = new THREE.Quaternion(0, 0, 0, 1);
  const parentQ = new THREE.Quaternion();
  if (bone.parent) bone.parent.getWorldQuaternion(parentQ);
  else parentQ.copy(id);
  const rest = rig.restQuats.get(effectorName) ?? id;
  const poseQ = rest.clone().invert().multiply(parentQ.clone().invert()).multiply(newWorld).normalize();

  const raw: Quat = [poseQ.x, poseQ.y, poseQ.z, poseQ.w];
  const clamped = normalizeQuatTuple(clamp ? clamp(effectorName, raw) : raw);
  const cq = new THREE.Quaternion(clamped[0], clamped[1], clamped[2], clamped[3]).normalize();
  bone.quaternion.copy(rest).multiply(cq);
  return { [effectorName]: [cq.x, cq.y, cq.z, cq.w] };
}

// ============================================================================
// Public solvers
// ============================================================================

/**
 * Solves a limb effector chain (2-bone, 3-bone, or multi-bone) so the paw/foot/hoof/wing tip
 * reaches `targetWorld`, clamped to `0.99 * reach` and to the species' joint limits when `clamp`
 * is supplied. Mutates the live bones and returns the changed bones' pose quats.
 */
export function solveAnimalLimbIk(params: {
  rig: AnimalLiveRig;
  config: AnimalIkConfig;
  effector: string;
  targetWorld: Vec3;
  clamp?: AnimalClampBone;
  iterations?: number;
  damping?: number;
  preserveEndWorldQuat?: Quat;
}): Partial<Record<string, Quat>> {
  const { rig, config, effector, targetWorld, clamp } = params;
  if (!isFiniteVec3(targetWorld)) return {};
  const chain = config.limbs[effector];
  if (!chain) return {};

  const safeTarget = clampTargetToReach(rig, chain.bones, chain.effector, targetWorld);
  const out = solveChainIk(
    rig,
    chain.bones,
    chain.effector,
    safeTarget,
    clamp,
    params.iterations ?? 20,
    params.damping ?? 0.85,
  );

  if (params.preserveEndWorldQuat && isFiniteQuat(params.preserveEndWorldQuat)) {
    const bone = rig.boneByName[chain.effector];
    const rest = rig.restQuats.get(chain.effector) ?? IDENTITY_Q;
    if (bone) {
      const id = new THREE.Quaternion(0, 0, 0, 1);
      const parentQ = new THREE.Quaternion();
      if (bone.parent) bone.parent.getWorldQuaternion(parentQ);
      else parentQ.copy(id);
      const safePreserve = normalizeQuatTuple(params.preserveEndWorldQuat);
      const targetQ = new THREE.Quaternion(
        safePreserve[0],
        safePreserve[1],
        safePreserve[2],
        safePreserve[3],
      ).normalize();
      const poseQ = rest.clone().invert().multiply(parentQ.clone().invert()).multiply(targetQ).normalize();
      const raw: Quat = [poseQ.x, poseQ.y, poseQ.z, poseQ.w];
      const clamped = normalizeQuatTuple(clamp ? clamp(chain.effector, raw) : raw);
      const cq = new THREE.Quaternion(clamped[0], clamped[1], clamped[2], clamped[3]).normalize();
      bone.quaternion.copy(rest).multiply(cq);
      out[chain.effector] = [cq.x, cq.y, cq.z, cq.w];
    }
  }

  return out;
}

/**
 * Smooth aim solver: rotates the handle's pivot chain so the handle bone's world position tracks
 * `targetWorld` (head / tail tip / chest), optionally also aiming the handle's own long axis at the
 * target. Clamped per bone. Returns the changed bones' pose quats.
 */
export function solveAnimalAimDrag(params: {
  rig: AnimalLiveRig;
  config: AnimalIkConfig;
  handle: string;
  targetWorld: Vec3;
  clamp?: AnimalClampBone;
  iterations?: number;
  damping?: number;
}): Partial<Record<string, Quat>> {
  const { rig, config, handle, targetWorld, clamp } = params;
  if (!isFiniteVec3(targetWorld)) return {};
  const aim = config.aims[handle];
  if (!aim) return {};

  const out = solveChainIk(
    rig,
    aim.pivots,
    aim.handle,
    targetWorld,
    clamp,
    params.iterations ?? 16,
    params.damping ?? 0.8,
  );
  if (aim.aimHandle) {
    Object.assign(out, aimHandleAt(rig, aim.handle, targetWorld, clamp));
  }
  return out;
}

/**
 * Moves the animal (its doc `position`) so `hips` follows `hipsWorldTarget`, re-solving every
 * pinned paw/foot back to its locked world position (they bend organically like a crouch). When
 * `groundContact` is on, unpinned paws never clip below `y = 0` and legs never stretch past
 * `0.99 * reach`. Returns the changed bones' pose patch plus the new doc position.
 */
export function solveAnimalRootDrag(params: {
  rig: AnimalLiveRig;
  config: AnimalIkConfig;
  position: Vec3;
  hipsWorldTarget: Vec3;
  pins: readonly AnimalPin[];
  groundContact?: boolean;
  clamp?: AnimalClampBone;
}): { pose: Partial<Record<string, Quat>>; position: Vec3 } {
  const { rig, config, position, hipsWorldTarget, pins, groundContact = false, clamp } = params;
  if (!isFiniteVec3(hipsWorldTarget) || !isFiniteVec3(position)) return { pose: {}, position };

  const hips = rig.boneByName[config.root];
  const hipsWorld = new THREE.Vector3();
  if (!hips) return { pose: {}, position };
  hips.getWorldPosition(hipsWorld);

  const delta = new THREE.Vector3(
    hipsWorldTarget[0] - hipsWorld.x,
    hipsWorldTarget[1] - hipsWorld.y,
    hipsWorldTarget[2] - hipsWorld.z,
  );
  let dy = delta.y;

  // Floor contact: only *unpinned* feet sink when the animal lowers, so clamp `dy` so the lowest
  // of them rests at y >= 0.
  if (groundContact) {
    const pinnedSet = new Set(pins.map((p) => p.effector));
    let minY = Infinity;
    for (const f of config.floorEffectors) {
      if (pinnedSet.has(f)) continue;
      const b = rig.boneByName[f];
      if (!b) continue;
      const p = b.getWorldPosition(_j);
      minY = Math.min(minY, p.y);
    }
    if (Number.isFinite(minY)) {
      const after = minY + dy;
      if (after < 0) dy += 0 - after;
    }
  }

  // Reach clamp: for each pinned paw, the translated proximal joint must stay within `0.99 * reach`
  // of the locked paw so legs never stretch (or disconnect) when the hips move up or down.
  let minDy = -Infinity;
  let maxDy = Infinity;
  for (const pin of pins) {
    const chain = config.limbs[pin.effector];
    if (!chain) continue;
    const proximal = rig.boneByName[chain.bones[0] ?? ''];
    if (!proximal) continue;
    const p0 = proximal.getWorldPosition(_e);
    const reach = chainReach(rig, chain.bones, chain.effector);
    const maxReach = Math.max(1e-4, reach * 0.99);
    const ax = p0.x + delta.x - pin.position[0];
    const az = p0.z + delta.z - pin.position[2];
    const ay0 = p0.y - pin.position[1];
    const r2 = maxReach * maxReach - ax * ax - az * az;
    if (r2 > 0) {
      const rootR = Math.sqrt(r2);
      minDy = Math.max(minDy, -rootR - ay0);
      maxDy = Math.min(maxDy, rootR - ay0);
    }
  }
  if (minDy <= maxDy) {
    if (dy < minDy) dy = minDy;
    if (dy > maxDy) dy = maxDy;
  } else if (Number.isFinite(minDy) && Number.isFinite(maxDy)) {
    dy = (minDy + maxDy) * 0.5;
  }

  const effectiveDelta: Vec3 = [delta.x, dy, delta.z];
  const nextPosition: Vec3 = [position[0] + effectiveDelta[0], position[1] + effectiveDelta[1], position[2] + effectiveDelta[2]];

  // Re-solve pinned paws in the *current* (untranslated) space, targeting `pin − delta`; once the
  // whole animal translates by `delta` they land back on their locked world position.
  const pose: Partial<Record<string, Quat>> = {};
  for (const pin of pins) {
    const chain = config.limbs[pin.effector];
    if (!chain) continue;
    const target: Vec3 = [
      pin.position[0] - effectiveDelta[0],
      pin.position[1] - effectiveDelta[1],
      pin.position[2] - effectiveDelta[2],
    ];
    Object.assign(
      pose,
      solveAnimalLimbIk({
        rig,
        config,
        effector: pin.effector,
        targetWorld: target,
        clamp,
        preserveEndWorldQuat: pin.rotation,
      }),
    );
  }

  return { pose, position: nextPosition };
}

/**
 * Keeps the lowest paw/foot resting at `y >= 0` by lifting the animal's `position`, re-solving any
 * pinned feet back to their locked world position. Returns the pose patch plus the new position.
 */
export function enforceAnimalFloorContact(params: {
  rig: AnimalLiveRig;
  config: AnimalIkConfig;
  position: Vec3;
  pins?: readonly AnimalPin[];
  clamp?: AnimalClampBone;
}): { pose: Partial<Record<string, Quat>>; position: Vec3 } {
  const { rig, config, position, clamp } = params;
  const pins = params.pins ?? [];

  const pose: Partial<Record<string, Quat>> = {};
  let totalLift = 0;

  for (let iter = 0; iter < 3; iter++) {
    let minY = Infinity;
    for (const f of config.floorEffectors) {
      const b = rig.boneByName[f];
      if (!b) continue;
      const p = b.getWorldPosition(_j);
      minY = Math.min(minY, p.y);
    }
    if (!Number.isFinite(minY)) break;
    const effective = minY + totalLift;
    if (effective >= -1e-4) break;
    totalLift += 0 - effective;

    for (const pin of pins) {
      const chain = config.limbs[pin.effector];
      if (!chain) continue;
      const target: Vec3 = [pin.position[0], pin.position[1] - totalLift, pin.position[2]];
      Object.assign(
        pose,
        solveAnimalLimbIk({
          rig,
          config,
          effector: pin.effector,
          targetWorld: target,
          clamp,
          preserveEndWorldQuat: pin.rotation,
        }),
      );
    }
  }

  return { pose, position: [position[0], position[1] + totalLift, position[2]] };
}
