import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { create } from 'zustand';
import { isEffectivelyHidden, worldMatrix } from '../doc/objectOps';
import type { AnimalSpecies, Quat, Vec3 } from '../doc/types';
import {
  applyAnimalPose,
  getAnimalIkConfig,
  solveAnimalAimDrag,
  solveAnimalLimbIk,
  solveAnimalRootDrag,
  type AnimalLiveRig,
  type AnimalPin,
} from '../rig/animalIk';
import { ANIMAL_RIGS, clampAnimalBone, loadAnimalRigInstance, type AnimalInstance } from '../scene/animals';
import { useScene } from '../store/sceneStore';

interface RegistryEntry {
  inst: AnimalInstance;
  group: THREE.Group | null;
}

/** Mounted visible animals by object id; set on mount/show, cleared on unmount/hide. */
const registry = new Map<string, RegistryEntry>();

/** Live bone maps handed to the IK/drag engine; set on mount, cleared on unmount/hide. */
const liveRigRegistry = new Map<string, AnimalLiveRig>();

/** Bumps whenever a mounted animal is posed, transformed, mounted, hidden, or unmounted. */
let animalVersion = 0;
export const getAnimalVersion = (): number => animalVersion;

/**
 * Registers a mounted animal's live bone map for the IK/drag engine. `AnimalInstance` satisfies
 * `AnimalLiveRig` structurally (`boneByName`, `restQuats`, `root`, `species`).
 */
export function registerAnimalRig(objectId: string, rig: AnimalLiveRig): void {
  liveRigRegistry.set(objectId, rig);
}

/** The live bone map for a mounted animal, or null when it isn't mounted/visible. */
export function getAnimalRig(objectId: string): AnimalLiveRig | null {
  return liveRigRegistry.get(objectId) ?? null;
}

/**
 * Ephemeral paw/foot pins, keyed `objectId -> effector bone -> locked world position`. Never saved
 * and never part of `SceneDoc` (so `src/doc/types.ts` stays untouched); cleared on unmount/hide.
 */
export interface AnimalPinsState {
  pins: Record<string, Record<string, Vec3>>;
  pin: (objectId: string, bone: string, position: Vec3) => void;
  unpin: (objectId: string, bone: string) => void;
  clear: (objectId: string) => void;
  clearAll: () => void;
}

export const useAnimalPins = create<AnimalPinsState>((set) => ({
  pins: {},
  pin: (objectId, bone, position) =>
    set((s) => ({
      pins: {
        ...s.pins,
        [objectId]: { ...(s.pins[objectId] ?? {}), [bone]: [position[0], position[1], position[2]] },
      },
    })),
  unpin: (objectId, bone) =>
    set((s) => {
      const obj = { ...(s.pins[objectId] ?? {}) };
      delete obj[bone];
      return { pins: { ...s.pins, [objectId]: obj } };
    }),
  clear: (objectId) =>
    set((s) => {
      if (!(objectId in s.pins)) return s;
      const next = { ...s.pins };
      delete next[objectId];
      return { pins: next };
    }),
  clearAll: () => set({ pins: {} }),
}));

/** Pins collected for the active animal, as solver inputs (world positions + orientation). */
function collectAnimalPins(objectId: string): AnimalPin[] {
  const config = getAnimalIkConfig(getAnimalRig(objectId)?.species ?? 'cat');
  const pins = useAnimalPins.getState().pins[objectId] ?? {};
  const out: AnimalPin[] = [];
  for (const effector of config.pinEffectors) {
    const pos = pins[effector];
    if (!pos) continue;
    const rig = getAnimalRig(objectId);
    const rotation = rig?.boneByName[effector]?.getWorldQuaternion(new THREE.Quaternion());
    out.push({
      effector,
      position: [pos[0], pos[1], pos[2]],
      ...(rotation ? { rotation: [rotation.x, rotation.y, rotation.z, rotation.w] as Quat } : {}),
    });
  }
  return out;
}

/** Toggles a paw/foot pin, capturing the effector's current world position when pinning. */
export function toggleAnimalPin(objectId: string, bone: string): void {
  const store = useAnimalPins.getState();
  if (store.pins[objectId]?.[bone]) {
    store.unpin(objectId, bone);
    return;
  }
  const rig = getAnimalRig(objectId);
  const boneObj = rig?.boneByName[bone];
  if (!boneObj) return;
  const v = boneObj.getWorldPosition(new THREE.Vector3());
  store.pin(objectId, bone, [v.x, v.y, v.z]);
}

