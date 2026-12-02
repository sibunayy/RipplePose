import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { getJointObject, getSkeletonVersion } from '../character/Mannequin';
import { isEffectivelyHidden, worldMatrix } from '../doc/objectOps';
import { loadModelFromBytes } from '../import/modelLoader';
import { disposeObject3D, normalizeImportedModel } from '../import/normalizeModel';
import { loadAssetBlob } from '../persist/assetStore';
import { resolveAttachedWorldMatrix } from '../scene/attachment';
import { useScene } from '../store/sceneStore';
import { bumpSceneObjectsVersion, propRegistry } from './SceneObjects';

const _mat = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();

function detectIsMobile(): boolean {
  if (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) {
    return true;
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(pointer: coarse)').matches;
  }
  return false;
}

function matricesDiffer(a: Float32Array | number[], b: THREE.Matrix4, eps = 1e-6): boolean {
  const e = b.elements;
  for (let i = 0; i < 16; i++) {
    if (Math.abs(a[i]! - e[i]!) > eps) return true;
  }
  return false;
}

export function CustomPropMesh({ objectId }: { objectId: string }) {
  const customAsset = useScene((s) => {
    const o = s.doc.objects[objectId];
    return o?.kind === 'prop' ? o.customAsset : undefined;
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

  const [built, setBuilt] = useState<{ group: THREE.Group; dispose(): void } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!customAsset) {
      setBuilt(null);
      setFailed(false);
      return;
    }

    let cancelled = false;
    let created: { group: THREE.Group; dispose(): void } | null = null;
    setFailed(false);

    (async () => {
      const bytes = await loadAssetBlob(customAsset.assetId);
      if (!bytes) {
        throw new Error('Custom prop asset missing from storage');
      }
      const loaded = await loadModelFromBytes(bytes, customAsset.format, customAsset.originalFilename);
      const isMobile = detectIsMobile();
      const normalized = normalizeImportedModel(loaded.root, {
        asCharacter: false,
        maxTextureDim: isMobile ? 2048 : 4096,
        unitScaleOverride: customAsset.unitScale,
      });

      const entry = {
        group: normalized.wrapper,
        dispose: () => disposeObject3D(normalized.wrapper),
      };
      if (cancelled) {
        entry.dispose();
        return;
      }
      created = entry;
      setBuilt(entry);
    })().catch((err) => {
      if (cancelled) return;
      console.warn(`RipplePose: failed to load custom prop "${customAsset.originalFilename}"`, err);
      setBuilt(null);
      setFailed(true);
    });

    return () => {
      cancelled = true;
      if (created) {
        created.dispose();
        created = null;
      }
      setBuilt(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    customAsset?.assetId,
    customAsset?.format,
    customAsset?.originalFilename,
    customAsset?.unitScale,
  ]);

  const invalidate = useThree((s) => s.invalidate);
  const lastAttachedMat = useRef(new Float32Array(16).fill(NaN));
  /** Last skeleton version the attached pose was computed against, whether the bone was found, and missing-bone retry cap. */
  const attachSync = useRef({ skeleton: -1, synced: false, missingFrames: 0 });

  useLayoutEffect(() => {
    if (!built || hidden) return;
    built.group.userData.sceneObjectId = objectId;
    built.group.userData.lookRole = 'subject';
    built.group.userData.pickObjectId = objectId;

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
        bumpSceneObjectsVersion();
      }
      return;
    }
    propRegistry.set(objectId, built.group);
    bumpSceneObjectsVersion();
    return () => {
      if (propRegistry.get(objectId) === built.group) {
        propRegistry.delete(objectId);
        bumpSceneObjectsVersion();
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
    ) {
      return;
    }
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
      bumpSceneObjectsVersion();
      if (first) invalidate();
    }
  });

  if (!customAsset || hidden) return null;

  if (failed) {
    return (
      <mesh
        position={[0, 0.25, 0]}
        userData={{ sceneObjectId: objectId, lookRole: 'subject', pickObjectId: objectId }}
      >
        <boxGeometry args={[0.35, 0.35, 0.35]} />
        <meshStandardMaterial color="#8c8881" roughness={0.85} metalness={0} transparent opacity={0.5} />
      </mesh>
    );
  }

  if (!built) return null;
  return <primitive object={built.group} />;
}
