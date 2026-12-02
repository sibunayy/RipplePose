import { use, useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { worldMatrix } from '../doc/objectOps';
import { useScene } from '../store/sceneStore';
import type { HumanBone } from '../rig/humanBones';
import { characterIn, type SceneObject } from '../doc/types';
import { applyBody, type BindData } from './applyBody';
import { createMannequinInstance, loadMannequinGltf, loadRigManifest, type MannequinInstance } from './mannequinAsset';

interface RegistryEntry {
  inst: MannequinInstance;
  boneByHumanRecord: Partial<Record<HumanBone, THREE.Bone>>;
  rootScale: number;
  footSoleOffset: number;
}

/** Mounted mannequins by object id; set on mount, cleared on unmount. */
const registry = new Map<string, RegistryEntry>();
/** Mounted mannequin root objects by object id for surface raycasting. */
const characterMeshRegistry = new Map<string, THREE.Object3D>();

/** Returns all currently mounted character roots for direct surface raycasting. */
export function getCharacterMeshes(): Array<{ objectId: string; root: THREE.Object3D }> {
  const out: Array<{ objectId: string; root: THREE.Object3D }> = [];
  for (const [objectId, root] of characterMeshRegistry) {
    out.push({ objectId, root });
  }
  return out;
}

/** Bumps whenever a mounted skeleton is (re)posed, mounted or unmounted. */
let skeletonVersion = 0;
/** Lets per-frame overlays skip work when no joint can have moved. */
export const getSkeletonVersion = (): number => skeletonVersion;

export interface JointScreenPoint {
  bone: HumanBone;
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
 * Projects every mapped bone of a mounted mannequin to canvas CSS pixels. Pass `out` to reuse its
 * array and point objects (per-frame callers); it is resized to fit.
 */
export function getJointScreenPoints(
  objectId: string,
  camera: THREE.Camera,
  size: { width: number; height: number },
  out: JointScreenPoint[] = [],
): JointScreenPoint[] {
  const entry = registry.get(objectId);
  if (!entry) {
    out.length = 0;
    return out;
  }
  camera.updateMatrixWorld();
  let i = 0;
  for (const [bone, b] of entry.inst.boneByHuman) {
    b.getWorldPosition(tmpWorld);
    tmpView.copy(tmpWorld).applyMatrix4(camera.matrixWorldInverse);
    tmpWorld.project(camera);
    const p = out[i] ?? (out[i] = { bone, x: 0, y: 0, depth: 0 });
    p.bone = bone;
    p.x = ((tmpWorld.x + 1) / 2) * size.width;
    p.y = ((1 - tmpWorld.y) / 2) * size.height;
    p.depth = -tmpView.z;
    i++;
  }
  out.length = i;
  return out;
}

/** The live bone object for a mapped joint of a mounted mannequin, or null. */
export function getJointObject(objectId: string, bone: HumanBone): THREE.Bone | null {
  return registry.get(objectId)?.inst.boneByHuman.get(bone) ?? null;
}

/** World-space bounds of a mounted mannequin as currently posed; false if it isn't mounted. */
export function getCharacterBounds(objectId: string, out: THREE.Box3): boolean {
  const entry = registry.get(objectId);
  if (!entry) return false;
  const { mesh } = entry.inst;
  mesh.updateWorldMatrix(true, false);
  mesh.computeBoundingBox(); // skinned + morphed vertices, in mesh space
  out.copy(mesh.boundingBox!).applyMatrix4(mesh.matrixWorld);
  return true;
}

export interface CharacterRig {
  root: THREE.Object3D;
  mesh: THREE.SkinnedMesh;
  skeleton: THREE.Skeleton;
  boneByHuman: Partial<Record<HumanBone, THREE.Bone>>;
  bind: BindData;
  rootScale: number;
  footSoleOffset: number;
}

/** Read-only rig accessor for IK and viewport drag modules, or null if not mounted. */
export function getCharacterRig(objectId: string): CharacterRig | null {
  const entry = registry.get(objectId);
  if (!entry) return null;
  return {
    root: entry.inst.root,
    mesh: entry.inst.mesh,
    skeleton: entry.inst.skeleton,
    boneByHuman: entry.boneByHumanRecord,
    bind: entry.inst.bind,
    rootScale: entry.rootScale,
    footSoleOffset: entry.footSoleOffset,
  };
}

/** The skinned mannequin for one character object, driven by its body sliders and pose. */
export function Mannequin({ objectId }: { objectId: string }) {
  const gltf = use(loadMannequinGltf());
  const manifest = use(loadRigManifest());
  // Created (and disposed) in an effect so StrictMode's double mount never shares or leaks an instance.
  const [inst, setInst] = useState<MannequinInstance | null>(null);
  useLayoutEffect(() => {
    const created = createMannequinInstance(gltf.scene, manifest);
    setInst(created);
    return () => {
      (created.mesh.material as THREE.Material).dispose();
      created.mesh.geometry.dispose();
      created.skeleton.dispose();
      setInst((cur) => (cur === created ? null : cur));
    };
  }, [gltf.scene, manifest]);
  const rigMetricsRef = useRef({ rootScale: 1, footSoleOffset: 0 });
  const groupRef = useRef<THREE.Group>(null);
  const obj = useScene((s) => characterIn(s.doc, objectId));
  const body = obj?.body;
  const pose = obj?.pose;
  const poseRootOffset = obj?.poseRootOffset;
  const parentChainKey = useScene((s) => {
    const parts: string[] = [];
    let cur: SceneObject | undefined = s.doc.objects[objectId];
    while (cur) {
      parts.push(`${cur.id}:${cur.position.join(',')}:${cur.rotation.join(',')}:${cur.scale.join(',')}`);
      cur = cur.parentId ? s.doc.objects[cur.parentId] : undefined;
    }
    return parts.join('|');
  });

  useLayoutEffect(() => {
    const grp = groupRef.current;
    if (!inst || !grp) return;
    grp.userData.sceneObjectId = objectId;
    grp.userData.lookRole = 'subject';
    const m = worldMatrix(useScene.getState().doc, objectId, tmpMat);
    if (m) {
      m.decompose(tmpPos, tmpQuat, tmpScale);
      grp.position.copy(tmpPos);
      grp.quaternion.copy(tmpQuat);
      grp.scale.copy(tmpScale);
      grp.updateMatrixWorld(true);
      skeletonVersion++;
    }
  }, [objectId, inst, parentChainKey]);

  useLayoutEffect(() => {
    if (inst && body && pose) {
      const metrics = applyBody(inst.skeleton, inst.bind, manifest, body, pose, poseRootOffset);
      rigMetricsRef.current = metrics;
      const entry = registry.get(objectId);
      if (entry && entry.inst === inst) {
        entry.rootScale = metrics.rootScale;
        entry.footSoleOffset = metrics.footSoleOffset;
      }
      skeletonVersion++;
    }
  }, [objectId, inst, manifest, body, pose, poseRootOffset]);

  useEffect(() => {
    if (!inst) return;
    const boneByHumanRecord = Object.fromEntries(inst.boneByHuman) as Partial<Record<HumanBone, THREE.Bone>>;
    registry.set(objectId, {
      inst,
      boneByHumanRecord,
      rootScale: rigMetricsRef.current.rootScale,
      footSoleOffset: rigMetricsRef.current.footSoleOffset,
    });
    characterMeshRegistry.set(objectId, inst.root);
    skeletonVersion++;
    return () => {
      if (registry.get(objectId)?.inst.skeleton === inst.skeleton) registry.delete(objectId);
      if (characterMeshRegistry.get(objectId) === inst.root) characterMeshRegistry.delete(objectId);
      skeletonVersion++;
    };
  }, [objectId, inst]);

  if (!obj || !inst) return null;
  return (
    <group ref={groupRef}>
      <primitive object={inst.root} />
    </group>
  );
}
