import type * as THREE from 'three';
import type { HumanBone } from '../rig/humanBones';

export type ImportedModelFormat = 'glb' | 'gltf' | 'vrm' | 'fbx' | 'obj' | 'dae' | 'zip';

export const ACCEPTED_MODEL_EXTENSIONS = '.glb,.gltf,.vrm,.fbx,.obj,.dae,.zip';

export type RigSourceKind = 'vrm1' | 'vrm0' | 'mixamo' | 'rigify' | 'generic' | 'autorig';

export interface VrmExtensionData {
  version: '1.0' | '0.x';
  humanBones: Partial<Record<HumanBone, THREE.Object3D>>;
}

export interface LoadedRawModel {
  root: THREE.Group;
  format: ImportedModelFormat;
  vrm?: VrmExtensionData;
  warnings: string[];
}

export interface BoneMapResult {
  rigSource: Exclude<RigSourceKind, 'autorig'> | null;
  bones: Partial<Record<HumanBone, THREE.Bone>>;
  mappedBoneCount: number;
  hasFingers: boolean;
  isHumanoid: boolean;
}

export interface ImportAnalysis {
  filename: string;
  format: ImportedModelFormat;
  fileSizeBytes: number;
  triangleCount: number;
  vertexCount: number;
  meshCount: number;
  textureCount: number;
  maxTextureDim: number;
  downscaledTextureCount: number;
  estimatedGpuMb: number;
  detection: 'rigged-humanoid' | 'static';
  rigSource?: Exclude<RigSourceKind, 'autorig'>;
  mappedBoneCount: number;
  hasFingers: boolean;
  heavyWarning: boolean;
  warningReasons: string[];
}

export const MAX_IMPORT_FILE_BYTES = 80 * 1024 * 1024;
export const HEAVY_FILE_BYTES = 25 * 1024 * 1024;
export const HEAVY_TRIANGLE_COUNT = 100_000;

const FORMAT_BY_EXT: Record<string, ImportedModelFormat> = {
  glb: 'glb',
  gltf: 'gltf',
  vrm: 'vrm',
  fbx: 'fbx',
  obj: 'obj',
  dae: 'dae',
  zip: 'zip',
};

export function detectModelFormat(filename: string): ImportedModelFormat | null {
  const trimmed = filename.trim();
  const dot = trimmed.lastIndexOf('.');
  if (dot < 0 || dot === trimmed.length - 1) return null;
  const ext = trimmed.slice(dot + 1).toLowerCase();
  return FORMAT_BY_EXT[ext] ?? null;
}
