import * as THREE from 'three';
import { mapHumanoidBones } from '../rig/boneMapper';
import {
  type BoneMapResult,
  HEAVY_FILE_BYTES,
  HEAVY_TRIANGLE_COUNT,
  type ImportAnalysis,
  type LoadedRawModel,
} from './types';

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

export function analyzeLoadedModel(
  loaded: LoadedRawModel,
  params: { filename: string; fileSizeBytes: number; isMobile?: boolean },
): { analysis: ImportAnalysis; boneMap: BoneMapResult } {
  let triangleCount = 0;
  let vertexCount = 0;
  let meshCount = 0;
  let gpuBytes = 0;

  const seenGeometries = new Set<THREE.BufferGeometry>();
  const seenTextures = new Set<THREE.Texture>();

  loaded.root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    meshCount++;

    const geo = mesh.geometry;
    if (geo) {
      const pos = geo.getAttribute('position');
      const verts = pos ? pos.count : 0;
      vertexCount += verts;
      if (geo.index) {
        triangleCount += Math.floor(geo.index.count / 3);
      } else {
        triangleCount += Math.floor(verts / 3);
      }

      if (!seenGeometries.has(geo)) {
        seenGeometries.add(geo);
        if (geo.index) gpuBytes += geo.index.array.byteLength;
        for (const attr of Object.values(geo.attributes)) {
          const buf = (attr as THREE.BufferAttribute).array;
          if (buf) gpuBytes += buf.byteLength;
        }
      }
    }

    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        const rec = mat as unknown as Record<string, unknown>;
        for (const slot of TEXTURE_SLOTS) {
          const tex = rec[slot];
          if (tex && (tex as THREE.Texture).isTexture) {
            seenTextures.add(tex as THREE.Texture);
          }
        }
      }
    }
  });

  const maxAllowedDim = params.isMobile ? 2048 : 4096;
  let maxTextureDim = 0;
  let downscaledTextureCount = 0;

  for (const tex of seenTextures) {
    const img = tex.image as { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number } | null;
    const w = img ? img.naturalWidth || img.width || 0 : 0;
    const h = img ? img.naturalHeight || img.height || 0 : 0;
    const largest = Math.max(w, h);
    if (largest > maxTextureDim) maxTextureDim = largest;
    if (largest > maxAllowedDim) downscaledTextureCount++;
    if (w > 0 && h > 0) {
      // RGBA8 + ~33% mipmap overhead
      gpuBytes += w * h * 4 * 1.33;
    }
  }

  const estimatedGpuMb = Math.round((gpuBytes / (1024 * 1024)) * 10) / 10;
  const boneMap = mapHumanoidBones(loaded.root, loaded.vrm);
  const detection = boneMap.isHumanoid ? 'rigged-humanoid' : 'static';

  const warningReasons: string[] = [];
  if (params.fileSizeBytes > HEAVY_FILE_BYTES) {
    const mb = (params.fileSizeBytes / (1024 * 1024)).toFixed(1);
    warningReasons.push(`Large file (${mb} MB) may slow down iPad`);
  }
  if (triangleCount > HEAVY_TRIANGLE_COUNT) {
    warningReasons.push(`High detail (${triangleCount.toLocaleString('en-US')} triangles) may affect smoothness`);
  }

  const analysis: ImportAnalysis = {
    filename: params.filename,
    format: loaded.format,
    fileSizeBytes: params.fileSizeBytes,
    triangleCount,
    vertexCount,
    meshCount,
    textureCount: seenTextures.size,
    maxTextureDim,
    downscaledTextureCount,
    estimatedGpuMb,
    detection,
    rigSource: boneMap.isHumanoid && boneMap.rigSource ? boneMap.rigSource : undefined,
    mappedBoneCount: boneMap.mappedBoneCount,
    hasFingers: boneMap.hasFingers,
    heavyWarning: warningReasons.length > 0,
    warningReasons,
  };

  return { analysis, boneMap };
}
