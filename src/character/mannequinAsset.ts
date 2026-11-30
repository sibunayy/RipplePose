import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { quietOnUnload } from '../lifecycle';
import type { HumanBone } from '../rig/humanBones';
import { notify } from '../ui/notify';
import { captureBindData, type BindData, type RigManifest } from './applyBody';

export const MANNEQUIN_URL = `${import.meta.env.BASE_URL}models/mannequin.glb`;
export const MANNEQUIN_RIG_URL = `${import.meta.env.BASE_URL}models/mannequin.rig.json`;

export interface MannequinInstance {
  /** Cloned GLB scene root; `rootScale` is applied here. */
  root: THREE.Object3D;
  mesh: THREE.SkinnedMesh;
  skeleton: THREE.Skeleton;
  bind: BindData;
  boneByHuman: Map<HumanBone, THREE.Bone>;
}

const DEQUANTIZED = 'ripplePoseDequantized';

function toFloat(attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): THREE.Float32BufferAttribute {
  const out = new THREE.Float32BufferAttribute(new Float32Array(attr.count * attr.itemSize), attr.itemSize);
  for (let i = 0; i < attr.count; i++) {
    for (let c = 0; c < attr.itemSize; c++) out.setComponent(i, c, attr.getComponent(i, c));
  }
  out.name = attr.name;
  return out;
}

/**
 * The GLB is `KHR_mesh_quantization`-compressed: positions are normalised int16 and the
 * dequantisation transform lives in the inverse bind matrices. Re-binding with
 * `Skeleton.calculateInverses()` would drop that transform, so bake it into float geometry
 * once and make every inverse bind matrix a plain `inverse(boneWorld)`.
 */
function dequantizeSkinnedMesh(mesh: THREE.SkinnedMesh): void {
  const geo = mesh.geometry;
  if (geo.userData[DEQUANTIZED]) return;
  const sk = mesh.skeleton;
  // Rest-pose skin transform in mesh space; identical for every bone when only quantisation is folded in.
  const skinXf = (i: number) =>
    mesh.bindMatrixInverse.clone().multiply(sk.bones[i]!.matrixWorld).multiply(sk.boneInverses[i]!).multiply(mesh.bindMatrix);
  const s = skinXf(0);
  for (let i = 1; i < sk.bones.length; i++) {
    const e = skinXf(i).elements;
    if (e.some((v, k) => Math.abs(v - s.elements[k]!) > 1e-4)) {
      console.warn('mannequin: inverse bind matrices are not a shared dequantisation; leaving geometry as-is');
      geo.userData[DEQUANTIZED] = true;
      return;
    }
  }
  const linear = new THREE.Matrix3().setFromMatrix4(s);
  const normalM = new THREE.Matrix3().getNormalMatrix(s);
  const k = Math.cbrt(Math.abs(normalM.determinant())) || 1;
  normalM.multiplyScalar(1 / k);

  const pos = toFloat(geo.getAttribute('position'));
  pos.applyMatrix4(s);
  geo.setAttribute('position', pos);
  const nrm = geo.getAttribute('normal');
  if (nrm) {
    const n = toFloat(nrm);
    n.applyMatrix3(normalM);
    geo.setAttribute('normal', n);
  }
  const mp = geo.morphAttributes.position;
  if (mp) geo.morphAttributes.position = mp.map((a) => toFloat(a).applyMatrix3(linear));
  const mn = geo.morphAttributes.normal;
  if (mn) geo.morphAttributes.normal = mn.map((a) => toFloat(a).applyMatrix3(normalM));
  geo.boundingBox = null;
  geo.boundingSphere = null;
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  // IBM' = IBM · bindMatrix · S⁻¹ · bindMatrixInverse keeps every skinned vertex where it was.
  const post = mesh.bindMatrix.clone().multiply(s.clone().invert()).multiply(mesh.bindMatrixInverse);
  sk.boneInverses = sk.boneInverses.map((m) => m.clone().multiply(post));
  geo.userData[DEQUANTIZED] = true;
  mesh.computeBoundingBox();
  mesh.computeBoundingSphere();
}

/** Idempotent one-time preparation of the cached GLB scene, before any instance is cloned. */
export function prepareMannequinSource(scene: THREE.Object3D): void {
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) dequantizeSkinnedMesh(o as THREE.SkinnedMesh);
  });
}

export function createMannequinMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: '#b9b4ad', roughness: 0.85, metalness: 0 });
}

/** Clones the source with its own skeleton, material and bind data. */
export function createMannequinInstance(source: THREE.Object3D, manifest: RigManifest): MannequinInstance {
  prepareMannequinSource(source);
  const root = cloneSkinned(source);
  let mesh: THREE.SkinnedMesh | undefined;
  root.traverse((o) => {
    if (!mesh && (o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh;
  });
  if (!mesh) throw new Error('mannequin: no skinned mesh in GLB');
  const skeleton = mesh.skeleton;
  // Skeleton.clone() shares the boneInverses array; calculateInverses() would clear the source's.
  skeleton.boneInverses = skeleton.boneInverses.map((m) => m.clone());
  mesh.material = createMannequinMaterial();
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false; // skinned bounds are stale once posed

  const byName = new Map(skeleton.bones.map((b) => [b.name, b]));
  const boneByHuman = new Map<HumanBone, THREE.Bone>();
  for (const [human, node] of Object.entries(manifest.bones) as [HumanBone, string][]) {
    const bone = byName.get(node);
    if (bone) boneByHuman.set(human, bone);
  }
  const bind = captureBindData(root, skeleton, [mesh]);
  return { root, mesh, skeleton, bind, boneByHuman };
}

export const MANNEQUIN_LOAD_ERROR = "Couldn't load the mannequin — check your connection and reload.";

function reportLoadFailure(what: string) {
  return (err: unknown) => {
    console.error(`RipplePose: the mannequin ${what} failed to load.`, err);
    notify(MANNEQUIN_LOAD_ERROR);
  };
}

let manifestPromise: Promise<RigManifest> | undefined;

/**
 * Fetches (once) the rig manifest that sits next to the GLB. A failed fetch is not cached: the
 * next call tries again. A fetch aborted by the page unloading never settles and reports nothing.
 */
export function loadRigManifest(): Promise<RigManifest> {
  if (!manifestPromise) {
    const p = quietOnUnload(
      fetch(MANNEQUIN_RIG_URL).then((r) => {
        if (!r.ok) throw new Error(`mannequin rig: HTTP ${r.status}`);
        return r.json() as Promise<RigManifest>;
      }),
      reportLoadFailure('rig manifest'),
    );
    manifestPromise = p;
    p.catch(() => {
      if (manifestPromise === p) manifestPromise = undefined;
    });
  }
  return manifestPromise;
}

let gltfPromise: Promise<GLTF> | undefined;

/** Loads (once) the mannequin GLB (meshopt + quantized). Same failure rules as loadRigManifest. */
export function loadMannequinGltf(): Promise<GLTF> {
  if (!gltfPromise) {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const p = quietOnUnload(loader.loadAsync(MANNEQUIN_URL), reportLoadFailure('model'));
    gltfPromise = p;
    p.catch(() => {
      if (gltfPromise === p) gltfPromise = undefined;
    });
  }
  return gltfPromise;
}
