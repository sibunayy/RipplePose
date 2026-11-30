import { use, useEffect, useLayoutEffect, useState } from 'react';
import * as THREE from 'three';
import { useGLTF } from '@react-three/drei';
import { useScene } from '../store/sceneStore';
import type { HumanBone } from '../rig/humanBones';
import { applyBody } from './applyBody';
import { MANNEQUIN_URL, createMannequinInstance, loadRigManifest, type MannequinInstance } from './mannequinAsset';

interface RegistryEntry {
  mesh: THREE.SkinnedMesh;
  skeleton: THREE.Skeleton;
  boneByHuman: Map<HumanBone, THREE.Bone>;
}

/** Mounted mannequins by object id; set on mount, cleared on unmount. */
const registry = new Map<string, RegistryEntry>();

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
  for (const [bone, b] of entry.boneByHuman) {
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
  return registry.get(objectId)?.boneByHuman.get(bone) ?? null;
}

/** World-space bounds of a mounted mannequin as currently posed; false if it isn't mounted. */
export function getCharacterBounds(objectId: string, out: THREE.Box3): boolean {
  const entry = registry.get(objectId);
  if (!entry) return false;
  const { mesh } = entry;
  mesh.updateWorldMatrix(true, false);
  mesh.computeBoundingBox(); // skinned + morphed vertices, in mesh space
  out.copy(mesh.boundingBox!).applyMatrix4(mesh.matrixWorld);
  return true;
}

/** The skinned mannequin for one character object, driven by its body sliders and pose. */
export function Mannequin({ objectId }: { objectId: string }) {
  const gltf = useGLTF(MANNEQUIN_URL, false, true);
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
  const obj = useScene((s) => s.doc.objects[objectId]);
  const body = obj?.body;
  const pose = obj?.pose;

  useLayoutEffect(() => {
    if (inst && body && pose) {
      applyBody(inst.skeleton, inst.bind, manifest, body, pose);
      skeletonVersion++;
    }
  }, [inst, manifest, body, pose]);

  useEffect(() => {
    if (!inst) return;
    registry.set(objectId, { mesh: inst.mesh, skeleton: inst.skeleton, boneByHuman: inst.boneByHuman });
    skeletonVersion++;
    return () => {
      if (registry.get(objectId)?.skeleton === inst.skeleton) registry.delete(objectId);
      skeletonVersion++;
    };
  }, [objectId, inst]);

  if (!obj || !inst) return null;
  return (
    <group position={obj.position} rotation-y={obj.rotationY}>
      <primitive object={inst.root} />
    </group>
  );
}
