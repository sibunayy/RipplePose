import * as THREE from 'three';
import type { HumanBone } from '../rig/humanBones';
import type { RigSourceKind } from './types';

const TEXTURE_SLOTS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'alphaMap',
  'aoMap',
  'bumpMap',
  'displacementMap',
  'lightMap',
  'envMap',
] as const;

function collectUniqueTextures(root: THREE.Object3D): Set<THREE.Texture> {
  const textures = new Set<THREE.Texture>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      const rec = mat as unknown as Record<string, unknown>;
      for (const slot of TEXTURE_SLOTS) {
        const tex = rec[slot];
        if (tex && (tex as THREE.Texture).isTexture) {
          textures.add(tex as THREE.Texture);
        }
      }
    }
  });
  return textures;
}

export function disposeObject3D(root: THREE.Object3D): void {
  const textures = collectUniqueTextures(root);
  for (const tex of textures) {
    tex.dispose();
  }

  const materials = new Set<THREE.Material>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry?.dispose();
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        materials.add(mat);
      }
    }
  });
  for (const mat of materials) {
    mat.dispose();
  }
}

function getTextureDims(tex: THREE.Texture): { width: number; height: number } {
  const img = tex.image as { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number } | null;
  if (!img) return { width: 0, height: 0 };
  const width = img.naturalWidth || img.width || 0;
  const height = img.naturalHeight || img.height || 0;
  return { width, height };
}

export function downscaleOversizedTextures(
  root: THREE.Object3D,
  maxDim: number,
): { textureCount: number; maxTextureDim: number; downscaledCount: number } {
  const textures = collectUniqueTextures(root);
  let maxTextureDim = 0;
  let downscaledCount = 0;

  for (const tex of textures) {
    const { width, height } = getTextureDims(tex);
    const largest = Math.max(width, height);
    if (largest > maxTextureDim) maxTextureDim = largest;

    if (largest > maxDim && maxDim > 0) {
      if (typeof document !== 'undefined') {
        try {
          const scale = maxDim / largest;
          const targetW = Math.max(1, Math.round(width * scale));
          const targetH = Math.max(1, Math.round(height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (ctx && tex.image) {
            ctx.drawImage(tex.image as CanvasImageSource, 0, 0, targetW, targetH);
            tex.image = canvas;
            tex.needsUpdate = true;
            downscaledCount++;
            maxTextureDim = Math.max(maxTextureDim, Math.max(targetW, targetH));
          }
        } catch {
          // Ignore canvas errors in headless/restricted environments
        }
      }
    }
  }

  return {
    textureCount: textures.size,
    maxTextureDim,
    downscaledCount,
  };
}

function convertToStandardMaterial(mat: THREE.Material): THREE.MeshStandardMaterial {
  if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
    return mat as THREE.MeshStandardMaterial;
  }

  const src = mat as unknown as Record<string, unknown>;
  const uniforms = (src.uniforms as Record<string, { value?: unknown }> | undefined) ?? undefined;

  const color =
    src.color instanceof THREE.Color
      ? src.color.clone()
      : uniforms?.litFactor?.value instanceof THREE.Color
        ? uniforms.litFactor.value.clone()
        : new THREE.Color(0xffffff);

  const map =
    (src.map as THREE.Texture | undefined) ??
    (uniforms?.mainTex?.value as THREE.Texture | undefined) ??
    null;

  const std = new THREE.MeshStandardMaterial({
    name: mat.name,
    color,
    map,
    normalMap: (src.normalMap as THREE.Texture | undefined) ?? null,
    roughnessMap: (src.roughnessMap as THREE.Texture | undefined) ?? null,
    metalnessMap: (src.metalnessMap as THREE.Texture | undefined) ?? null,
    emissive: src.emissive instanceof THREE.Color ? src.emissive.clone() : new THREE.Color(0x000000),
    emissiveMap: (src.emissiveMap as THREE.Texture | undefined) ?? null,
    alphaMap: (src.alphaMap as THREE.Texture | undefined) ?? null,
    alphaTest: typeof src.alphaTest === 'number' ? src.alphaTest : 0,
    transparent: Boolean(src.transparent),
    opacity: typeof src.opacity === 'number' ? src.opacity : 1,
    side: mat.side,
    vertexColors: Boolean(mat.vertexColors),
    roughness: typeof src.roughness === 'number' ? src.roughness : 0.75,
    metalness: typeof src.metalness === 'number' ? src.metalness : 0,
  });

  mat.dispose();
  return std;
}

export function normalizeMaterials(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    if (!mesh.material) {
      mesh.material = new THREE.MeshStandardMaterial({ color: 0xb9b4ad, roughness: 0.75, metalness: 0 });
      return;
    }

    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map((m) => convertToStandardMaterial(m));
    } else {
      mesh.material = convertToStandardMaterial(mesh.material);
    }
  });
}

