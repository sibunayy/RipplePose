import { Component, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { AnimalFigure, getAnimalBounds, getAnimalJointObject } from '../character/AnimalFigure';
import { getCharacterBounds, getJointObject, getSkeletonVersion } from '../character/Mannequin';
import { isEffectivelyHidden, isEffectivelyLocked, subtreeIds, worldMatrix } from '../doc/objectOps';
import type { PropKind, SceneDoc } from '../doc/types';
import { resolveAttachedWorldMatrix } from '../scene/attachment';
import { getSharedClayMaterial } from '../scene/material';
import { applyPropClayVariant, disposePropInstance, instantiatePropGlb } from '../scene/propLoader';
import { buildPropGroup, isGlbPropKind } from '../scene/props';
import { useScene } from '../store/sceneStore';
import { CustomPropMesh } from './CustomPropMesh';

/** Mounted visible props by object id; set on mount/show, cleared on unmount/hide. */
export const propRegistry = new Map<string, THREE.Group>();

/** Bumps whenever a prop is mounted, unmounted, hidden, transformed, or moved while attached. */
let sceneObjectsVersion = 0;
export const getSceneObjectsVersion = (): number => sceneObjectsVersion;
export function bumpSceneObjectsVersion(): void {
  sceneObjectsVersion++;
}

const _mat = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _box = new THREE.Box3();
const _subBox = new THREE.Box3();
const _vec = new THREE.Vector3();
const _ndc = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();

export function getPropObject(id: string): THREE.Group | null {
  return propRegistry.get(id) ?? null;
}

export function getPropBounds(id: string, out: THREE.Box3 = new THREE.Box3()): THREE.Box3 | null {
  const group = propRegistry.get(id);
  if (!group || !group.visible) return null;
  group.updateMatrixWorld(true);
  out.setFromObject(group);
  return out.isEmpty() ? null : out;
}

/** World-space bounds of any visible mounted object (including groups via their descendants). */
export function getObjectBounds(
  doc: SceneDoc,
  id: string,
  out: THREE.Box3 = new THREE.Box3(),
): THREE.Box3 | null {
  const obj = doc.objects[id];
  if (!obj || isEffectivelyHidden(doc, id)) return null;
  if (obj.kind === 'character') {
    return getCharacterBounds(id, out) && !out.isEmpty() ? out : null;
  }
  if (obj.kind === 'prop') {
    return getPropBounds(id, out);
  }
  if (obj.kind === 'animal') {
    return getAnimalBounds(id, out) && !out.isEmpty() ? out : null;
  }
  // Group: union bounds of visible mounted descendants.
  out.makeEmpty();
  let any = false;
  for (const subId of subtreeIds(doc, id)) {
    if (subId === id || isEffectivelyHidden(doc, subId)) continue;
    const sub = doc.objects[subId];
    if (!sub || sub.kind === 'group') continue;
    const ok =
      sub.kind === 'character'
        ? getCharacterBounds(subId, _subBox) && !_subBox.isEmpty()
        : sub.kind === 'prop'
          ? Boolean(getPropBounds(subId, _subBox))
          : Boolean(getAnimalBounds(subId, _subBox) && !_subBox.isEmpty());
    if (ok) {
      out.union(_subBox);
      any = true;
    }
  }
  return any ? out : null;
}

/** World-space center of a character, prop (attached or free), animal, or group. */
export function getObjectWorldCenter(id: string, out: THREE.Vector3 = new THREE.Vector3()): THREE.Vector3 | null {
  const doc = useScene.getState().doc;
  const obj = doc.objects[id];
  if (!obj) return null;
  if (getObjectBounds(doc, id, _box)) {
    return _box.getCenter(out);
  }
  const m = worldMatrix(doc, id, _mat);
  if (!m) return null;
  return out.setFromMatrixPosition(m);
}

/** Union of world-space bounds of every visible mounted character, prop, and animal in the scene. */
export function getAllSceneBounds(doc: SceneDoc, out: THREE.Box3 = new THREE.Box3()): THREE.Box3 | null {
  out.makeEmpty();
  let any = false;
  for (const id of doc.order) {
    if (isEffectivelyHidden(doc, id)) continue;
    const obj = doc.objects[id];
    if (!obj || obj.kind === 'group') continue;
    const ok =
      obj.kind === 'character'
        ? getCharacterBounds(id, _box) && !_box.isEmpty()
        : obj.kind === 'prop'
          ? Boolean(getPropBounds(id, _box))
          : Boolean(getAnimalBounds(id, _box) && !_box.isEmpty());
    if (ok) {
      out.union(_box);
      any = true;
    }
  }
  return any ? out : null;
}

/**
 * Raycasts visible, unlocked props (attached or unattached) and animals, returning the closest
 * hit `objectId` or `null`. Hidden and locked objects are skipped.
 */
export function raycastPickableObject(
  ndcX: number,
  ndcY: number,
  camera: THREE.Camera,
  doc: SceneDoc,
): string | null {
  camera.updateMatrixWorld();
  _raycaster.setFromCamera(_ndc.set(ndcX, ndcY), camera);
  let bestId: string | null = null;
  let bestDist = Infinity;

  for (const id of doc.order) {
    const obj = doc.objects[id];
    if (!obj) continue;
    if (isEffectivelyHidden(doc, id) || isEffectivelyLocked(doc, id)) continue;

    if (obj.kind === 'prop') {
      const group = propRegistry.get(id);
      // A prop waiting for its figure's bone to mount is hidden; it must not be pickable at the origin.
      if (!group || !group.visible) continue;
      group.updateMatrixWorld(true);
      const hits = _raycaster.intersectObject(group, true);
      if (hits.length > 0 && hits[0]!.distance < bestDist) {
        bestDist = hits[0]!.distance;
        bestId = id;
      }
    } else if (obj.kind === 'animal') {
      const root = getAnimalJointObject(id, 'hips')?.parent;
      if (root) {
        root.updateMatrixWorld(true);
        const hits = _raycaster.intersectObject(root, true);
        if (hits.length > 0 && hits[0]!.distance < bestDist) {
          bestDist = hits[0]!.distance;
          bestId = id;
        }
      } else if (getAnimalBounds(id, _box)) {
        const pt = _raycaster.ray.intersectBox(_box, _vec);
        if (pt) {
          const d = _raycaster.ray.origin.distanceTo(pt);
          if (d < bestDist) {
            bestDist = d;
            bestId = id;
          }
        }
      }
    }
  }

  return bestId;
}

function matricesDiffer(a: Float32Array | number[], b: THREE.Matrix4, eps = 1e-6): boolean {
  const e = b.elements;
  for (let i = 0; i < 16; i++) {
    if (Math.abs(a[i]! - e[i]!) > eps) return true;
  }
  return false;
}

interface BuiltProp {
  group: THREE.Group;
  isGlb: boolean;
  dispose(): void;
}

function makeSafeDispose(fn: () => void): () => void {
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    fn();
  };
}

