import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { worldMatrix } from '../doc/objectOps';
import { characterIn, type SceneObject } from '../doc/types';
import type { HumanBone } from '../rig/humanBones';
import { applyRetargetedPose } from '../rig/skeletonRetarget';
import {
  getActiveWeightPaintSession,
  setActiveWeightPaintSession,
  subscribeWeightPaintSession,
} from '../rig/weightPaintSession';
import { useScene } from '../store/sceneStore';
import { useUi } from '../ui/uiStore';
import { loadCustomCharacterInstance, type LoadedCustomCharacter } from './customCharacterAsset';
import { bumpSkeletonVersion, registerCharacterRig, unregisterCharacterRig } from './Mannequin';

const tmpPos = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpScale = new THREE.Vector3();
const tmpMat = new THREE.Matrix4();
const tmpMat3 = new THREE.Matrix3();
const tmpDelta = new THREE.Vector3();
const tmpBendQ = new THREE.Quaternion();
const tmpLocalBend = new THREE.Quaternion();

const UNIT_X = new THREE.Vector3(1, 0, 0);
const UNIT_Z = new THREE.Vector3(0, 0, 1);

function isArmFlexBone(bone: HumanBone): boolean {
  return (
    bone === 'leftShoulder' ||
    bone === 'leftUpperArm' ||
    bone === 'leftLowerArm' ||
    bone === 'leftHand' ||
    bone === 'rightShoulder' ||
    bone === 'rightUpperArm' ||
    bone === 'rightLowerArm' ||
    bone === 'rightHand'
  );
}

const CANONICAL_HIPS_Y = 1.0;

interface BoneRestTransform {
  position: THREE.Vector3;
  scale: THREE.Vector3;
}

