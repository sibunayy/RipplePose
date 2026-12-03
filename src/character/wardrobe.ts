import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { ClothingBottom, ClothingOuter, ClothingTop, HairStyle } from '../doc/types';
import { DEFAULT_HAIR_COLOR, DEFAULT_WEARABLES } from '../doc/defaults';
import { buildCapeMesh, refitCapeMesh } from './clothing';
import { prepareSkinnedSource } from './dequantize';

export type WardrobeSlot = 'top' | 'bottom' | 'outer' | 'hair' | 'hat' | 'glasses';
export type WardrobeCategory = 'clothing' | 'hair';

export interface WardrobeAssetData {
  id: string;
  category: WardrobeCategory;
  vertexCount: number;
  basePositions: Float32Array;
  baseNormals: Float32Array | null;
  indices: Uint16Array | Uint32Array | null;
  skinIndices: Uint16Array;
  skinWeights: Float32Array;
  jointNames: string[];
}

export interface WardrobeBinding {
  /** 4 nearest mannequin rest-vertex indices per garment vertex (stride 4). */
  indices: Int32Array;
  /** Normalized inverse-distance weights per garment vertex (stride 4). */
  weights: Float32Array;
  /** Unit outward direction from nearest mannequin rest vertex to garment rest vertex (stride 3). */
  outwardDirs?: Float32Array;
  /** Rest distance (metres) from nearest mannequin rest vertex to garment rest vertex (stride 1). */
  restDists?: Float32Array;
}

export interface WardrobeSelection {
  top: ClothingTop;
  bottom: ClothingBottom;
  outer: ClothingOuter;
  hair: HairStyle;
  hat: boolean;
  glasses: boolean;
}

export interface WardrobeColors {
  clothing: string;
  hair: string;
  hat: string;
  glasses: string;
}

export interface WardrobeEntry {
  slot: WardrobeSlot;
  id: string;
  mesh: THREE.SkinnedMesh;
  basePositions?: Float32Array;
  baseNormals?: Float32Array | null;
  binding?: WardrobeBinding;
  isGlasses?: boolean;
  isCape?: boolean;
}

export interface WardrobeInstance {
  group: THREE.Group;
  entries: WardrobeEntry[];
  meshes: THREE.SkinnedMesh[];
}

/** Exact IDs shipped under `public/models/clothing/` and `public/models/hair/`. */
export const WARDROBE_CLOTHING_IDS = ['tee', 'sweater', 'jacket', 'shorts', 'pants', 'skirt', 'hat'] as const;
export const WARDROBE_HAIR_IDS = [
  'short-clean',
  'short-messy',
  'medium-clean',
  'medium-messy',
  'long-clean',
  'long-messy',
  'ponytail-short',
  'ponytail-long',
] as const;

export function wardrobeAssetUrl(category: WardrobeCategory, id: string): string {
  const base = import.meta.env.BASE_URL ?? '/';
  return `${base}models/${category}/${id}.glb`;
}

/** Fallback aliases between MakeHuman bone names and VRM canonical names. */
const MAKEHUMAN_TO_VRM: Record<string, string> = {
  pelvis: 'hips',
  spine_01: 'spine',
  spine_02: 'chest',
  spine_03: 'upperChest',
  neck_01: 'neck',
  head: 'head',
  clavicle_l: 'leftShoulder',
  clavicle_r: 'rightShoulder',
  upperarm_l: 'leftUpperArm',
  upperarm_r: 'rightUpperArm',
  lowerarm_l: 'leftLowerArm',
  lowerarm_r: 'rightLowerArm',
  hand_l: 'leftHand',
  hand_r: 'rightHand',
  thigh_l: 'leftUpperLeg',
  thigh_r: 'rightUpperLeg',
  calf_l: 'leftLowerLeg',
  calf_r: 'rightLowerLeg',
  foot_l: 'leftFoot',
  foot_r: 'rightFoot',
  ball_l: 'leftToes',
  ball_r: 'rightToes',
};

const assetPromiseCache = new Map<string, Promise<WardrobeAssetData>>();

function extractAttributeFloats(
  attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
): Float32Array {
  const out = new Float32Array(attr.count * attr.itemSize);
  for (let i = 0; i < attr.count; i++) {
    for (let c = 0; c < attr.itemSize; c++) {
      out[i * attr.itemSize + c] = attr.getComponent(i, c);
    }
  }
  return out;
}

function extractSkinIndices(
  attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
): Uint16Array {
  const out = new Uint16Array(attr.count * 4);
  for (let i = 0; i < attr.count; i++) {
    for (let c = 0; c < 4; c++) {
      out[i * 4 + c] = Math.max(0, Math.round(attr.getComponent(i, c)));
    }
  }
  return out;
}

const IDENTITY_MAT4 = new THREE.Matrix4();