function tagPropUserData(group: THREE.Object3D, objectId: string): void {
  group.traverse((node) => {
    node.userData.sceneObjectId = objectId;
    node.userData.pickObjectId = objectId;
    node.userData.lookRole = 'subject';
  });
}

export function PropMesh({ objectId }: { objectId: string }) {
  const propKind = useScene((s): PropKind | null => {
    const o = s.doc.objects[objectId];
    return o?.kind === 'prop' && o.prop !== 'custom' ? o.prop : null;
  });
  const variant = useScene((s) => {
    const o = s.doc.objects[objectId];
    return o?.kind === 'prop' ? o.variant : 0;
  });
  const attachment = useScene((s) => {
    const o = s.doc.objects[objectId];
    return o?.kind === 'prop' ? o.attachment : undefined;
  });
  const scaleKey = useScene((s) => {
    const o = s.doc.objects[objectId];
    return o?.kind === 'prop' ? o.scale.join(',') : '';
  });
  const worldKey = useScene((s) => {
    if (isEffectivelyHidden(s.doc, objectId)) return 'hidden';
    const o = s.doc.objects[objectId];
    if (!o || o.kind !== 'prop') return 'none';
    if (o.attachment) {
      if (isEffectivelyHidden(s.doc, o.attachment.objectId)) return 'hidden';
      return `attached:${o.attachment.objectId}:${o.attachment.bone}`;
    }
    const m = worldMatrix(s.doc, objectId, _mat);
    return m ? m.elements.join(',') : 'none';
  });

  const hidden = worldKey === 'hidden' || worldKey === 'none';

  const invalidate = useThree((s) => s.invalidate);
  const variantRef = useRef(variant);
  variantRef.current = variant;

  // Created and disposed in effects so StrictMode's double mount never leaks GPU resources
  // and previously rendered meshes are only disposed after React swaps them out.
  const [built, setBuilt] = useState<BuiltProp | null>(null);
  const committedBuiltRef = useRef<BuiltProp | null>(null);

  useEffect(() => {
    committedBuiltRef.current = built;
    return () => {
      if (committedBuiltRef.current === built) {
        committedBuiltRef.current = null;
      }
      built?.dispose();
    };
  }, [built]);

  useLayoutEffect(() => {
    if (!propKind) {
      setBuilt(null);
      return;
    }

    let cancelled = false;
    let pendingGlb: BuiltProp | null = null;

    // Instant lightweight procedural mesh (permanent for primitives/legacy wearables,
    // and seamless fallback while a CC0 GLB streams in from cache).
    const proc = buildPropGroup(propKind, variantRef.current);
    const procEntry: BuiltProp = {
      group: proc.group,
      isGlb: false,
      dispose: makeSafeDispose(proc.dispose),
    };
    setBuilt(procEntry);

    if (isGlbPropKind(propKind)) {
      instantiatePropGlb(propKind, variantRef.current)
        .then((glbGroup) => {
          if (!glbGroup) return;
          if (cancelled) {
            disposePropInstance(glbGroup);
            return;
          }
          // Re-apply latest clay shade in case the user switched swatches while loading.
          applyPropClayVariant(glbGroup, variantRef.current);
          const glbEntry: BuiltProp = {
            group: glbGroup,
            isGlb: true,
            dispose: makeSafeDispose(() => disposePropInstance(glbGroup)),
          };
          pendingGlb = glbEntry;
          setBuilt(glbEntry);
          bumpSceneObjectsVersion();
          invalidate();
        })
        .catch(() => {
          // Keep procedural fallback cleanly; loadPropGlb logs a warning.
        });
    }

    return () => {
      cancelled = true;
      if (committedBuiltRef.current !== procEntry) {
        procEntry.dispose();
      }
      if (pendingGlb && committedBuiltRef.current !== pendingGlb) {
        pendingGlb.dispose();
      }
      setBuilt((cur) => (cur === procEntry || cur === pendingGlb ? null : cur));
    };
  }, [propKind, invalidate]);

  // Update clay shade in place without reloading GLBs or rebuilding procedural geometry.
  useLayoutEffect(() => {
    if (!built) return;
    if (built.isGlb) {
      applyPropClayVariant(built.group, variant);
    } else {
      const mat = getSharedClayMaterial(variant);
      built.group.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) mesh.material = mat;
      });
    }
    invalidate();
  }, [built, variant, invalidate]);

  const lastAttachedMat = useRef(new Float32Array(16).fill(NaN));
  /** Last skeleton version the attached pose was computed against, whether the bone was found, and missing-bone retry cap. */
  const attachSync = useRef({ skeleton: -1, synced: false, missingFrames: 0 });

  useLayoutEffect(() => {
    if (!built || hidden) return;
    tagPropUserData(built.group, objectId);
    const doc = useScene.getState().doc;
    const obj = doc.objects[objectId];
    if (!obj || obj.kind !== 'prop') return;

    if (!obj.attachment) {
      lastAttachedMat.current.fill(NaN);
      attachSync.current = { skeleton: -1, synced: false, missingFrames: 0 };
      built.group.visible = true;
      const m = worldMatrix(doc, objectId, _mat);
      if (m) {
        m.decompose(_pos, _quat, _scale);
        built.group.position.copy(_pos);
        built.group.quaternion.copy(_quat);
        built.group.scale.copy(_scale);
        built.group.updateMatrixWorld(true);
        bumpSceneObjectsVersion();
        invalidate();
      }
      return;
    }

    // Attached: the hand decides where the prop is, never `obj.position`. On a fresh load the figure's
    // model may still be streaming in, so stay hidden (not parked at the origin) until its bone exists.
    attachSync.current = { skeleton: -1, synced: false, missingFrames: 0 };
    lastAttachedMat.current.fill(NaN);
    const att = obj.attachment;
    const bone = getJointObject(att.objectId, att.bone);
    if (bone) {
      bone.updateWorldMatrix(true, false);
      resolveAttachedWorldMatrix(bone.matrixWorld, att, obj.scale, _mat);
      _mat.decompose(_pos, _quat, _scale);
      built.group.position.copy(_pos);
      built.group.quaternion.copy(_quat);
      built.group.scale.copy(_scale);
      built.group.visible = true;
      built.group.updateMatrixWorld(true);
      lastAttachedMat.current.set(_mat.elements);
      attachSync.current = { skeleton: getSkeletonVersion(), synced: true, missingFrames: 0 };
      bumpSceneObjectsVersion();
      invalidate();
    } else {
      built.group.visible = false;
      invalidate();
    }
  }, [objectId, built, hidden, worldKey, attachment, scaleKey, invalidate]);

  useEffect(() => {
    if (!built || hidden) {
      if (propRegistry.has(objectId)) {
        propRegistry.delete(objectId);
        sceneObjectsVersion++;
      }
      return;
    }
    propRegistry.set(objectId, built.group);
    sceneObjectsVersion++;
    return () => {
      if (propRegistry.get(objectId) === built.group) {
        propRegistry.delete(objectId);
        sceneObjectsVersion++;
      }
    };
  }, [objectId, built, hidden]);

  useFrame(() => {
    if (!built || hidden) return;
    const doc = useScene.getState().doc;
    const obj = doc.objects[objectId];
    if (
      !obj ||
      obj.kind !== 'prop' ||
      !obj.attachment ||
      isEffectivelyHidden(doc, objectId) ||
      isEffectivelyHidden(doc, obj.attachment.objectId)
    )
      return;
    const att = obj.attachment;
    const skeleton = getSkeletonVersion();
    const bone = getJointObject(att.objectId, att.bone);
    if (!bone) {
      // The figure's model hasn't mounted yet (fresh reload): hide the prop instead of showing it
      // detached at the origin, and re-check on skeleton changes (with a short frame cap so a
      // permanently missing bone never causes an infinite invalidate loop).
      attachSync.current.synced = false;
      if (built.group.visible) {
        built.group.visible = false;
        invalidate();
      }
      if (skeleton !== attachSync.current.skeleton) {
        attachSync.current.skeleton = skeleton;
        attachSync.current.missingFrames = 0;
        invalidate();
      } else if (attachSync.current.missingFrames < 8) {
        attachSync.current.missingFrames++;
        invalidate();
      }
      return;
    }
    bone.updateWorldMatrix(true, false);
    resolveAttachedWorldMatrix(bone.matrixWorld, att, obj.scale, _mat);
    const first = !attachSync.current.synced;
    if (first || skeleton !== attachSync.current.skeleton || matricesDiffer(lastAttachedMat.current, _mat)) {
      lastAttachedMat.current.set(_mat.elements);
      attachSync.current = { skeleton, synced: true, missingFrames: 0 };
      _mat.decompose(_pos, _quat, _scale);
      built.group.position.copy(_pos);
      built.group.quaternion.copy(_quat);
      built.group.scale.copy(_scale);
      built.group.visible = true;
      built.group.updateMatrixWorld(true);
      sceneObjectsVersion++;
      if (first) invalidate();
    }
  });

  if (!propKind || !built || hidden) return null;
  return <primitive object={built.group} />;
}

class SceneObjectBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Renders every prop and animal in `doc.order`. */
export function SceneObjects() {
  const entries = useScene((s) =>
    s.doc.order
      .map((id) => {
        const o = s.doc.objects[id];
        if (!o) return null;
        if (o.kind === 'prop') {
          return o.prop === 'custom' && o.customAsset ? `${id}:customProp` : `${id}:prop`;
        }
        if (o.kind === 'animal') return `${id}:animal`;
        return null;
      })
      .filter(Boolean)
      .join('|'),
  );
  const list = entries ? entries.split('|').map((e) => e.split(':') as [string, 'prop' | 'customProp' | 'animal']) : [];

  return (
    <>
      {list.map(([id, kind]) => (
        <SceneObjectBoundary key={id}>
          {kind === 'customProp' ? (
            <CustomPropMesh objectId={id} />
          ) : kind === 'prop' ? (
            <PropMesh objectId={id} />
          ) : (
            <AnimalFigure objectId={id} />
          )}
        </SceneObjectBoundary>
      ))}
    </>
  );
}
