import * as THREE from 'three';
import type { CustomCharacterAssetRef } from '../doc/types';
import { loadModelFromBytes } from '../import/modelLoader';
import { disposeObject3D, normalizeImportedModel } from '../import/normalizeModel';
import { loadAssetBlob } from '../persist/assetStore';
import { buildAutoRiggedModel } from '../rig/autoRig';
import { mapHumanoidBones } from '../rig/boneMapper';
import type { HumanBone } from '../rig/humanBones';
import { buildSkeletonRetarget, type SkeletonRetarget } from '../rig/skeletonRetarget';
import { decodeWeights } from '../rig/weightCodec';

export interface LoadedCustomCharacter {
  root: THREE.Group;
  bones: Partial<Record<HumanBone, THREE.Bone>>;
  meshes: THREE.SkinnedMesh[];
  primarySkinnedMesh: THREE.SkinnedMesh;
  retarget: SkeletonRetarget;
  heightMeters: number;
  dispose: () => void;
}

function detectIsMobile(): boolean {
  if (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) {
    return true;
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(pointer: coarse)').matches;
  }
  return false;
}

export async function loadCustomCharacterInstance(
  customAsset: CustomCharacterAssetRef,
  isMobile = detectIsMobile(),
): Promise<LoadedCustomCharacter> {
  const bytes = await loadAssetBlob(customAsset.assetId);
  if (!bytes) {
    throw new Error('Custom model asset missing from storage');
  }

  const loaded = await loadModelFromBytes(bytes, customAsset.format, customAsset.originalFilename);
  const maxTextureDim = isMobile ? 2048 : 4096;

  if (customAsset.rigSource === 'autorig' && customAsset.autoRigMarkers) {
    const normalized = normalizeImportedModel(loaded.root, {
      asCharacter: true,
      maxTextureDim,
      unitScaleOverride: customAsset.unitScale,
      facingRotationYOverride: customAsset.facingRotationY,
    });

    let decodedWeights: { skinIndices: Uint16Array; skinWeights: Float32Array } | null = null;
    if (customAsset.weightsAssetId) {
      const wBytes = await loadAssetBlob(customAsset.weightsAssetId);
      if (wBytes) {
        const decoded = decodeWeights(wBytes);
        if (decoded) {
          decodedWeights = {
            skinIndices: decoded.skinIndices,
            skinWeights: decoded.skinWeights,
          };
        }
      }
    }

    const built = buildAutoRiggedModel(normalized.wrapper, customAsset.autoRigMarkers, decodedWeights);
    // Dispose intermediate static geometries (materials/textures are reused by built.skinnedMesh)
    normalized.wrapper.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        (o as THREE.Mesh).geometry?.dispose();
      }
    });

    const retarget = buildSkeletonRetarget(built.root, built.bones);
    const meshes = [built.skinnedMesh];

    return {
      root: built.root,
      bones: built.bones,
      meshes,
      primarySkinnedMesh: built.skinnedMesh,
      retarget,
      heightMeters: normalized.heightMeters || 1.68,
      dispose: () => {
        disposeObject3D(built.root);
        built.skeleton.dispose();
      },
    };
  }

  const boneMap = mapHumanoidBones(loaded.root, loaded.vrm);
  const normalized = normalizeImportedModel(loaded.root, {
    asCharacter: true,
    rigSource: customAsset.rigSource,
    mappedBones: boneMap.bones,
    maxTextureDim,
    unitScaleOverride: customAsset.unitScale,
    facingRotationYOverride: customAsset.facingRotationY,
  });

  const meshes: THREE.SkinnedMesh[] = [];
  normalized.wrapper.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      const sm = obj as THREE.SkinnedMesh;
      sm.frustumCulled = false;
      meshes.push(sm);
    }
  });

  if (meshes.length === 0) {
    disposeObject3D(normalized.wrapper);
    throw new Error('No skinned mesh found in custom character model');
  }

  let primarySkinnedMesh = meshes[0]!;
  let maxVerts = primarySkinnedMesh.geometry.getAttribute('position')?.count ?? 0;
  for (let i = 1; i < meshes.length; i += 1) {
    const m = meshes[i]!;
    const count = m.geometry.getAttribute('position')?.count ?? 0;
    if (count > maxVerts) {
      maxVerts = count;
      primarySkinnedMesh = m;
    }
  }

  if (customAsset.weightsAssetId) {
    const wBytes = await loadAssetBlob(customAsset.weightsAssetId);
    if (wBytes) {
      const decoded = decodeWeights(wBytes);
      const posCount = primarySkinnedMesh.geometry.getAttribute('position')?.count ?? 0;
      if (decoded && decoded.vertexCount === posCount) {
        primarySkinnedMesh.geometry.setAttribute(
          'skinIndex',
          new THREE.Uint16BufferAttribute(decoded.skinIndices, 4),
        );
        primarySkinnedMesh.geometry.setAttribute(
          'skinWeight',
          new THREE.Float32BufferAttribute(decoded.skinWeights, 4),
        );
      }
    }
  }

  const retarget = buildSkeletonRetarget(normalized.wrapper, boneMap.bones);

  return {
    root: normalized.wrapper,
    bones: boneMap.bones,
    meshes,
    primarySkinnedMesh,
    retarget,
    heightMeters: normalized.heightMeters || 1.68,
    dispose: () => {
      disposeObject3D(normalized.wrapper);
      const seenSkeletons = new Set<THREE.Skeleton>();
      for (const m of meshes) {
        if (m.skeleton && !seenSkeletons.has(m.skeleton)) {
          seenSkeletons.add(m.skeleton);
          m.skeleton.dispose();
        }
      }
    },
  };
}