function extractWardrobeAsset(
  scene: THREE.Object3D,
  category: WardrobeCategory,
  id: string,
): WardrobeAssetData {
  scene.updateMatrixWorld(true);
  prepareSkinnedSource(scene);

  let mesh: THREE.SkinnedMesh | undefined;
  scene.traverse((o) => {
    if (!mesh && (o as THREE.SkinnedMesh).isSkinnedMesh) {
      mesh = o as THREE.SkinnedMesh;
    }
  });
  if (!mesh) {
    throw new Error(`wardrobe(${category}/${id}): no SkinnedMesh found in GLB`);
  }

  const geo = mesh.geometry;
  const posAttr = geo.getAttribute('position');
  const nrmAttr = geo.getAttribute('normal');
  const siAttr = geo.getAttribute('skinIndex');
  const swAttr = geo.getAttribute('skinWeight');
  if (!posAttr || !siAttr || !swAttr) {
    throw new Error(`wardrobe(${category}/${id}): missing required skinned attributes`);
  }

  const basePositions = extractAttributeFloats(posAttr);
  const baseNormals = nrmAttr ? extractAttributeFloats(nrmAttr) : null;
  const skinIndices = extractSkinIndices(siAttr);
  const skinWeights = extractAttributeFloats(swAttr);

  // If the wardrobe mesh node carries a non-identity world matrix inside its GLB, bake it
  // into metric root space so coordinates always match the mannequin's metric bind space 1:1.
  mesh.updateWorldMatrix(true, false);
  if (!mesh.matrixWorld.equals(IDENTITY_MAT4)) {
    const v = new THREE.Vector3();
    const count = posAttr.count;
    for (let i = 0, o = 0; i < count; i++, o += 3) {
      v.set(basePositions[o]!, basePositions[o + 1]!, basePositions[o + 2]!).applyMatrix4(mesh.matrixWorld);
      basePositions[o] = v.x;
      basePositions[o + 1] = v.y;
      basePositions[o + 2] = v.z;
    }
    if (baseNormals) {
      const nMat = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
      for (let i = 0, o = 0; i < count; i++, o += 3) {
        v.set(baseNormals[o]!, baseNormals[o + 1]!, baseNormals[o + 2]!).applyMatrix3(nMat).normalize();
        baseNormals[o] = v.x;
        baseNormals[o + 1] = v.y;
        baseNormals[o + 2] = v.z;
      }
    }
  }

  const idxAttr = geo.getIndex();
  let indices: Uint16Array | Uint32Array | null = null;
  if (idxAttr) {
    const arr = idxAttr.array;
    indices =
      arr instanceof Uint32Array ? new Uint32Array(arr) : new Uint16Array(arr);
  }

  const extrasJoints = mesh.userData?.jointNames;
  const jointNames: string[] = Array.isArray(extrasJoints) && extrasJoints.every((n) => typeof n === 'string')
    ? [...extrasJoints]
    : mesh.skeleton.bones.map((b) => b.name);

  // Release temporary loader GPU buffers immediately; we keep plain typed arrays in memory.
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry?.dispose();
    if (Array.isArray(m.material)) {
      for (const mat of m.material) mat.dispose();
    } else if (m.material) {
      m.material.dispose();
    }
  });

  return {
    id,
    category,
    vertexCount: posAttr.count,
    basePositions,
    baseNormals,
    indices,
    skinIndices,
    skinWeights,
    jointNames,
  };
}

/** Loads and caches a CC0 sculpted clothing or hair GLB in exact mannequin bind space. */
export function loadWardrobeAsset(
  category: WardrobeCategory,
  id: string,
): Promise<WardrobeAssetData> {
  const url = wardrobeAssetUrl(category, id);
  const cached = assetPromiseCache.get(url);
  if (cached) return cached;

  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const promise = loader
    .loadAsync(url)
    .then((gltf) => extractWardrobeAsset(gltf.scene, category, id));

  assetPromiseCache.set(url, promise);
  promise.catch(() => {
    if (assetPromiseCache.get(url) === promise) {
      assetPromiseCache.delete(url);
    }
  });
  return promise;
}

/** Remaps source `JOINTS_0` indices onto the exact indices of `targetBones`. */
export function remapSkinIndices(
  sourceSkinIndices: Uint16Array,
  sourceJointNames: readonly string[],
  targetBones: readonly THREE.Bone[],
): Uint16Array {
  const boneIndexByName = new Map<string, number>();
  for (let i = 0; i < targetBones.length; i++) {
    boneIndexByName.set(targetBones[i]!.name, i);
  }

  const remap = new Uint16Array(Math.max(1, sourceJointNames.length));
  for (let i = 0; i < sourceJointNames.length; i++) {
    const name = sourceJointNames[i]!;
    let mapped = boneIndexByName.get(name);
    if (mapped === undefined) {
      const alias = MAKEHUMAN_TO_VRM[name];
      if (alias) mapped = boneIndexByName.get(alias);
    }
    remap[i] = mapped ?? 0;
  }

  const out = new Uint16Array(sourceSkinIndices.length);
  const remapLen = remap.length;
  for (let i = 0; i < sourceSkinIndices.length; i++) {
    const srcIdx = sourceSkinIndices[i]!;
    out[i] = srcIdx < remapLen ? remap[srcIdx]! : 0;
  }
  return out;
}

/* ---------- Spatial-Grid Nearest-Vertex Binding & Body-Morph Fitting ---------- */

const GRID_CELL = 0.04; // 4 cm cells for fast <2ms lookup across ~13k mannequin vertices
const IDW_EPS_SQ = 0.015 * 0.015; // 1.5 cm smoothing radius prevents micro-seams on loose hems

interface SpatialGrid {
  invCell: number;
  cells: Map<number, number[]>;
  count: number;
}

const spatialGridCache = new WeakMap<Float32Array, SpatialGrid>();
const bindingCache = new WeakMap<Float32Array, WeakMap<Float32Array, Map<string, WardrobeBinding>>>();

function hashCell(cx: number, cy: number, cz: number): number {
  // Coordinates lie well within [-500..500] cells (~±20m), so 10-bit packing is collision-free.
  return ((cx + 512) & 0x3ff) | (((cy + 512) & 0x3ff) << 10) | (((cz + 512) & 0x3ff) << 20);
}

function getSpatialGrid(positions: Float32Array): SpatialGrid {
  const cached = spatialGridCache.get(positions);
  if (cached) return cached;

  const invCell = 1 / GRID_CELL;
  const cells = new Map<number, number[]>();
  const count = Math.floor(positions.length / 3);
  for (let v = 0, o = 0; v < count; v++, o += 3) {
    const cx = Math.floor(positions[o]! * invCell);
    const cy = Math.floor(positions[o + 1]! * invCell);
    const cz = Math.floor(positions[o + 2]! * invCell);
    const key = hashCell(cx, cy, cz);
    let bucket = cells.get(key);
    if (!bucket) {
      bucket = [];
      cells.set(key, bucket);
    }
    bucket.push(v);
  }

  const grid: SpatialGrid = { invCell, cells, count };
  spatialGridCache.set(positions, grid);
  return grid;
}

/**
 * Checks whether mannequin rest vertex `v` is an anatomically valid morph donor for a garment
 * vertex `(gx, gy)` in the given `slot`:
 *  - Bottoms below crotch (`gy < 0.78`): strict L/R leg side isolation (`x > 0.004` -> `mx >= 0`, `x < -0.004` -> `mx <= 0`).
 *  - Tops on sleeves (`|gx| > 0.20, gy > 0.92`): prefer same-side arm vertices (`|mx| > 0.15`).
 *  - Tops on core torso (`|gx| < 0.145, gy < 1.26`): prefer torso vertices (`|mx| < 0.18`).
 */
