import * as THREE from 'three';
import type { HumanBone } from '../rig/humanBones';
import {
  type ImportedModelFormat,
  type LoadedRawModel,
  MAX_IMPORT_FILE_BYTES,
  type VrmExtensionData,
} from './types';

const VRM0_BONE_REMAP: Record<string, HumanBone> = {
  hips: 'hips',
  spine: 'spine',
  chest: 'chest',
  upperChest: 'upperChest',
  neck: 'neck',
  head: 'head',
  leftShoulder: 'leftShoulder',
  leftUpperArm: 'leftUpperArm',
  leftLowerArm: 'leftLowerArm',
  leftHand: 'leftHand',
  rightShoulder: 'rightShoulder',
  rightUpperArm: 'rightUpperArm',
  rightLowerArm: 'rightLowerArm',
  rightHand: 'rightHand',
  leftUpperLeg: 'leftUpperLeg',
  leftLowerLeg: 'leftLowerLeg',
  leftFoot: 'leftFoot',
  leftToes: 'leftToes',
  rightUpperLeg: 'rightUpperLeg',
  rightLowerLeg: 'rightLowerLeg',
  rightFoot: 'rightFoot',
  rightToes: 'rightToes',
  leftThumbProximal: 'leftThumbMetacarpal',
  leftThumbIntermediate: 'leftThumbProximal',
  leftThumbDistal: 'leftThumbDistal',
  leftIndexProximal: 'leftIndexProximal',
  leftIndexIntermediate: 'leftIndexIntermediate',
  leftIndexDistal: 'leftIndexDistal',
  leftMiddleProximal: 'leftMiddleProximal',
  leftMiddleIntermediate: 'leftMiddleIntermediate',
  leftMiddleDistal: 'leftMiddleDistal',
  leftRingProximal: 'leftRingProximal',
  leftRingIntermediate: 'leftRingIntermediate',
  leftRingDistal: 'leftRingDistal',
  leftLittleProximal: 'leftLittleProximal',
  leftLittleIntermediate: 'leftLittleIntermediate',
  leftLittleDistal: 'leftLittleDistal',
  rightThumbProximal: 'rightThumbMetacarpal',
  rightThumbIntermediate: 'rightThumbProximal',
  rightThumbDistal: 'rightThumbDistal',
  rightIndexProximal: 'rightIndexProximal',
  rightIndexIntermediate: 'rightIndexIntermediate',
  rightIndexDistal: 'rightIndexDistal',
  rightMiddleProximal: 'rightMiddleProximal',
  rightMiddleIntermediate: 'rightMiddleIntermediate',
  rightMiddleDistal: 'rightMiddleDistal',
  rightRingProximal: 'rightRingProximal',
  rightRingIntermediate: 'rightRingIntermediate',
  rightRingDistal: 'rightRingDistal',
  rightLittleProximal: 'rightLittleProximal',
  rightLittleIntermediate: 'rightLittleIntermediate',
  rightLittleDistal: 'rightLittleDistal',
};

function toExactArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  return buf as ArrayBuffer;
}

function validateGltfJson(
  json: { buffers?: Array<{ uri?: string }>; images?: Array<{ uri?: string }> },
  extLabel: string,
): void {
  const hasExternalBuffer = (json.buffers ?? []).some(
    (b) => typeof b.uri === 'string' && !b.uri.startsWith('data:'),
  );
  const hasExternalImage = (json.images ?? []).some(
    (img) => typeof img.uri === 'string' && !img.uri.startsWith('data:'),
  );

  if (hasExternalBuffer || hasExternalImage) {
    throw new Error(
      `This ${extLabel} file relies on external texture/bin files — please export as a single embedded .glb file instead.`,
    );
  }
}

function validateEmbeddedGltf(bytes: Uint8Array): void {
  const text = new TextDecoder('utf-8').decode(bytes);
  let json: { buffers?: Array<{ uri?: string }>; images?: Array<{ uri?: string }> };
  try {
    json = JSON.parse(text) as { buffers?: Array<{ uri?: string }>; images?: Array<{ uri?: string }> };
  } catch {
    throw new Error("This .gltf file couldn't be read — it doesn't contain valid JSON.");
  }
  validateGltfJson(json, '.gltf');
}

const GLB_MAGIC = 0x46546c67; // 'glTF'
const GLB_CHUNK_JSON = 0x4e4f534a; // 'JSON'

function validateGlbJsonChunk(bytes: Uint8Array, extLabel: string): void {
  if (bytes.byteLength < 20) return;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== GLB_MAGIC) return;

  const chunkLength = view.getUint32(12, true);
  const chunkType = view.getUint32(16, true);
  if (chunkType !== GLB_CHUNK_JSON || 20 + chunkLength > bytes.byteLength) return;

  const jsonBytes = bytes.subarray(20, 20 + chunkLength);
  const text = new TextDecoder('utf-8').decode(jsonBytes);
  let json: { buffers?: Array<{ uri?: string }>; images?: Array<{ uri?: string }> };
  try {
    json = JSON.parse(text) as { buffers?: Array<{ uri?: string }>; images?: Array<{ uri?: string }> };
  } catch {
    throw new Error(`This ${extLabel} file couldn't be read — its JSON chunk is invalid.`);
  }
  validateGltfJson(json, extLabel);
}

