import { use, useEffect, useLayoutEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useGLTF } from '@react-three/drei';
import { useScene } from '../store/sceneStore';
import type { HumanBone } from '../rig/humanBones';
import { applyBody } from './applyBody';
import { MANNEQUIN_URL, createMannequinInstance, loadRigManifest } from './mannequinAsset';

interface RegistryEntry {
  skeleton: THREE.Skeleton;
  boneByHuman: Map<HumanBone, THREE.Bone>;
}

/** Mounted mannequins by object id; set on mount, cleared on unmount. */
const registry = new Map<string, RegistryEntry>();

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

/** Projects every mapped bone of a mounted mannequin to canvas CSS pixels. */
export function getJointScreenPoints(
  objectId: string,
  camera: THREE.Camera,
  size: { width: number; height: number },
): JointScreenPoint[] {
  const entry = registry.get(objectId);
  if (!entry) return [];
  camera.updateMatrixWorld();
  const out: JointScreenPoint[] = [];
  for (const [bone, b] of entry.boneByHuman) {
    b.getWorldPosition(tmpWorld);
    tmpView.copy(tmpWorld).applyMatrix4(camera.matrixWorldInverse);
    tmpWorld.project(camera);
    out.push({
      bone,
      x: ((tmpWorld.x + 1) / 2) * size.width,
      y: ((1 - tmpWorld.y) / 2) * size.height,
      depth: -tmpView.z,
    });
  }
  return out;
}

/** The skinned mannequin for one character object, driven by its body sliders and pose. */
export function Mannequin({ objectId }: { objectId: string }) {
  const gltf = useGLTF(MANNEQUIN_URL, false, true);
  const manifest = use(loadRigManifest());
  const inst = useMemo(() => createMannequinInstance(gltf.scene, manifest), [gltf.scene, manifest]);
  const obj = useScene((s) => s.doc.objects[objectId]);
  const body = obj?.body;
  const pose = obj?.pose;

  useLayoutEffect(() => {
    if (body && pose) applyBody(inst.skeleton, inst.bind, manifest, body, pose);
  }, [inst, manifest, body, pose]);

  useEffect(() => {
    registry.set(objectId, { skeleton: inst.skeleton, boneByHuman: inst.boneByHuman });
    return () => {
      if (registry.get(objectId)?.skeleton === inst.skeleton) registry.delete(objectId);
    };
  }, [objectId, inst]);

  // Per-instance resources: the material and the CPU-baked render geometry.
  useEffect(
    () => () => {
      (inst.mesh.material as THREE.Material).dispose();
      inst.mesh.geometry.dispose();
    },
    [inst],
  );

  if (!obj) return null;
  return (
    <group position={obj.position} rotation-y={obj.rotationY}>
      <primitive object={inst.root} />
    </group>
  );
}