function isCompatibleDonor(
  slot: WardrobeSlot | undefined,
  gx: number,
  gy: number,
  mx: number,
): boolean {
  if (slot === 'bottom' && gy < 0.78) {
    if (gx > 0.004) return mx >= 0;
    if (gx < -0.004) return mx <= 0;
  } else if (slot === 'top') {
    if (gx > 0.20 && gy > 0.92) return mx > 0.15;
    if (gx < -0.20 && gy > 0.92) return mx < -0.15;
    if (Math.abs(gx) < 0.145 && gy < 1.26) return Math.abs(mx) < 0.18;
  }
  return true;
}

/**
 * Binds each garment/hair rest vertex ONCE to its 4 nearest mannequin rest vertices in the same
 * anatomical region with smooth inverse-distance weights and rest outward clearance vectors.
 * Cached per `(garmentBase, mannequinBase, slot)` tuple.
 */
export function computeWardrobeBinding(
  garmentBasePositions: Float32Array,
  mannequinBasePositions: Float32Array,
  slot?: WardrobeSlot,
): WardrobeBinding {
  const slotKey = slot ?? 'default';
  let byMannequin = bindingCache.get(garmentBasePositions);
  let bySlot = byMannequin?.get(mannequinBasePositions);
  if (bySlot) {
    const hit = bySlot.get(slotKey);
    if (hit) return hit;
  }

  const gCount = Math.floor(garmentBasePositions.length / 3);
  const mCount = Math.floor(mannequinBasePositions.length / 3);
  const indices = new Int32Array(gCount * 4);
  const weights = new Float32Array(gCount * 4);
  const outwardDirs = new Float32Array(gCount * 3);
  const restDists = new Float32Array(gCount);

  if (mCount === 0) {
    return { indices, weights, outwardDirs, restDists };
  }

  const grid = getSpatialGrid(mannequinBasePositions);
  const { invCell, cells } = grid;

  // Fixed-size top-4 scratch buffers (allocation-free inside vertex loop)
  const bestIdx = new Int32Array(4);
  const bestDistSq = new Float64Array(4);

  const considerVertex = (v: number, gx: number, gy: number, gz: number) => {
    const o = v * 3;
    const dx = mannequinBasePositions[o]! - gx;
    const dy = mannequinBasePositions[o + 1]! - gy;
    const dz = mannequinBasePositions[o + 2]! - gz;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= bestDistSq[3]!) return;
    // Insert sorted into top 4
    let pos = 3;
    while (pos > 0 && d2 < bestDistSq[pos - 1]!) {
      bestDistSq[pos] = bestDistSq[pos - 1]!;
      bestIdx[pos] = bestIdx[pos - 1]!;
      pos--;
    }
    bestDistSq[pos] = d2;
    bestIdx[pos] = v;
  };

  for (let i = 0; i < gCount; i++) {
    const gx = garmentBasePositions[i * 3]!;
    const gy = garmentBasePositions[i * 3 + 1]!;
    const gz = garmentBasePositions[i * 3 + 2]!;
    const cx = Math.floor(gx * invCell);
    const cy = Math.floor(gy * invCell);
    const cz = Math.floor(gz * invCell);

    bestIdx[0] = 0;
    bestIdx[1] = 0;
    bestIdx[2] = 0;
    bestIdx[3] = 0;
    bestDistSq[0] = Infinity;
    bestDistSq[1] = Infinity;
    bestDistSq[2] = Infinity;
    bestDistSq[3] = Infinity;

    let found = 0;
    // Search expanding rings around the cell; 99% of vertices finish at radius 1 or 2.
    for (let radius = 1; radius <= 4; radius++) {
      for (let dz = -radius; dz <= radius; dz++) {
        for (let dy = -radius; dy <= radius; dy++) {
          for (let dx = -radius; dx <= radius; dx++) {
            if (
              radius > 1 &&
              Math.abs(dx) < radius &&
              Math.abs(dy) < radius &&
              Math.abs(dz) < radius
            ) {
              continue;
            }
            const bucket = cells.get(hashCell(cx + dx, cy + dy, cz + dz));
            if (!bucket) continue;
            for (let b = 0; b < bucket.length; b++) {
              const v = bucket[b]!;
              if (!isCompatibleDonor(slot, gx, gy, mannequinBasePositions[v * 3]!)) continue;
              considerVertex(v, gx, gy, gz);
              found++;
            }
          }
        }
      }
      if (found >= 4 && bestDistSq[3]! <= (radius * GRID_CELL) * (radius * GRID_CELL)) {
        break;
      }
    }

    // Fallback linear scan (first region-filtered, then unconstrained if fewer than 4 vertices exist)
    if (found < 4) {
      for (let v = 0; v < mCount; v++) {
        if (!isCompatibleDonor(slot, gx, gy, mannequinBasePositions[v * 3]!)) continue;
        considerVertex(v, gx, gy, gz);
        found++;
      }
    }
    if (found === 0) {
      for (let v = 0; v < mCount; v++) {
        considerVertex(v, gx, gy, gz);
      }
    }

    const outBase = i * 4;
    let wSum = 0;
    for (let k = 0; k < 4; k++) {
      const d2 = bestDistSq[k]!;
      if (!Number.isFinite(d2)) {
        indices[outBase + k] = bestIdx[0]!;
        weights[outBase + k] = 0;
      } else {
        const w = 1 / (d2 + IDW_EPS_SQ);
        indices[outBase + k] = bestIdx[k]!;
        weights[outBase + k] = w;
        wSum += w;
      }
    }
    if (wSum > 0) {
      const invW = 1 / wSum;
      weights[outBase]! *= invW;
      weights[outBase + 1]! *= invW;
      weights[outBase + 2]! *= invW;
      weights[outBase + 3]! *= invW;
    } else {
      weights[outBase] = 1;
    }

    // Record unit outward vector & rest clearance from nearest mannequin donor m0
    const m0 = indices[outBase]! * 3;
    const ox = gx - mannequinBasePositions[m0]!;
    const oy = gy - mannequinBasePositions[m0 + 1]!;
    const oz = gz - mannequinBasePositions[m0 + 2]!;
    const dist = Math.hypot(ox, oy, oz);
    restDists[i] = dist;
    if (dist > 1e-6) {
      outwardDirs[i * 3] = ox / dist;
      outwardDirs[i * 3 + 1] = oy / dist;
      outwardDirs[i * 3 + 2] = oz / dist;
    } else {
      outwardDirs[i * 3] = 0;
      outwardDirs[i * 3 + 1] = 0;
      outwardDirs[i * 3 + 2] = 1;
    }
  }

  const binding: WardrobeBinding = { indices, weights, outwardDirs, restDists };
  if (!byMannequin) {
    byMannequin = new WeakMap();
    bindingCache.set(garmentBasePositions, byMannequin);
  }
  if (!bySlot) {
    bySlot = new Map();
    byMannequin.set(mannequinBasePositions, bySlot);
  }
  bySlot.set(slotKey, binding);
  return binding;
}