export function CustomCharacter({ objectId }: { objectId: string }) {
  const obj = useScene((s) => characterIn(s.doc, objectId));
  const customAsset = obj?.customAsset;
  const body = obj?.body;
  const pose = obj?.pose;
  const poseRootOffset = obj?.poseRootOffset;

  const markersKey = useMemo(
    () => (customAsset?.autoRigMarkers ? JSON.stringify(customAsset.autoRigMarkers) : ''),
    [customAsset?.autoRigMarkers],
  );

  const [loaded, setLoaded] = useState<LoadedCustomCharacter | null>(null);
  const [failed, setFailed] = useState(false);
  const [wpTick, setWpTick] = useState(0);
  const groupRef = useRef<THREE.Group>(null);
  const hipsRestPosRef = useRef<THREE.Vector3 | null>(null);
  const boneRestTransformsRef = useRef<Map<THREE.Bone, BoneRestTransform>>(new Map());
  const hipsHeightRatioRef = useRef<number>(1);

  useEffect(() => {
    return subscribeWeightPaintSession(() => {
      setWpTick((t) => t + 1);
    });
  }, []);

  useEffect(() => {
    return () => {
      const activeWp = getActiveWeightPaintSession();
      if (activeWp && activeWp.objectId === objectId) {
        activeWp.dispose(true);
        setActiveWeightPaintSession(null);
        const ui = useUi.getState();
        ui.setWeightPaintUi(null);
        ui.setCanvasTool('pose');
      }
    };
  }, [objectId]);

  useEffect(() => {
    if (!customAsset) {
      setLoaded(null);
      setFailed(false);
      return;
    }

    let cancelled = false;
    let instance: LoadedCustomCharacter | null = null;
    setFailed(false);

    loadCustomCharacterInstance(customAsset)
      .then((res) => {
        if (cancelled) {
          res.dispose();
          return;
        }
        instance = res;
        const restMap = new Map<THREE.Bone, BoneRestTransform>();
        res.root.updateWorldMatrix(true, true);
        res.root.traverse((node) => {
          if ((node as THREE.Bone).isBone) {
            const b = node as THREE.Bone;
            restMap.set(b, { position: b.position.clone(), scale: b.scale.clone() });
          }
        });
        boneRestTransformsRef.current = restMap;

        const hipsBone = res.bones.hips;
        hipsRestPosRef.current = hipsBone ? hipsBone.position.clone() : null;
        if (hipsBone) {
          hipsBone.getWorldPosition(tmpPos);
          res.root.worldToLocal(tmpPos);
          const customHipsY = tmpPos.y;
          hipsHeightRatioRef.current =
            customHipsY > 0.05 ? THREE.MathUtils.clamp(customHipsY / CANONICAL_HIPS_Y, 0.25, 4.0) : 1;
        } else {
          hipsHeightRatioRef.current = 1;
        }
        setLoaded(res);
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn(`RipplePose: failed to load custom character "${customAsset.originalFilename}"`, err);
        setLoaded(null);
        setFailed(true);
      });

    return () => {
      cancelled = true;
      if (instance) {
        instance.dispose();
        instance = null;
      }
      setLoaded(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    customAsset?.assetId,
    customAsset?.format,
    customAsset?.rigSource,
    customAsset?.weightsAssetId,
    customAsset?.unitScale,
    customAsset?.facingRotationY,
    markersKey,
  ]);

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
    if (!grp) return;
    grp.userData.sceneObjectId = objectId;
    grp.userData.lookRole = 'subject';
    const m = worldMatrix(useScene.getState().doc, objectId, tmpMat);
    if (m) {
      m.decompose(tmpPos, tmpQuat, tmpScale);
      grp.position.copy(tmpPos);
      grp.quaternion.copy(tmpQuat);
      grp.scale.copy(tmpScale);
      grp.updateMatrixWorld(true);
      bumpSkeletonVersion();
    }
  }, [objectId, loaded, failed, parentChainKey]);

  // Custom figures keep a plain scale: 0…1 maps to the old −15%…+15% (v6 −1…1 → v7 (h + 1) / 2).
  const heightScale = body ? 1 + 0.3 * (THREE.MathUtils.clamp(body.height, 0, 1) - 0.5) : 1;

  useEffect(() => {
    if (!loaded) return;
    registerCharacterRig(objectId, {
      root: loaded.root,
      mesh: loaded.primarySkinnedMesh,
      meshes: loaded.meshes,
      primarySkinnedMesh: loaded.primarySkinnedMesh,
      skeleton: loaded.primarySkinnedMesh.skeleton,
      boneByHuman: loaded.bones,
      retarget: loaded.retarget,
      rootScale: heightScale,
      footSoleOffset: 0,
    });
    return () => {
      unregisterCharacterRig(objectId, loaded.root);
    };
  }, [objectId, loaded, heightScale]);

  useLayoutEffect(() => {
    if (!loaded || !pose) return;

    loaded.root.scale.setScalar(heightScale);

    // Guarantee bone rest positions & scales are never mutated by posing/retargeting
    for (const [bone, rest] of boneRestTransformsRef.current) {
      bone.position.copy(rest.position);
      bone.scale.copy(rest.scale);
    }

    applyRetargetedPose(loaded.retarget, pose, { clamp: true });

    const hipsBone = loaded.bones.hips;
    if (hipsBone && hipsRestPosRef.current) {
      hipsBone.position.copy(hipsRestPosRef.current);
      if (
        poseRootOffset &&
        (poseRootOffset[0] !== 0 || poseRootOffset[1] !== 0 || poseRootOffset[2] !== 0)
      ) {
        loaded.root.updateMatrixWorld(true);
        const invScale = 1 / (heightScale || 1);
        const ratio = hipsHeightRatioRef.current;
        tmpDelta.set(
          poseRootOffset[0] * ratio * invScale,
          poseRootOffset[1] * ratio * invScale,
          poseRootOffset[2] * ratio * invScale,
        );
        if (hipsBone.parent && hipsBone.parent !== loaded.root) {
          tmpMat.copy(loaded.root.matrixWorld).invert().multiply(hipsBone.parent.matrixWorld);
          tmpMat3.setFromMatrix4(tmpMat).invert();
          tmpDelta.applyMatrix3(tmpMat3);
        }
        hipsBone.position.add(tmpDelta);
      }
    }

    const wpSession = getActiveWeightPaintSession();
    if (wpSession && wpSession.objectId === objectId) {
      const { bone, angleRad } = wpSession.getTestBend();
      if (angleRad !== 0) {
        const entry = loaded.retarget.entries[bone];
        if (entry) {
          const axis = isArmFlexBone(bone) ? UNIT_Z : UNIT_X;
          tmpBendQ.setFromAxisAngle(axis, angleRad);
          tmpLocalBend.copy(entry.basisConvInv).multiply(tmpBendQ).multiply(entry.basisConv);
          entry.node.quaternion.multiply(tmpLocalBend).normalize();
        }
      }
    }

    loaded.root.updateMatrixWorld(true);
    bumpSkeletonVersion();
  }, [objectId, loaded, heightScale, pose, poseRootOffset, wpTick]);

  if (!obj || !customAsset) return null;

  if (failed) {
    return (
      <group ref={groupRef}>
        <mesh position={[0, 0.8, 0]}>
          <boxGeometry args={[0.4, 1.6, 0.25]} />
          <meshStandardMaterial color="#8c8881" roughness={0.85} metalness={0} transparent opacity={0.5} />
        </mesh>
      </group>
    );
  }

  if (!loaded) return null;

  return (
    <group ref={groupRef}>
      <primitive object={loaded.root} />
    </group>
  );
}
