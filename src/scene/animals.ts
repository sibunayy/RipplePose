import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import catRigJson from '../../public/models/animal-cat.rig.json';
import dogRigJson from '../../public/models/animal-dog.rig.json';
import birdRigJson from '../../public/models/animal-bird.rig.json';
import horseRigJson from '../../public/models/animal-horse.rig.json';
import type { AnimalSpecies, Quat, Vec3 } from '../doc/types';
import { quietOnUnload } from '../lifecycle';
import { decomposeSwingTwist } from '../rig/jointLimits';
import { notify } from '../ui/notify';

export interface AnimalBoneDef {
  name: string;
  label: string;
  node: string;
  parent: string | null;
  position: Vec3;
  restQuat?: Quat;
  limit?: { swingX: number; swingZ: number; twist: number };
}

export interface AnimalPreset {
  id: string;
  label: string;
  pose: Partial<Record<string, Quat>>;
}

export interface AnimalRigManifest {
  version: number;
  species: AnimalSpecies;
  label: string;
  description: string;
  normalize: {
    scale: number;
    rotationY: number;
    offsetY: number;
  };
  defaultPose?: Partial<Record<string, Quat>>;
  bones: readonly AnimalBoneDef[];
  presets: readonly AnimalPreset[];
}

export interface AnimalInstance {
  species: AnimalSpecies;
  root: THREE.Group;
  bones: THREE.Bone[];
  boneByName: Record<string, THREE.Bone>;
  restQuats: Map<string, THREE.Quaternion>;
  triangleCount: number;
  meshes: THREE.SkinnedMesh[];
  applyPose: (pose: Partial<Record<string, Quat>>) => void;
  computeBounds: (out?: THREE.Box3) => THREE.Box3;
  dispose: () => void;
}

export const ANIMAL_RIGS: Record<AnimalSpecies, AnimalRigManifest> = {
  cat: catRigJson as unknown as AnimalRigManifest,
  dog: dogRigJson as unknown as AnimalRigManifest,
  bird: birdRigJson as unknown as AnimalRigManifest,
  horse: horseRigJson as unknown as AnimalRigManifest,
};

export const ANIMAL_SPECIES_LIST: readonly AnimalRigManifest[] = [
  ANIMAL_RIGS.cat,
  ANIMAL_RIGS.dog,
  ANIMAL_RIGS.bird,
  ANIMAL_RIGS.horse,
];

const cleanZero = (n: number): number => (Math.abs(n) < 1e-10 ? 0 : Number(n.toFixed(6)));

function normalizeQuatTuple(q: Quat): Quat {
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  if (!Number.isFinite(len) || len < 1e-12) return [0, 0, 0, 1];
  const inv = 1 / len;
  return [cleanZero(q[0] * inv), cleanZero(q[1] * inv), cleanZero(q[2] * inv), cleanZero(q[3] * inv)];
}

// ============================================================================
// Joint Limit Clamping
// ============================================================================

export function clampAnimalBone(species: AnimalSpecies, boneName: string, q: Quat): Quat {
  const nq = normalizeQuatTuple(q);
  const manifest = ANIMAL_RIGS[species];
  const def = manifest?.bones.find((b) => b.name === boneName);
  const lim = def?.limit;
  if (!lim) return nq;

  const { swing, twistAngle } = decomposeSwingTwist(nq, [0, 1, 0]);
  const sign = swing[3] < 0 ? -1 : 1;
  const sx = swing[0] * sign;
  const sz = swing[2] * sign;
  const sw = swing[3] * sign;
  const sLen = Math.hypot(sx, sz);

  let csx = sx;
  let csz = sz;
  let csw = sw;

  if (sLen >= 1e-12) {
    const theta = 2 * Math.atan2(sLen, sw);
    const ux = -sz / sLen;
    const uz = sx / sLen;
    let maxTheta: number;
    if (Math.abs(ux) < 1e-12) maxTheta = lim.swingZ;
    else if (Math.abs(uz) < 1e-12) maxTheta = lim.swingX;
    else if (lim.swingX <= 0 || lim.swingZ <= 0) maxTheta = 0;
    else maxTheta = 1 / Math.hypot(ux / lim.swingX, uz / lim.swingZ);

    if (theta > maxTheta) {
      if (maxTheta <= 0) {
        csx = 0;
        csz = 0;
        csw = 1;
      } else {
        const half = maxTheta * 0.5;
        const scale = Math.sin(half) / sLen;
        csx = sx * scale;
        csz = sz * scale;
        csw = Math.cos(half);
      }
    }
  }

  const clampedTwist = Math.max(-lim.twist, Math.min(lim.twist, twistAngle));
  const halfT = clampedTwist * 0.5;
  const qSwing = new THREE.Quaternion(csx, 0, csz, csw).normalize();
  const qTwist = new THREE.Quaternion(0, Math.sin(halfT), 0, Math.cos(halfT));
  const combined = qSwing.multiply(qTwist).normalize();
  return [cleanZero(combined.x), cleanZero(combined.y), cleanZero(combined.z), cleanZero(combined.w)];
}

// ============================================================================
// GLB Asset Loading & Instance Builder
// ============================================================================

export const animalGlbUrl = (species: AnimalSpecies): string =>
  `${import.meta.env.BASE_URL}models/animal-${species}.glb`;

export const ANIMAL_LOAD_ERROR = "Couldn't load the animal model — check your connection and reload.";

const gltfCache = new Map<AnimalSpecies, Promise<GLTF>>();