/**
 * Rides a draped garment or hair mesh smoothly along the mannequin's body morphs & sculpts
 * (Weight, Muscle, Breast, Gut, Glutes, Sex, Age, Chibi Head) without re-shrinkwrapping folds.
 * For clothing slots, also applies a lightweight radial anti-clip push whenever a deformed
 * mannequin donor expands past the averaged garment position along the outward surface normal.
 */
export function fitWardrobeToMannequin(
  garmentGeo: THREE.BufferGeometry,
  basePositions: Float32Array,
  mannequinBasePositions: Float32Array,
  mannequinDeformedPositions: Float32Array,
  binding: WardrobeBinding | Int32Array,
  baseNormals?: Float32Array | null,
  slot?: WardrobeSlot,
): void {
  const posAttr = garmentGeo.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!posAttr) return;
  const out = posAttr.array as Float32Array;
  const vCount = Math.min(posAttr.count, Math.floor(basePositions.length / 3));
  const mVerts = Math.min(
    Math.floor(mannequinBasePositions.length / 3),
    Math.floor(mannequinDeformedPositions.length / 3),
  );

  let maxDeltaSq = 0;

  if (binding instanceof Int32Array) {
    for (let i = 0, o = 0; i < vCount; i++, o += 3) {
      const mv = binding[i] ?? 0;
      if (mv >= 0 && mv < mVerts) {
        const mo = mv * 3;
        const dx = mannequinDeformedPositions[mo]! - mannequinBasePositions[mo]!;
        const dy = mannequinDeformedPositions[mo + 1]! - mannequinBasePositions[mo + 1]!;
        const dz = mannequinDeformedPositions[mo + 2]! - mannequinBasePositions[mo + 2]!;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > maxDeltaSq) maxDeltaSq = d2;
        out[o] = basePositions[o]! + dx;
        out[o + 1] = basePositions[o + 1]! + dy;
        out[o + 2] = basePositions[o + 2]! + dz;
      } else {
        out[o] = basePositions[o]!;
        out[o + 1] = basePositions[o + 1]!;
        out[o + 2] = basePositions[o + 2]!;
      }
    }
  } else {
    const { indices, weights, outwardDirs, restDists } = binding;
    const applyAntiClip =
      !!outwardDirs &&
      !!restDists &&
      slot !== 'hair' &&
      slot !== 'hat' &&
      slot !== 'glasses';

    for (let i = 0, o = 0, b = 0; i < vCount; i++, o += 3, b += 4) {
      let dx = 0;
      let dy = 0;
      let dz = 0;
      for (let k = 0; k < 4; k++) {
        const w = weights[b + k]!;
        if (w <= 0) continue;
        const mv = indices[b + k]!;
        if (mv < 0 || mv >= mVerts) continue;
        const mo = mv * 3;
        dx += w * (mannequinDeformedPositions[mo]! - mannequinBasePositions[mo]!);
        dy += w * (mannequinDeformedPositions[mo + 1]! - mannequinBasePositions[mo + 1]!);
        dz += w * (mannequinDeformedPositions[mo + 2]! - mannequinBasePositions[mo + 2]!);
      }

      let px = basePositions[o]! + dx;
      let py = basePositions[o + 1]! + dy;
      let pz = basePositions[o + 2]! + dz;

      // Radial anti-clip guard: when any of the 4 local mannequin donors bulges outward
      // further than their IDW average (e.g. Breast/Gut/Weight/Muscle peak), ride cleanly
      // over the peak and maintain positive skin clearance along the outward rest vector.
      if (applyAntiClip) {
        const restDist = restDists[i]!;
        if (restDist > 0.0005 && restDist < 0.045) {
          const ox = outwardDirs[o]!;
          const oy = outwardDirs[o + 1]!;
          const oz = outwardDirs[o + 2]!;
          const avgOut = dx * ox + dy * oy + dz * oz;
          let maxOut = avgOut;
          let anyMoved = false;

          for (let k = 0; k < 4; k++) {
            const mv = indices[b + k]!;
            if (mv < 0 || mv >= mVerts) continue;
            const mo = mv * 3;
            const dkx = mannequinDeformedPositions[mo]! - mannequinBasePositions[mo]!;
            const dky = mannequinDeformedPositions[mo + 1]! - mannequinBasePositions[mo + 1]!;
            const dkz = mannequinDeformedPositions[mo + 2]! - mannequinBasePositions[mo + 2]!;
            if (dkx * dkx + dky * dky + dkz * dkz > 1e-10) anyMoved = true;
            const proj = dkx * ox + dky * oy + dkz * oz;
            if (proj > maxOut) maxOut = proj;
          }

          if (anyMoved) {
            let push = maxOut - avgOut;
            // Also guarantee direct positive clearance above the nearest deformed donor m0
            const m0 = indices[b]!;
            if (m0 >= 0 && m0 < mVerts) {
              const mo0 = m0 * 3;
              const curClear =
                (px + ox * push - mannequinDeformedPositions[mo0]!) * ox +
                (py + oy * push - mannequinDeformedPositions[mo0 + 1]!) * oy +
                (pz + oz * push - mannequinDeformedPositions[mo0 + 2]!) * oz;
              const minClear = Math.min(restDist, 0.0065);
              if (curClear < minClear) {
                push += minClear - curClear;
              }
            }
            if (push > 1e-6) {
              px += ox * push;
              py += oy * push;
              pz += oz * push;
              dx += ox * push;
              dy += oy * push;
              dz += oz * push;
            }
          }
        }
      }

      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > maxDeltaSq) maxDeltaSq = d2;
      out[o] = px;
      out[o + 1] = py;
      out[o + 2] = pz;
    }
  }

  posAttr.needsUpdate = true;

  if (maxDeltaSq > 1e-10) {
    garmentGeo.computeVertexNormals();
  } else if (baseNormals) {
    const nrmAttr = garmentGeo.getAttribute('normal') as THREE.BufferAttribute | undefined;
    if (nrmAttr && nrmAttr.array.length === baseNormals.length) {
      (nrmAttr.array as Float32Array).set(baseNormals);
      nrmAttr.needsUpdate = true;
    } else {
      garmentGeo.computeVertexNormals();
    }
  } else {
    garmentGeo.computeVertexNormals();
  }

  garmentGeo.computeBoundingBox();
  garmentGeo.computeBoundingSphere();
}