async function extractVrmExtension(
  gltf: {
    parser?: {
      json?: {
        extensions?: {
          VRMC_vrm?: {
            humanoid?: {
              humanBones?: Record<string, { node?: number }>;
            };
          };
          VRM?: {
            humanoid?: {
              humanBones?: Array<{ bone?: string; node?: number }>;
            };
          };
        };
      };
      getDependency?: (type: string, index: number) => Promise<THREE.Object3D>;
    };
  },
): Promise<VrmExtensionData | undefined> {
  const ext = gltf.parser?.json?.extensions;
  const getDep = gltf.parser?.getDependency?.bind(gltf.parser);
  if (!ext || !getDep) return undefined;

  // Priority 1: VRM 1.0 (VRMC_vrm)
  const vrm1Bones = ext.VRMC_vrm?.humanoid?.humanBones;
  if (vrm1Bones && typeof vrm1Bones === 'object') {
    const humanBones: Partial<Record<HumanBone, THREE.Object3D>> = {};
    const entries = Object.entries(vrm1Bones);
    await Promise.all(
      entries.map(async ([boneName, def]) => {
        if (typeof def?.node === 'number') {
          try {
            const node = await getDep('node', def.node);
            if (node) {
              humanBones[boneName as HumanBone] = node;
            }
          } catch {
            // Skip unresolvable node index
          }
        }
      }),
    );
    if (Object.keys(humanBones).length > 0) {
      return { version: '1.0', humanBones };
    }
  }

  // Priority 2: VRM 0.x (VRM)
  const vrm0Bones = ext.VRM?.humanoid?.humanBones;
  if (Array.isArray(vrm0Bones)) {
    const humanBones: Partial<Record<HumanBone, THREE.Object3D>> = {};
    await Promise.all(
      vrm0Bones.map(async (entry) => {
        if (typeof entry?.bone === 'string' && typeof entry?.node === 'number') {
          const mapped = VRM0_BONE_REMAP[entry.bone];
          if (!mapped) return;
          try {
            const node = await getDep('node', entry.node);
            if (node) {
              humanBones[mapped] = node;
            }
          } catch {
            // Skip unresolvable node index
          }
        }
      }),
    );
    if (Object.keys(humanBones).length > 0) {
      return { version: '0.x', humanBones };
    }
  }

  return undefined;
}

function wrapInGroup(obj: THREE.Object3D): THREE.Group {
  if ((obj as THREE.Group).isGroup) {
    return obj as THREE.Group;
  }
  const group = new THREE.Group();
  group.add(obj);
  return group;
}

export async function loadModelFromBytes(
  bytes: Uint8Array,
  format: ImportedModelFormat,
  filename?: string,
): Promise<LoadedRawModel> {
  const label = filename ?? `model.${format}`;

  if (bytes.byteLength === 0) {
    throw new Error(`"${label}" is empty — please choose a valid 3D model file.`);
  }
  if (bytes.byteLength > MAX_IMPORT_FILE_BYTES) {
    const mb = (bytes.byteLength / (1024 * 1024)).toFixed(1);
    const maxMb = Math.round(MAX_IMPORT_FILE_BYTES / (1024 * 1024));
    throw new Error(`"${label}" is too large (${mb} MB). Maximum supported file size is ${maxMb} MB.`);
  }

  const warnings: string[] = [];

  if (format === 'glb' || format === 'gltf' || format === 'vrm') {
    if (format === 'gltf') {
      validateEmbeddedGltf(bytes);
    } else {
      validateGlbJsonChunk(bytes, `.${format}`);
    }

    const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
      import('three/examples/jsm/loaders/GLTFLoader.js'),
      import('three/examples/jsm/libs/meshopt_decoder.module.js'),
    ]);

    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const arrayBuffer = toExactArrayBuffer(bytes);

    const gltf = await new Promise<Awaited<ReturnType<typeof loader.parseAsync>>>((resolve, reject) => {
      loader.parse(
        arrayBuffer,
        '',
        (res) => resolve(res),
        (err) => reject(err instanceof Error ? err : new Error(String(err))),
      );
    });

    const vrm = await extractVrmExtension(gltf);
    const root = wrapInGroup(gltf.scene);
    return { root, format, vrm, warnings };
  }

  if (format === 'fbx') {
    const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
    const loader = new FBXLoader();
    const arrayBuffer = toExactArrayBuffer(bytes);
    const parsed = loader.parse(arrayBuffer, '');
    return { root: wrapInGroup(parsed), format, warnings };
  }

  if (format === 'obj') {
    const { OBJLoader } = await import('three/examples/jsm/loaders/OBJLoader.js');
    const loader = new OBJLoader();
    const text = new TextDecoder('utf-8').decode(bytes);
    const parsed = loader.parse(text);
    return { root: wrapInGroup(parsed), format, warnings };
  }

  throw new Error(`Unsupported model format: ${String(format)}`);
}