/** Loads (and caches) a Quaternius CC0 animal GLB. Failed loads are not cached so retries work. */
export function loadAnimalGltf(species: AnimalSpecies): Promise<GLTF> {
  const existing = gltfCache.get(species);
  if (existing) return existing;

  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const p = quietOnUnload(loader.loadAsync(animalGlbUrl(species)), (err) => {
    console.error(`RipplePose: animal "${species}" failed to load.`, err);
    notify(ANIMAL_LOAD_ERROR);
  });
  gltfCache.set(species, p);
  p.catch(() => {
    if (gltfCache.get(species) === p) gltfCache.delete(species);
  });
  return p;
}

const _tmpBox = new THREE.Box3();

/**
 * Clones a loaded GLTF scene into a self-contained, independently disposable `AnimalInstance`
 * normalized to `+Z` forward, realistic human-companion metre height, and grounded at `y = 0`.
 */
export function buildAnimalRigInstance(species: AnimalSpecies, sourceScene: THREE.Object3D): AnimalInstance {
  const manifest = ANIMAL_RIGS[species];
  const root = new THREE.Group();
  root.name = `animal-${species}`;

  const normGroup = new THREE.Group();
  normGroup.name = `animal-${species}-norm`;
  normGroup.position.set(0, manifest.normalize.offsetY, 0);
  normGroup.rotation.set(0, manifest.normalize.rotationY, 0);
  normGroup.scale.setScalar(manifest.normalize.scale);
  root.add(normGroup);

  const cloned = cloneSkinned(sourceScene);
  normGroup.add(cloned);

  const clonedGeometries: THREE.BufferGeometry[] = [];
  const clonedMaterials: THREE.Material[] = [];
  const skeletons: THREE.Skeleton[] = [];
  const meshes: THREE.SkinnedMesh[] = [];
  const sceneBonesByNodeName = new Map<string, THREE.Bone>();

  let triangleCount = 0;

  cloned.traverse((obj) => {
    if ((obj as THREE.Bone).isBone && obj.name) {
      sceneBonesByNodeName.set(obj.name, obj as THREE.Bone);
    }
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      const geo = m.geometry.clone();
      m.geometry = geo;
      clonedGeometries.push(geo);

      triangleCount += geo.index ? geo.index.count / 3 : geo.attributes.position.count / 3;

      if (Array.isArray(m.material)) {
        const mats = m.material.map((mat) => mat.clone());
        m.material = mats;
        clonedMaterials.push(...mats);
      } else if (m.material) {
        const mat = m.material.clone();
        m.material = mat;
        clonedMaterials.push(mat);
      }

      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;

      if ((m as THREE.SkinnedMesh).isSkinnedMesh) {
        const sm = m as THREE.SkinnedMesh;
        sm.skeleton.boneInverses = sm.skeleton.boneInverses.map((inv) => inv.clone());
        skeletons.push(sm.skeleton);
        meshes.push(sm);
        for (const b of sm.skeleton.bones) {
          if (b.name) sceneBonesByNodeName.set(b.name, b);
        }
      }
    }
  });

  const bones: THREE.Bone[] = [];
  const boneByName: Record<string, THREE.Bone> = {};
  const restQuats = new Map<string, THREE.Quaternion>();

  for (const def of manifest.bones) {
    const bone =
      sceneBonesByNodeName.get(def.node) ??
      sceneBonesByNodeName.get(THREE.PropertyBinding.sanitizeNodeName(def.node));
    if (!bone) {
      throw new Error(`Animal rig "${species}": missing joint node "${def.node}" for "${def.name}"`);
    }
    // Expose semantic name on the Bone object so getAnimalJointScreenPoints reports semantic names.
    bone.name = def.name;
    restQuats.set(def.name, bone.quaternion.clone());
    boneByName[def.name] = bone;
    bones.push(bone);
  }

  const tmpPoseQ = new THREE.Quaternion();
  const applyPose = (pose: Partial<Record<string, Quat>>) => {
    for (const def of manifest.bones) {
      const bone = boneByName[def.name]!;
      const rest = restQuats.get(def.name)!;
      const pq = pose[def.name];
      if (pq) {
        const len = Math.hypot(pq[0], pq[1], pq[2], pq[3]);
        if (Number.isFinite(len) && len > 1e-12) {
          tmpPoseQ.set(pq[0] / len, pq[1] / len, pq[2] / len, pq[3] / len);
          bone.quaternion.copy(rest).multiply(tmpPoseQ);
        } else {
          bone.quaternion.copy(rest);
        }
      } else {
        bone.quaternion.copy(rest);
      }
    }
    root.updateMatrixWorld(true);
  };

  const computeBounds = (out: THREE.Box3 = new THREE.Box3()): THREE.Box3 => {
    root.updateMatrixWorld(true);
    out.makeEmpty();
    for (const sm of meshes) {
      sm.updateWorldMatrix(true, false);
      sm.computeBoundingBox();
      if (sm.boundingBox) {
        _tmpBox.copy(sm.boundingBox).applyMatrix4(sm.matrixWorld);
        out.union(_tmpBox);
      }
    }
    return out;
  };

  root.updateMatrixWorld(true);

  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const g of clonedGeometries) g.dispose();
    for (const mat of clonedMaterials) mat.dispose();
    for (const sk of skeletons) sk.dispose();
  };

  return {
    species,
    root,
    bones,
    boneByName,
    restQuats,
    triangleCount,
    meshes,
    applyPose,
    computeBounds,
    dispose,
  };
}

/** Loads the cached GLB for `species` and clones a fresh `AnimalInstance`. */
export async function loadAnimalRigInstance(species: AnimalSpecies): Promise<AnimalInstance> {
  const gltf = await loadAnimalGltf(species);
  return buildAnimalRigInstance(species, gltf.scene);
}
