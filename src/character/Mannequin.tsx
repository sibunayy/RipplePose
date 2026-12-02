import { use, useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { worldMatrix } from '../doc/objectOps';
import { useScene } from '../store/sceneStore';
import type { HumanBone } from '../rig/humanBones';
import type { SkeletonRetarget } from '../rig/skeletonRetarget';
import { characterIn, type SceneObject } from '../doc/types';
import { DEFAULT_CLOTHING } from '../doc/defaults';
import { applyBody, type BindData } from './applyBody';
import { bodyMorphKey } from './bodyParams';
import { buildClothingMeshes, disposeClothingMeshes } from './clothing';
import { createMannequinInstance, loadMannequinGltf, loadRigManifest, type MannequinInstance } from './mannequinAsset';

export interface CharacterRig {
  root: THREE.Object3D;
  mesh: THREE.SkinnedMesh;
  skeleton: THREE.Skeleton;
  boneByHuman: Partial<Record<HumanBone, THREE.Bone>>;
  bind?: BindData;
  rootScale: number;
  footSoleOffset: number;
  meshes?: THREE.SkinnedMesh[];
  retarget?: SkeletonRetarget;
  primarySkinnedMesh?: THREE.SkinnedMesh;
}

/** Mounted character rigs by object id; set on mount, cleared on unmount. */
const registry = new Map<string, CharacterRig>();
/** Mounted character root objects by object id for surface raycasting. */
const characterMeshRegistry = new Map<string, THREE.Object3D>();

/** Bumps whenever a mounted skeleton is (re)posed, mounted or unmounted. */
let skeletonVersion = 0;
/** Lets per-frame overlays skip work when no joint can have moved. */
export const getSkeletonVersion = (): number => skeletonVersion;
/** Explicitly marks mounted skeletons dirty (used by CustomCharacter & weight-paint test bend). */
export function bumpSkeletonVersion(): void {
  skeletonVersion++;
}

/** Registers a mounted character rig (built-in mannequin or custom character). */
export function registerCharacterRig(id: string, rig: CharacterRig): void {
  registry.set(id, rig);
  characterMeshRegistry.set(id, rig.root);
  skeletonVersion++;
}

/** Unregisters a mounted character rig; if `root` is provided, only unregisters if it matches. */
export function unregisterCharacterRig(id: string, root?: THREE.Object3D): void {
  const cur = registry.get(id);
  if (!cur) return;
  if (root && cur.root !== root) return;
  registry.delete(id);
  if (characterMeshRegistry.get(id) === cur.root) {
    characterMeshRegistry.delete(id);
  }
  skeletonVersion++;
}

/** Returns all currently mounted character roots for direct surface raycasting. */
export function getCharacterMeshes(): Array<{ objectId: string; root: THREE.Object3D }> {
  const out: Array<{ objectId: string; root: THREE.Object3D }> = [];
  for (const [objectId, root] of characterMeshRegistry) {
    out.push({ objectId, root });
  }
  return out;
}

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
const tmpBox = new THREE.Box3();

/**
 * Projects every mapped bone of a mounted character to canvas CSS pixels. Pass `out` to reuse its
 * array and point objects (per-frame callers); it is resized to fit.
 */
export function getJointScreenPoints(
  objectId: string,
  camera: THREE.Camera,
  size: { width: number; height: number },
  out: JointScreenPoint[] = [],
): JointScreenPoint[] {
  const rig = registry.get(objectId);
  if (!rig) {
    out.length = 0;
    return out;
  }
  camera.updateMatrixWorld();
  let i = 0;
  for (const [bone, b] of Object.entries(rig.boneByHuman) as [HumanBone, THREE.Bone | undefined][]) {
    if (!b) continue;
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

/** The live bone object for a mapped joint of a mounted character, or null. */
export function getJointObject(objectId: string, bone: HumanBone): THREE.Bone | null {
  return registry.get(objectId)?.boneByHuman[bone] ?? null;
}

/** World-space bounds of a mounted character as currently posed; false if it isn't mounted. */
export function getCharacterBounds(objectId: string, out: THREE.Box3): boolean {
  const rig = registry.get(objectId);
  if (!rig) return false;
  const meshes = rig.meshes && rig.meshes.length > 0 ? rig.meshes : rig.mesh ? [rig.mesh] : [];
  if (meshes.length > 0) {
    out.makeEmpty();
    for (const m of meshes) {
      m.updateWorldMatrix(true, false);
      m.computeBoundingBox(); // skinned + morphed vertices, in mesh space
      if (m.boundingBox) {
        tmpBox.copy(m.boundingBox).applyMatrix4(m.matrixWorld);
        out.union(tmpBox);
      }
    }
    if (!out.isEmpty()) return true;
  }
  rig.root.updateWorldMatrix(true, true);
  out.setFromObject(rig.root);
  return !out.isEmpty();
}

/** Read-only rig accessor for IK and viewport drag modules, or null if not mounted. */
export function getCharacterRig(objectId: string): CharacterRig | null {
  return registry.get(objectId) ?? null;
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
  const clothingMeshesRef = useRef<THREE.SkinnedMesh[]>([]);
  const groupRef = useRef<THREE.Group>(null);
  const obj = useScene((s) => characterIn(s.doc, objectId));
  const body = obj?.body;
  const pose = obj?.pose;
  const poseRootOffset = obj?.poseRootOffset;
  const clothing = obj?.clothing ?? DEFAULT_CLOTHING;
  const bodyKey = body ? bodyMorphKey(body) : '';
  const clothingKey = `${clothing.top}|${clothing.bottom}|${clothing.outer}|${clothing.color}`;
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
      if (entry && entry.skeleton === inst.skeleton) {
        entry.rootScale = metrics.rootScale;
        entry.footSoleOffset = metrics.footSoleOffset;
      }
      skeletonVersion++;
    }
  }, [objectId, inst, manifest, body, pose, poseRootOffset]);

  useLayoutEffect(() => {
    if (!inst) return;
    if (clothing.top === 'none' && clothing.bottom === 'none' && clothing.outer === 'none') {
      clothingMeshesRef.current = [];
      const entry = registry.get(objectId);
      if (entry && entry.skeleton === inst.skeleton) {
        entry.meshes = [inst.mesh];
      }
      return;
    }

    const meshes = buildClothingMeshes(inst.mesh, clothing);
    const parent = inst.mesh.parent ?? inst.root;
    for (const m of meshes) parent.add(m);
    clothingMeshesRef.current = meshes;
    const entry = registry.get(objectId);
    if (entry && entry.skeleton === inst.skeleton) {
      entry.meshes = [inst.mesh, ...meshes];
    }

    return () => {
      for (const m of meshes) m.removeFromParent();
      disposeClothingMeshes(meshes);
      clothingMeshesRef.current = [];
      const curEntry = registry.get(objectId);
      if (curEntry && curEntry.skeleton === inst.skeleton) {
        curEntry.meshes = [inst.mesh];
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [objectId, inst, bodyKey, clothingKey]);

  useEffect(() => {
    if (!inst) return;
    const boneByHumanRecord = Object.fromEntries(inst.boneByHuman) as Partial<Record<HumanBone, THREE.Bone>>;
    registerCharacterRig(objectId, {
      root: inst.root,
      mesh: inst.mesh,
      skeleton: inst.skeleton,
      boneByHuman: boneByHumanRecord,
      bind: inst.bind,
      rootScale: rigMetricsRef.current.rootScale,
      footSoleOffset: rigMetricsRef.current.footSoleOffset,
      meshes: [inst.mesh, ...clothingMeshesRef.current],
    });
    return () => {
      unregisterCharacterRig(objectId, inst.root);
    };
  }, [objectId, inst]);

  if (!obj || !inst) return null;
  return (
    <group ref={groupRef}>
      <primitive object={inst.root} />
    </group>
  );
}
