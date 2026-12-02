import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { isEffectivelyHidden, worldMatrix } from '../doc/objectOps';
import type { AnimalSpecies } from '../doc/types';
import { ANIMAL_RIGS, loadAnimalRigInstance, type AnimalInstance } from '../scene/animals';
import { useScene } from '../store/sceneStore';

interface RegistryEntry {
  inst: AnimalInstance;
  group: THREE.Group | null;
}

/** Mounted visible animals by object id; set on mount/show, cleared on unmount/hide. */
const registry = new Map<string, RegistryEntry>();

/** Bumps whenever a mounted animal is posed, transformed, mounted, hidden, or unmounted. */
let animalVersion = 0;
export const getAnimalVersion = (): number => animalVersion;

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
      return;
    }
    registry.set(objectId, { inst, group: groupRef.current });
    animalVersion++;
    return () => {
      if (registry.get(objectId)?.inst === inst) {
        registry.delete(objectId);
        animalVersion++;
      }
    };
  }, [objectId, inst, hidden]);

  if (!species || !inst || hidden) return null;

  return (
    <group ref={groupRef}>
      <primitive object={inst.root} />
    </group>
  );
}