/** Clears all paws/feet pins for an animal. */
export function clearAnimalPins(objectId: string): void {
  useAnimalPins.getState().clear(objectId);
}

/** Options passed to `dragAnimalHandle` (defaults read from `doc.posing`). */
export interface AnimalDragOptions {
  jointLimits?: boolean;
  groundContact?: boolean;
}

/**
 * Drives animal IK for one drag frame: re-applies the doc pose to the live bones (zero drift),
 * solves `boneName` toward `worldTarget` on the live hierarchy, and writes the resulting pose
 * patch (and, for `hips`, the new `position`) into the doc. Wave 10D calls this from `Viewport.tsx`
 * inside the same `beginEdit → edit → commitEdit` flow the human IK uses.
 */
export function dragAnimalHandle(
  objectId: string,
  boneName: string,
  worldTarget: Vec3,
  options: AnimalDragOptions = {},
): void {
  const rig = getAnimalRig(objectId);
  if (!rig) return;
  const doc = useScene.getState().doc;
  const obj = doc.objects[objectId];
  if (!obj || obj.kind !== 'animal') return;

  const species = obj.species;
  const config = getAnimalIkConfig(species);
  const jointLimits = options.jointLimits ?? doc.posing.jointLimits;
  const groundContact = options.groundContact ?? doc.posing.groundContact;
  const clamp = jointLimits ? ((bone: string, q: Quat) => clampAnimalBone(species, bone, q)) : undefined;

  const effectivePose: Partial<Record<string, Quat>> = {};
  if (obj.pose && Object.keys(obj.pose).length > 0) {
    for (const [b, q] of Object.entries(obj.pose)) {
      if (q) effectivePose[b] = [q[0], q[1], q[2], q[3]];
    }
  }
  applyAnimalPose(rig, effectivePose);

  let posePatch: Partial<Record<string, Quat>> = {};
  let nextPosition: Vec3 | null = null;

  if (boneName === config.root) {
    const pins = collectAnimalPins(objectId);
    const res = solveAnimalRootDrag({
      rig,
      config,
      position: [obj.position[0], obj.position[1], obj.position[2]],
      hipsWorldTarget: worldTarget,
      pins,
      groundContact,
      clamp,
    });
    posePatch = res.pose;
    nextPosition = res.position;
  } else if (config.limbs[boneName]) {
    const target: Vec3 = [...worldTarget];
    if (groundContact && config.floorEffectors.includes(boneName)) {
      target[1] = Math.max(0, target[1]);
    }
    posePatch = solveAnimalLimbIk({ rig, config, effector: boneName, targetWorld: target, clamp });
  } else if (config.aims[boneName]) {
    posePatch = solveAnimalAimDrag({ rig, config, handle: boneName, targetWorld: worldTarget, clamp });
  } else {
    return;
  }

  useScene.getState().edit((d) => {
    const o = d.objects[objectId];
    if (!o || o.kind !== 'animal') return;
    for (const [b, q] of Object.entries(posePatch)) {
      if (q) o.pose[b] = [q[0], q[1], q[2], q[3]];
    }
    if (nextPosition) {
      o.position = [nextPosition[0], nextPosition[1], nextPosition[2]];
    }
  });
}

export interface AnimalJointScreenPoint {
  bone: string;
  /** CSS px from the left of the canvas. */
  x: number;
  /** CSS px from the top of the canvas. */
  y: number;
  /** Distance in front of the camera along its view axis (world units); negative = behind. */
  depth: number;
}

const tmpWorld = new THREE.Vector3();
const tmpView = new THREE.Vector3();
const tmpPos = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpScale = new THREE.Vector3();
const tmpMat = new THREE.Matrix4();

/**
 * Projects every bone of a mounted visible animal to canvas CSS pixels. Pass `out` to reuse its
 * array and point objects (per-frame callers); it is resized to fit.
 */
export function getAnimalJointScreenPoints(
  objectId: string,
  camera: THREE.Camera,
  size: { width: number; height: number },
  out: AnimalJointScreenPoint[] = [],
): AnimalJointScreenPoint[] {
  const entry = registry.get(objectId);
  if (!entry) {
    out.length = 0;
    return out;
  }
  const target = entry.group ?? entry.inst.root;
  target.updateMatrixWorld(true);
  camera.updateMatrixWorld();

  let i = 0;
  for (const bone of entry.inst.bones) {
    bone.getWorldPosition(tmpWorld);
    tmpView.copy(tmpWorld).applyMatrix4(camera.matrixWorldInverse);
    tmpWorld.project(camera);
    const p = out[i] ?? (out[i] = { bone: bone.name, x: 0, y: 0, depth: 0 });
    p.bone = bone.name;
    p.x = ((tmpWorld.x + 1) / 2) * size.width;
    p.y = ((1 - tmpWorld.y) / 2) * size.height;
    p.depth = -tmpView.z;
    i++;
  }
  out.length = i;
  return out;
}