export interface NormalizeModelOptions {
  asCharacter: boolean;
  rigSource?: RigSourceKind | null;
  mappedBones?: Partial<Record<HumanBone, THREE.Bone>>;
  maxTextureDim?: number;
  unitScaleOverride?: number;
  facingRotationYOverride?: number;
}

export interface NormalizedModelResult {
  wrapper: THREE.Group;
  unitScale: number;
  facingRotationY: number;
  heightMeters: number;
  textureStats: { textureCount: number; maxTextureDim: number; downscaledCount: number };
}

export function normalizeImportedModel(
  root: THREE.Group,
  opts: NormalizeModelOptions,
): NormalizedModelResult {
  normalizeMaterials(root);
  const textureStats = downscaleOversizedTextures(root, opts.maxTextureDim ?? 2048);

  root.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(root);
  const rawSize = rawBox.isEmpty() ? new THREE.Vector3(1, 1.7, 1) : rawBox.getSize(new THREE.Vector3());
  const rawHeight = rawSize.y;
  const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z);

  let unitScale = 1;
  if (opts.unitScaleOverride !== undefined) {
    unitScale = opts.unitScaleOverride;
  } else if (opts.asCharacter) {
    if (rawHeight >= 30 && rawHeight < 400) {
      unitScale = 0.01;
    } else if (rawHeight >= 400) {
      unitScale = 0.001;
    } else if (rawHeight < 0.25 || rawHeight > 4.0) {
      unitScale = 1.68 / Math.max(rawHeight, 1e-4);
    }
  } else {
    if (maxDim < 0.05 || maxDim > 10) {
      unitScale = 1.0 / Math.max(maxDim, 1e-4);
    }
  }

  let facingRotationY = 0;
  if (opts.facingRotationYOverride !== undefined) {
    facingRotationY = opts.facingRotationYOverride;
  } else if (opts.asCharacter) {
    if (opts.rigSource === 'vrm0') {
      facingRotationY = Math.PI;
    } else if (opts.mappedBones?.leftUpperArm && opts.mappedBones?.rightUpperArm) {
      const leftPos = new THREE.Vector3();
      const rightPos = new THREE.Vector3();
      opts.mappedBones.leftUpperArm.getWorldPosition(leftPos);
      opts.mappedBones.rightUpperArm.getWorldPosition(rightPos);
      if (leftPos.x < rightPos.x) {
        facingRotationY = Math.PI;
      }
    }
  }

  const wrapper = new THREE.Group();
  const pivot = new THREE.Group();
  pivot.add(root);
  wrapper.add(pivot);

  pivot.scale.setScalar(unitScale);
  pivot.rotation.y = facingRotationY;
  wrapper.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(pivot);
  let heightMeters = 0;
  if (!scaledBox.isEmpty()) {
    const center = scaledBox.getCenter(new THREE.Vector3());
    pivot.position.set(-center.x, -scaledBox.min.y, -center.z);
    wrapper.updateMatrixWorld(true);
    heightMeters = scaledBox.max.y - scaledBox.min.y;
  }

  return {
    wrapper,
    unitScale,
    facingRotationY,
    heightMeters,
    textureStats,
  };
}