/* ---------- Material Factories & Mesh Assembly ---------- */

function createWardrobeMaterial(slot: WardrobeSlot, color: string): THREE.MeshStandardMaterial {
  if (slot === 'hair') {
    return new THREE.MeshStandardMaterial({
      color,
      roughness: 0.62,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
  }
  if (slot === 'glasses') {
    return new THREE.MeshStandardMaterial({
      color,
      roughness: 0.35,
      metalness: 0.15,
      side: THREE.DoubleSide,
    });
  }
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.72,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
}

function transformToMannequinLocal(
  positions: Float32Array,
  normals: Float32Array | null,
  mannequinMesh: THREE.SkinnedMesh,
): { basePositions: Float32Array; baseNormals: Float32Array | null } {
  mannequinMesh.updateMatrix();
  if (mannequinMesh.matrix.equals(IDENTITY_MAT4)) {
    return { basePositions: positions, baseNormals: normals };
  }
  const inv = mannequinMesh.matrix.clone().invert();
  const outPos = positions.slice();
  const v = new THREE.Vector3();
  const count = Math.floor(outPos.length / 3);
  for (let i = 0, o = 0; i < count; i++, o += 3) {
    v.set(outPos[o]!, outPos[o + 1]!, outPos[o + 2]!).applyMatrix4(inv);
    outPos[o] = v.x;
    outPos[o + 1] = v.y;
    outPos[o + 2] = v.z;
  }
  let outNrm: Float32Array | null = null;
  if (normals) {
    outNrm = normals.slice();
    const nMat = new THREE.Matrix3().getNormalMatrix(inv);
    for (let i = 0, o = 0; i < count; i++, o += 3) {
      v.set(outNrm[o]!, outNrm[o + 1]!, outNrm[o + 2]!).applyMatrix3(nMat).normalize();
      outNrm[o] = v.x;
      outNrm[o + 1] = v.y;
      outNrm[o + 2] = v.z;
    }
  }
  return { basePositions: outPos, baseNormals: outNrm };
}

function buildBoundAssetEntry(
  asset: WardrobeAssetData,
  slot: WardrobeSlot,
  mannequinMesh: THREE.SkinnedMesh,
  mannequinBasePositions: Float32Array,
  mannequinDeformedPositions: Float32Array,
  color: string,
  objectId?: string,
): WardrobeEntry {
  // Align garment rest coordinates into mannequinMesh's exact local coordinate space
  // (identity for mannequin.glb, and exact inverse transform if mannequinMesh has a local matrix).
  const { basePositions, baseNormals } = transformToMannequinLocal(
    asset.basePositions,
    asset.baseNormals,
    mannequinMesh,
  );

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(basePositions.slice(), 3));
  if (baseNormals) {
    geo.setAttribute('normal', new THREE.BufferAttribute(baseNormals.slice(), 3));
  }
  if (asset.indices) {
    geo.setIndex(new THREE.BufferAttribute(asset.indices.slice(), 1));
  }
  const remappedSi = remapSkinIndices(
    asset.skinIndices,
    asset.jointNames,
    mannequinMesh.skeleton.bones,
  );
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(remappedSi, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(asset.skinWeights.slice(), 4));

  const binding = computeWardrobeBinding(basePositions, mannequinBasePositions, slot);
  fitWardrobeToMannequin(
    geo,
    basePositions,
    mannequinBasePositions,
    mannequinDeformedPositions,
    binding,
    baseNormals,
    slot,
  );

  const mat = createWardrobeMaterial(slot, color);
  const skinned = new THREE.SkinnedMesh(geo, mat);
  skinned.name = `wardrobe_${slot}_${asset.id}`;
  skinned.castShadow = true;
  skinned.receiveShadow = true;
  skinned.frustumCulled = false;
  skinned.userData.lookRole = 'subject';
  skinned.userData.wardrobeSlot = slot;
  skinned.userData.clothingPart = asset.id;
  if (objectId) skinned.userData.sceneObjectId = objectId;
  skinned.bind(mannequinMesh.skeleton, mannequinMesh.bindMatrix);

  return {
    slot,
    id: asset.id,
    mesh: skinned,
    basePositions,
    baseNormals,
    binding,
  };
}

/* ---------- Stylized Glasses Wearable (Head-Bone Skinned + Head-Delta Fitted) ---------- */

const GLASSES_REST_BRIDGE_Y = 1.556;
const GLASSES_REST_BRIDGE_Z = 0.1515;

interface GlassesPartSpec {
  geometry: THREE.BufferGeometry;
  position: [number, number, number];
  rotation?: [number, number, number];
  scale?: [number, number, number];
}

function mergeStaticGeometries(parts: readonly GlassesPartSpec[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;

  const prepared = parts.map((p) => {
    const g = p.geometry;
    const mat = new THREE.Matrix4().compose(
      new THREE.Vector3(...p.position),
      new THREE.Quaternion().setFromEuler(
        new THREE.Euler(...(p.rotation ?? [0, 0, 0]), 'XYZ'),
      ),
      new THREE.Vector3(...(p.scale ?? [1, 1, 1])),
    );
    g.applyMatrix4(mat);
    const pos = g.getAttribute('position');
    const idx = g.getIndex();
    totalVerts += pos.count;
    totalIndices += idx ? idx.count : pos.count;
    return g;
  });

  const positions = new Float32Array(totalVerts * 3);
  const indices = new Uint16Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;
  for (const g of prepared) {
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      positions[(vOffset + i) * 3] = pos.getX(i);
      positions[(vOffset + i) * 3 + 1] = pos.getY(i);
      positions[(vOffset + i) * 3 + 2] = pos.getZ(i);
    }
    const idx = g.getIndex();
    if (idx) {
      for (let i = 0; i < idx.count; i++) {
        indices[iOffset + i] = idx.getX(i) + vOffset;
      }
      iOffset += idx.count;
    } else {
      for (let i = 0; i < pos.count; i++) {
        indices[iOffset + i] = vOffset + i;
      }
      iOffset += pos.count;
    }
    vOffset += pos.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.computeVertexNormals();
  return merged;
}

let cachedGlassesBase: {
  positions: Float32Array;
  indices: Uint16Array;
} | null = null;

function getGlassesBaseGeometryData(): { positions: Float32Array; indices: Uint16Array } {
  if (cachedGlassesBase) return cachedGlassesBase;

  const y = GLASSES_REST_BRIDGE_Y;
  const z = GLASSES_REST_BRIDGE_Z;

  const merged = mergeStaticGeometries([
    // Left & right slightly elliptical frames
    {
      geometry: new THREE.TorusGeometry(0.021, 0.0028, 8, 20),
      position: [-0.032, y, z],
      scale: [1.14, 0.92, 1],
    },
    {
      geometry: new THREE.TorusGeometry(0.021, 0.0028, 8, 20),
      position: [0.032, y, z],
      scale: [1.14, 0.92, 1],
    },
    // Nose bridge
    {
      geometry: new THREE.BoxGeometry(0.02, 0.0038, 0.0038),
      position: [0, y + 0.004, z],
    },
    // Outer browline hinges / endpieces connecting rims to temple arms
    {
      geometry: new THREE.BoxGeometry(0.02, 0.004, 0.0042),
      position: [-0.062, y + 0.004, z - 0.003],
      rotation: [0, -0.25, 0],
    },
    {
      geometry: new THREE.BoxGeometry(0.02, 0.004, 0.0042),
      position: [0.062, y + 0.004, z - 0.003],
      rotation: [0, 0.25, 0],
    },
    // Left & right temple arms resting outside the temples
    {
      geometry: new THREE.BoxGeometry(0.0034, 0.0042, 0.118),
      position: [-0.072, y + 0.003, z - 0.061],
    },
    {
      geometry: new THREE.BoxGeometry(0.0034, 0.0042, 0.118),
      position: [0.072, y + 0.003, z - 0.061],
    },
    // Gentle downward ear-hooks behind the ears
    {
      geometry: new THREE.BoxGeometry(0.0034, 0.024, 0.0044),
      position: [-0.072, y - 0.008, z - 0.12],
      rotation: [0.24, 0, 0],
    },
    {
      geometry: new THREE.BoxGeometry(0.0034, 0.024, 0.0044),
      position: [0.072, y - 0.008, z - 0.12],
      rotation: [0.24, 0, 0],
    },
  ]);

  const posAttr = merged.getAttribute('position');
  const idxAttr = merged.getIndex()!;
  cachedGlassesBase = {
    positions: new Float32Array(posAttr.array as Float32Array),
    indices: new Uint16Array(idxAttr.array as Uint16Array),
  };
  merged.dispose();
  return cachedGlassesBase;
}

function findHeadBoneIndex(mannequinMesh: THREE.SkinnedMesh): number {
  const bones = mannequinMesh.skeleton.bones;
  for (let i = 0; i < bones.length; i++) {
    const n = bones[i]!.name.toLowerCase();
    if (n === 'head') return i;
  }
  for (let i = 0; i < bones.length; i++) {
    const n = bones[i]!.name.toLowerCase();
    if (n.includes('head')) return i;
  }
  return 0;
}

interface HeadFitMetrics {
  anchorX: number;
  anchorY: number;
  anchorZ: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
}

function measureHeadFitMetrics(
  mannequinBasePositions: Float32Array,
  mannequinDeformedPositions: Float32Array,
): HeadFitMetrics | null {
  const count = Math.min(
    Math.floor(mannequinBasePositions.length / 3),
    Math.floor(mannequinDeformedPositions.length / 3),
  );

  let rMinX = Infinity, rMaxX = -Infinity;
  let rMinY = Infinity, rMaxY = -Infinity;
  let rMinZ = Infinity, rMaxZ = -Infinity;
  let dMinX = Infinity, dMaxX = -Infinity;
  let dMinY = Infinity, dMaxY = -Infinity;
  let dMinZ = Infinity, dMaxZ = -Infinity;
  let headCount = 0;

  let eyeCount = 0;
  let dEyeSumY = 0;
  let dEyeMaxZ = -Infinity;
  let rEyeMaxZ = -Infinity;

  for (let v = 0, o = 0; v < count; v++, o += 3) {
    const rx = mannequinBasePositions[o]!;
    const ry = mannequinBasePositions[o + 1]!;
    const rz = mannequinBasePositions[o + 2]!;
    if (ry < 1.445) continue;

    const dx = mannequinDeformedPositions[o]!;
    const dy = mannequinDeformedPositions[o + 1]!;
    const dz = mannequinDeformedPositions[o + 2]!;

    if (rx < rMinX) rMinX = rx;
    if (rx > rMaxX) rMaxX = rx;
    if (ry < rMinY) rMinY = ry;
    if (ry > rMaxY) rMaxY = ry;
    if (rz < rMinZ) rMinZ = rz;
    if (rz > rMaxZ) rMaxZ = rz;

    if (dx < dMinX) dMinX = dx;
    if (dx > dMaxX) dMaxX = dx;
    if (dy < dMinY) dMinY = dy;
    if (dy > dMaxY) dMaxY = dy;
    if (dz < dMinZ) dMinZ = dz;
    if (dz > dMaxZ) dMaxZ = dz;
    headCount++;

    if (ry >= 1.54 && ry <= 1.58 && Math.abs(rx) <= 0.025 && rz > 0.1) {
      dEyeSumY += dy;
      if (dz > dEyeMaxZ) dEyeMaxZ = dz;
      if (rz > rEyeMaxZ) rEyeMaxZ = rz;
      eyeCount++;
    }
  }

  if (headCount < 16) return null;

  const rW = Math.max(0.05, rMaxX - rMinX);
  const rH = Math.max(0.05, rMaxY - rMinY);
  const rD = Math.max(0.05, rMaxZ - rMinZ);
  const dW = Math.max(0.05, dMaxX - dMinX);
  const dH = Math.max(0.05, dMaxY - dMinY);
  const dD = Math.max(0.05, dMaxZ - dMinZ);

  const clampScale = (s: number) => Math.max(0.65, Math.min(2.0, s));
  const scaleX = clampScale(dW / rW);
  const scaleY = clampScale(dH / rH);
  const scaleZ = clampScale(dD / rD);
  const uniformFrame = clampScale((scaleX + scaleY) * 0.5);

  const anchorX = (dMinX + dMaxX) * 0.5;
  const anchorY = eyeCount > 0 ? dEyeSumY / eyeCount : dMinY + 0.52 * dH;
  const clearance = Math.max(0.0055, GLASSES_REST_BRIDGE_Z - (Number.isFinite(rEyeMaxZ) ? rEyeMaxZ : 0.1457));
  const anchorZ = Number.isFinite(dEyeMaxZ) ? dEyeMaxZ + clearance * uniformFrame : dMaxZ + 0.005;

  return {
    anchorX,
    anchorY,
    anchorZ,
    scaleX: Math.max(scaleX, uniformFrame),
    scaleY: uniformFrame,
    scaleZ,
  };
}

function fitGlassesGeometry(
  geo: THREE.BufferGeometry,
  basePositions: Float32Array,
  mannequinBasePositions?: Float32Array,
  mannequinDeformedPositions?: Float32Array,
): void {
  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!posAttr) return;
  const out = posAttr.array as Float32Array;
  const vCount = Math.min(posAttr.count, Math.floor(basePositions.length / 3));

  const metrics =
    mannequinBasePositions && mannequinDeformedPositions
      ? measureHeadFitMetrics(mannequinBasePositions, mannequinDeformedPositions)
      : null;

  if (!metrics) {
    out.set(basePositions.subarray(0, vCount * 3));
  } else {
    for (let i = 0, o = 0; i < vCount; i++, o += 3) {
      const bx = basePositions[o]!;
      const by = basePositions[o + 1]! - GLASSES_REST_BRIDGE_Y;
      const bz = basePositions[o + 2]! - GLASSES_REST_BRIDGE_Z;
      out[o] = metrics.anchorX + bx * metrics.scaleX;
      out[o + 1] = metrics.anchorY + by * metrics.scaleY;
      out[o + 2] = metrics.anchorZ + bz * metrics.scaleZ;
    }
  }

  posAttr.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
}

/**
 * Builds a clean, lightweight stylized eyeglasses `SkinnedMesh` bound to the mannequin's `head` bone
 * and fitted dynamically to the mannequin's head morphs / Chibi proportions.
 */
export function buildGlassesWearable(
  mannequinMesh: THREE.SkinnedMesh,
  glassesColor = DEFAULT_WEARABLES.glassesColor ?? '#1f2228',
  objectId?: string,
  mannequinBasePositions?: Float32Array,
  mannequinDeformedPositions?: Float32Array,
): THREE.SkinnedMesh {
  const base = getGlassesBaseGeometryData();
  const vCount = Math.floor(base.positions.length / 3);
  const headIdx = findHeadBoneIndex(mannequinMesh);

  const skinIndices = new Uint16Array(vCount * 4);
  const skinWeights = new Float32Array(vCount * 4);
  for (let i = 0; i < vCount; i++) {
    skinIndices[i * 4] = headIdx;
    skinWeights[i * 4] = 1;
  }

  const geo = new THREE.BufferGeometry();
  geo.setIndex(new THREE.BufferAttribute(base.indices.slice(), 1));
  geo.setAttribute('position', new THREE.BufferAttribute(base.positions.slice(), 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

  fitGlassesGeometry(geo, base.positions, mannequinBasePositions, mannequinDeformedPositions);

  const mat = createWardrobeMaterial('glasses', glassesColor);
  const skinned = new THREE.SkinnedMesh(geo, mat);
  skinned.name = 'wardrobe_glasses';
  skinned.castShadow = true;
  skinned.receiveShadow = true;
  skinned.frustumCulled = false;
  skinned.userData.lookRole = 'subject';
  skinned.userData.wardrobeSlot = 'glasses';
  skinned.userData.clothingPart = 'glasses';
  if (objectId) skinned.userData.sceneObjectId = objectId;
  skinned.bind(mannequinMesh.skeleton, mannequinMesh.bindMatrix);
  return skinned;
}

/* ---------- High-Level Wardrobe Builder, Refitter, Colour Updater & Disposer ---------- */

export function hasAnyWardrobeItems(selection: WardrobeSelection): boolean {
  return (
    selection.top !== 'none' ||
    selection.bottom !== 'none' ||
    selection.outer !== 'none' ||
    selection.hair !== 'none' ||
    selection.hat ||
    selection.glasses
  );
}

/**
 * Loads all active CC0 sculpted garments, hair, hat, glasses, and optional cape in parallel,
 * binds them to `mannequinMesh.skeleton`, and fits them to the mannequin's current body morphs.
 */
export async function buildWardrobeInstance(
  mannequinMesh: THREE.SkinnedMesh,
  selection: WardrobeSelection,
  colors: WardrobeColors,
  objectId?: string,
  mannequinBasePositions?: Float32Array,
): Promise<WardrobeInstance> {
  const group = new THREE.Group();
  group.name = 'wardrobe_root';
  group.userData.lookRole = 'subject';
  if (objectId) group.userData.sceneObjectId = objectId;

  if (!hasAnyWardrobeItems(selection)) {
    return { group, entries: [], meshes: [] };
  }

  const requests: Array<{ slot: WardrobeSlot; category: WardrobeCategory; id: string; color: string }> = [];
  if (selection.top !== 'none') {
    requests.push({ slot: 'top', category: 'clothing', id: selection.top, color: colors.clothing });
  }
  if (selection.bottom !== 'none') {
    requests.push({ slot: 'bottom', category: 'clothing', id: selection.bottom, color: colors.clothing });
  }
  if (selection.hair !== 'none') {
    requests.push({ slot: 'hair', category: 'hair', id: selection.hair, color: colors.hair || DEFAULT_HAIR_COLOR });
  }
  if (selection.hat) {
    requests.push({ slot: 'hat', category: 'clothing', id: 'hat', color: colors.hat || DEFAULT_WEARABLES.hatColor! });
  }

  // Load all requested GLBs concurrently; if one fails to load, keep the rest working cleanly.
  const settled = await Promise.allSettled(
    requests.map((req) => loadWardrobeAsset(req.category, req.id)),
  );

  const deformedPos = mannequinMesh.geometry.getAttribute('position')?.array as Float32Array;
  const basePos = mannequinBasePositions ?? deformedPos;

  const entries: WardrobeEntry[] = [];
  for (let i = 0; i < requests.length; i++) {
    const res = settled[i]!;
    const req = requests[i]!;
    if (res.status !== 'fulfilled') {
      console.warn(`RipplePose: failed to load wardrobe asset ${req.category}/${req.id}`, res.reason);
      continue;
    }
    const entry = buildBoundAssetEntry(
      res.value,
      req.slot,
      mannequinMesh,
      basePos,
      deformedPos,
      req.color,
      objectId,
    );
    entries.push(entry);
    group.add(entry.mesh);
  }

  if (selection.outer === 'cape') {
    const cape = buildCapeMesh(mannequinMesh, colors.clothing, objectId);
    if (cape) {
      entries.push({ slot: 'outer', id: 'cape', mesh: cape, isCape: true });
      group.add(cape);
    }
  }

  if (selection.glasses) {
    const glasses = buildGlassesWearable(
      mannequinMesh,
      colors.glasses || DEFAULT_WEARABLES.glassesColor!,
      objectId,
      basePos,
      deformedPos,
    );
    entries.push({
      slot: 'glasses',
      id: 'glasses',
      mesh: glasses,
      basePositions: getGlassesBaseGeometryData().positions,
      isGlasses: true,
    });
    group.add(glasses);
  }

  return {
    group,
    entries,
    meshes: entries.map((e) => e.mesh),
  };
}

/**
 * Refits all mounted wardrobe meshes to the mannequin's newly baked body geometry & rebinds
 * their `bindMatrix` to match `mannequinMesh` after `applyBody(...)` finishes.
 */
export function refitWardrobeInstance(
  instance: WardrobeInstance | null,
  mannequinMesh: THREE.SkinnedMesh,
  mannequinBasePositions?: Float32Array,
): void {
  if (!instance || instance.entries.length === 0) return;
  const deformedPos = mannequinMesh.geometry.getAttribute('position')?.array as Float32Array | undefined;
  if (!deformedPos) return;
  const basePos = mannequinBasePositions ?? deformedPos;

  for (const entry of instance.entries) {
    if (entry.isCape) {
      refitCapeMesh(entry.mesh, mannequinMesh);
    } else if (entry.isGlasses && entry.basePositions) {
      fitGlassesGeometry(entry.mesh.geometry, entry.basePositions, basePos, deformedPos);
      entry.mesh.bind(mannequinMesh.skeleton, mannequinMesh.bindMatrix);
    } else if (entry.basePositions && entry.binding) {
      fitWardrobeToMannequin(
        entry.mesh.geometry,
        entry.basePositions,
        basePos,
        deformedPos,
        entry.binding,
        entry.baseNormals,
        entry.slot,
      );
      entry.mesh.bind(mannequinMesh.skeleton, mannequinMesh.bindMatrix);
    }
  }
}

/**
 * Ensures every mounted wardrobe mesh shares the mannequin's latest `bindMatrix` and skeleton
 * (e.g. if the character was moved/scaled and re-baked without a geometry refit).
 */
export function syncWardrobeBindMatrix(
  instance: WardrobeInstance | null,
  mannequinMesh: THREE.SkinnedMesh,
): void {
  if (!instance || instance.entries.length === 0) return;
  const first = instance.entries[0]?.mesh;
  if (first && first.skeleton === mannequinMesh.skeleton && first.bindMatrix.equals(mannequinMesh.bindMatrix)) {
    return;
  }
  for (const entry of instance.entries) {
    entry.mesh.bind(mannequinMesh.skeleton, mannequinMesh.bindMatrix);
  }
}

/** Updates wardrobe material colours in place with zero geometry rebuild or flicker. */
export function updateWardrobeColors(
  instance: WardrobeInstance | null,
  colors: WardrobeColors,
): void {
  if (!instance) return;
  for (const entry of instance.entries) {
    const mat = entry.mesh.material;
    if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
    if (entry.slot === 'hair') {
      mat.color.set(colors.hair || DEFAULT_HAIR_COLOR);
    } else if (entry.slot === 'hat') {
      mat.color.set(colors.hat || DEFAULT_WEARABLES.hatColor!);
    } else if (entry.slot === 'glasses') {
      mat.color.set(colors.glasses || DEFAULT_WEARABLES.glassesColor!);
    } else {
      mat.color.set(colors.clothing);
    }
  }
}

/** Disposes EVERY cloned geometry and material in a wardrobe group cleanly (zero GPU leaks). */
export function disposeWardrobeGroup(group: THREE.Object3D): void {
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry?.dispose();
    if (Array.isArray(mesh.material)) {
      for (const m of mesh.material) m.dispose();
    } else if (mesh.material) {
      mesh.material.dispose();
    }
  });
}

/** Refits procedural glasses to the body's current head (base vs baked body positions). */
export function refitGlassesWearable(glasses: THREE.SkinnedMesh, body: THREE.SkinnedMesh, bodyBasePositions?: Float32Array): void {
  const deformed = body.geometry.getAttribute('position')?.array as Float32Array | undefined;
  fitGlassesGeometry(glasses.geometry, getGlassesBaseGeometryData().positions, bodyBasePositions ?? deformed, deformed);
}