/** The live bone object for a joint of a mounted visible animal, or null. */
export function getAnimalJointObject(objectId: string, bone: string): THREE.Object3D | null {
  return registry.get(objectId)?.inst.boneByName[bone] ?? null;
}

/** World-space bounds of a mounted visible animal as currently posed & transformed, or null. */
export function getAnimalBounds(objectId: string, out: THREE.Box3 = new THREE.Box3()): THREE.Box3 | null {
  const entry = registry.get(objectId);
  if (!entry) return null;
  const target = entry.group ?? entry.inst.root;
  target.updateMatrixWorld(true);
  return entry.inst.computeBounds(out);
}

/** Renders a rigged Quaternius CC0 animal driven by its `AnimalObject` in `useScene`. */
export function AnimalFigure({ objectId }: { objectId: string }) {
  const species = useScene((s): AnimalSpecies | null => {
    const o = s.doc.objects[objectId];
    return o?.kind === 'animal' ? o.species : null;
  });
  const pose = useScene((s) => {
    const o = s.doc.objects[objectId];
    return o?.kind === 'animal' ? o.pose : null;
  });
  const worldKey = useScene((s) => {
    if (isEffectivelyHidden(s.doc, objectId)) return 'hidden';
    const o = s.doc.objects[objectId];
    if (!o || o.kind !== 'animal') return 'none';
    const m = worldMatrix(s.doc, objectId, tmpMat);
    return m ? m.elements.join(',') : 'none';
  });

  const hidden = worldKey === 'hidden' || worldKey === 'none';

  // Loaded and disposed in an effect so StrictMode's double mount never leaks GPU resources.
  const [inst, setInst] = useState<AnimalInstance | null>(null);
  useEffect(() => {
    if (!species) {
      setInst(null);
      return;
    }
    let cancelled = false;
    let created: AnimalInstance | null = null;
    void loadAnimalRigInstance(species).then(
      (loaded) => {
        if (cancelled) {
          loaded.dispose();
          return;
        }
        created = loaded;
        setInst(loaded);
      },
      () => {
        // loadAnimalGltf reports user-facing error via notify()
      },
    );
    return () => {
      cancelled = true;
      if (created) {
        created.dispose();
        setInst((cur) => (cur === created ? null : cur));
      }
    };
  }, [species]);

  const groupRef = useRef<THREE.Group>(null);

  useLayoutEffect(() => {
    if (!inst || !species || hidden) return;
    const grp = groupRef.current;
    if (grp) {
      grp.userData.sceneObjectId = objectId;
      grp.userData.lookRole = 'subject';
      const m = worldMatrix(useScene.getState().doc, objectId, tmpMat);
      if (m) {
        m.decompose(tmpPos, tmpQuat, tmpScale);
        grp.position.copy(tmpPos);
        grp.quaternion.copy(tmpQuat);
        grp.scale.copy(tmpScale);
      }
    }
    const effectivePose = pose && Object.keys(pose).length > 0 ? pose : (ANIMAL_RIGS[species].defaultPose ?? {});
    inst.applyPose(effectivePose);
    if (grp) grp.updateMatrixWorld(true);
    animalVersion++;
  }, [objectId, species, inst, hidden, worldKey, pose]);

  useEffect(() => {
    if (!inst || hidden) {
      if (registry.has(objectId)) {
        registry.delete(objectId);
        animalVersion++;
      }
      if (liveRigRegistry.has(objectId)) liveRigRegistry.delete(objectId);
      useAnimalPins.getState().clear(objectId);
      return;
    }
    registry.set(objectId, { inst, group: groupRef.current });
    registerAnimalRig(objectId, inst);
    animalVersion++;
    return () => {
      if (registry.get(objectId)?.inst === inst) {
        registry.delete(objectId);
        animalVersion++;
      }
      if (liveRigRegistry.get(objectId) === inst) liveRigRegistry.delete(objectId);
      useAnimalPins.getState().clear(objectId);
    };
  }, [objectId, inst, hidden]);

  if (!species || !inst || hidden) return null;

  return (
    <group ref={groupRef}>
      <primitive object={inst.root} />
    </group>
  );
}
