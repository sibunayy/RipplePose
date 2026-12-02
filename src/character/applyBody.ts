import * as THREE from 'three';
import type { BodyParams, Quat, Vec3 } from '../doc/types';
import type { HumanBone } from '../rig/humanBones';
import {
  MORPH_NAMES,
  bodyMorphKey,
  bodyToMorphWeights,
  bodyToProportions,
  bodyToSculptParams,
  type MorphName,
  type SculptParams,
} from './bodyParams';

/** Contract of `public/models/mannequin.rig.json` (see scripts/assets/README.md). */
export interface RigManifest {
  version: 1;
  /** HumanBone → glTF node name. Optional bones may be absent. */
  bones: Partial<Record<HumanBone, string>>;
  morphs: MorphName[];
  /** Bone-head deltas at weight 1, in the model's bind space (metres, Y-up). Missing = no move. */
  jointOffsets: Partial<Record<MorphName, Partial<Record<HumanBone, Vec3>>>>;
}

/** Read-only float copy of a skinned mesh's bind geometry and morphs; shared by every instance of it. */
export interface BakeSource {
  count: number;
  basePos: Float32Array;
  baseNrm: Float32Array | null;
  /** Indexed like MORPH_NAMES; null when the mesh lacks that morph. */
  morphPos: (Float32Array | null)[];
  morphNrm: (Float32Array | null)[];
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
}

interface MeshBake {
  mesh: THREE.SkinnedMesh;
  src: BakeSource;
  /** Mesh-space ↔ root-space at capture (identity for the mannequin). */
  meshToRoot: THREE.Matrix4;
  rootToMesh: THREE.Matrix4;
}

/** Captured once per instance, before any body or pose is applied. */
export interface BindData {
  restPositions: Map<THREE.Bone, THREE.Vector3>;
  restQuats: Map<THREE.Bone, THREE.Quaternion>;
  /** Model root (the GLB scene root): `rootScale` is set here; jointOffsets are in its space. */
  root: THREE.Object3D;
  /** Skinned meshes bound to the skeleton; their bind geometry is baked on the CPU. */
  meshes: THREE.SkinnedMesh[];
  /** Maps a root-space delta into each bone's parent's local space (inverse of the parent's rest linear part). */
  toParentLocal: Map<THREE.Bone, THREE.Matrix3>;
  /** Rest bone frames in root space, indexed like `skel.bones`. */
  restModel: THREE.Matrix4[];
  /** Index of each bone's parent in `skel.bones`, or −1. */
  parentIndex: Int32Array;
  /** Bone indices, parents before children. */
  order: Int32Array;
  bakes: MeshBake[];
}

/** Scaled by `limbLength` along their own length axis (local +Y). */
export const LIMB_BONES: readonly HumanBone[] = [
  'leftUpperArm', 'leftLowerArm', 'leftHand',
  'rightUpperArm', 'rightLowerArm', 'rightHand',
  'leftUpperLeg', 'leftLowerLeg', 'leftFoot',
  'rightUpperLeg', 'rightLowerLeg', 'rightFoot',
];

/** Scaled by `torsoLength` along their own length axis (local +Y). */
export const TORSO_BONES: readonly HumanBone[] = ['spine', 'chest', 'upperChest', 'neck'];

const FEET: readonly HumanBone[] = ['leftFoot', 'rightFoot'];

const bakeSources = new WeakMap<THREE.BufferGeometry, BakeSource>();

function floatCopy(attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): Float32Array {
  const out = new Float32Array(attr.count * attr.itemSize);
  for (let i = 0; i < attr.count; i++) {
    for (let c = 0; c < attr.itemSize; c++) out[i * attr.itemSize + c] = attr.getComponent(i, c);
  }
  return out;
}

function bakeSourceOf(mesh: THREE.SkinnedMesh): BakeSource {
  const geo = mesh.geometry;
  let src = bakeSources.get(geo);
  if (src) return src;
  const pos = geo.getAttribute('position');
  const nrm = geo.getAttribute('normal');
  const dict = mesh.morphTargetDictionary ?? {};
  const morph = (kind: 'position' | 'normal') =>
    MORPH_NAMES.map((m) => {
      const a = dict[m] !== undefined ? geo.morphAttributes[kind]?.[dict[m]] : undefined;
      return a ? floatCopy(a) : null;
    });
  if (!geo.morphTargetsRelative && geo.morphAttributes.position?.length) {
    throw new Error('applyBody: absolute morph targets are not supported');
  }
  const si = geo.getAttribute('skinIndex');
  const skinIndex = new Uint16Array(si.count * 4);
  for (let i = 0; i < si.count * 4; i++) skinIndex[i] = si.getComponent(i >> 2, i & 3);
  src = {
    count: pos.count,
    basePos: floatCopy(pos),
    baseNrm: nrm ? floatCopy(nrm) : null,
    morphPos: morph('position'),
    morphNrm: morph('normal'),
    skinIndex,
    skinWeight: floatCopy(geo.getAttribute('skinWeight')),
  };
  bakeSources.set(geo, src);
  return src;
}

/**
 * Gives the mesh its own render geometry: position + normal written by the CPU bake, its own copy
 * of the index and skin attributes (so disposing one instance never frees another's GPU buffers),
 * and no GPU morph attributes, since morphs are baked.
 */
function takeOverGeometry(mesh: THREE.SkinnedMesh, src: BakeSource): void {
  const old = mesh.geometry;
  const g = new THREE.BufferGeometry();
  if (old.index) g.setIndex(old.index.clone());
  g.setAttribute('position', new THREE.BufferAttribute(src.basePos.slice(), 3));
  if (src.baseNrm) g.setAttribute('normal', new THREE.BufferAttribute(src.baseNrm.slice(), 3));
  g.setAttribute('skinIndex', old.getAttribute('skinIndex').clone());
  g.setAttribute('skinWeight', old.getAttribute('skinWeight').clone());
  for (const gr of old.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
  g.setDrawRange(old.drawRange.start, old.drawRange.count);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  mesh.geometry = g;
  mesh.morphTargetInfluences = undefined;
  mesh.morphTargetDictionary = undefined;
}

/**
 * Captures rest frames and takes over each mesh's geometry for CPU baking. Call once per
 * instance, before any body or pose is applied.
 */
export function captureBindData(
  root: THREE.Object3D,
  skel: THREE.Skeleton,
  meshes: THREE.SkinnedMesh[],
): BindData {
  root.updateWorldMatrix(true, true);
  const rootInv = root.matrixWorld.clone().invert();
  const restPositions = new Map<THREE.Bone, THREE.Vector3>();
  const restQuats = new Map<THREE.Bone, THREE.Quaternion>();
  const toParentLocal = new Map<THREE.Bone, THREE.Matrix3>();
  const index = new Map(skel.bones.map((b, i) => [b, i]));
  const n = skel.bones.length;
  const parentIndex = new Int32Array(n);
  const depth = new Int32Array(n);
  const restModel: THREE.Matrix4[] = [];
  const m = new THREE.Matrix4();
  skel.bones.forEach((bone, i) => {
    restPositions.set(bone, bone.position.clone());
    restQuats.set(bone, bone.quaternion.clone());
    if (bone.parent) m.multiplyMatrices(rootInv, bone.parent.matrixWorld);
    else m.identity();
    toParentLocal.set(bone, new THREE.Matrix3().setFromMatrix4(m).invert());
    restModel.push(new THREE.Matrix4().multiplyMatrices(rootInv, bone.matrixWorld));
    parentIndex[i] = bone.parent ? (index.get(bone.parent as THREE.Bone) ?? -1) : -1;
    for (let p: THREE.Object3D | null = bone.parent; p && index.has(p as THREE.Bone); p = p.parent) depth[i]!++;
  });
  const order = Int32Array.from([...Array(n).keys()].sort((a, b) => depth[a]! - depth[b]!));

  const bakes = meshes.map((mesh) => {
    const src = bakeSourceOf(mesh);
    takeOverGeometry(mesh, src);
    const meshToRoot = new THREE.Matrix4().multiplyMatrices(rootInv, mesh.matrixWorld);
    return { mesh, src, meshToRoot, rootToMesh: meshToRoot.clone().invert() };
  });
  return { restPositions, restQuats, root, meshes, toParentLocal, restModel, parentIndex, order, bakes };
}

/** Per-instance scratch state; every array is allocated once and reused by each bake. */
interface BodyState {
  manifest: RigManifest;
  /** Key of the last bake (morph weights + proportions). */
  key: string;
  humans: Map<HumanBone, THREE.Bone>;
  /** HumanBone of each bone index (null if unmapped), for jointOffsets lookups. */
  humanOfIndex: (HumanBone | null)[];
  /** Per-bone (sx, sy, sz) proportion scale. */
  scaleOf: Float64Array;
  inHipsTree: Uint8Array;
  feet: number[];
  /** Root-space: morph delta, morph-offset joint J and proportioned joint P (xyz per bone). */
  delta: Float64Array;
  joint: Float64Array;
  prop: Float64Array;
  /** Per-bone mesh-space skin matrix and normal matrix of the proportion pose. */
  skin: THREE.Matrix4[];
  normal: THREE.Matrix3[];
  rebound: THREE.Vector3[];
  /** Distance (unscaled bind space) from lowest foot bone head to y = 0 after re-grounding. */
  footSoleOffset: number;
}

const states = new WeakMap<BindData, BodyState>();
const tmpQ = new THREE.Quaternion();
const tmpV = new THREE.Vector3();

function makeState(skel: THREE.Skeleton, manifest: RigManifest): BodyState {
  const n = skel.bones.length;
  const byName = new Map(skel.bones.map((b) => [b.name, b]));
  const humans = new Map<HumanBone, THREE.Bone>();
  for (const [human, node] of Object.entries(manifest.bones) as [HumanBone, string][]) {
    const bone = byName.get(node);
    if (bone) humans.set(human, bone);
  }
  const humanOfIndex: (HumanBone | null)[] = skel.bones.map(() => null);
  for (const [h, b] of humans) humanOfIndex[skel.bones.indexOf(b)] = h;
  const hips = humans.get('hips');
  const inHipsTree = new Uint8Array(n);
  skel.bones.forEach((b, i) => {
    for (let p: THREE.Object3D | null = b; p; p = p.parent) if (p === hips) inHipsTree[i] = 1;
  });
  return {
    manifest,
    key: '',
    humans,
    humanOfIndex,
    scaleOf: new Float64Array(n * 3),
    inHipsTree,
    feet: FEET.map((f) => humans.get(f)).filter((b): b is THREE.Bone => !!b).map((b) => skel.bones.indexOf(b)),
    delta: new Float64Array(n * 3),
    joint: new Float64Array(n * 3),
    prop: new Float64Array(n * 3),
    skin: skel.bones.map(() => new THREE.Matrix4()),
    normal: skel.bones.map(() => new THREE.Matrix3()),
    rebound: skel.bones.map(() => new THREE.Vector3()),
    footSoleOffset: 0,
  };
}

/** Vertex loop: morphs, then linear-blend skinning under the proportion pose. Allocation-free. */
function bakeMesh(b: MeshBake, st: BodyState, weights: Record<MorphName, number>): void {
  const { src } = b;
  const posAttr = b.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
  const nrmAttr = b.mesh.geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const out = posAttr.array as Float32Array;
  const outN = nrmAttr ? (nrmAttr.array as Float32Array) : null;
  const { basePos, baseNrm, skinIndex, skinWeight } = src;
  // Active morphs only.
  let mc = 0;
  for (let k = 0; k < MORPH_NAMES.length; k++) {
    const w = weights[MORPH_NAMES[k]!];
    if (w && src.morphPos[k]) {
      activeW[mc] = w;
      activeP[mc] = src.morphPos[k]!;
      activeN[mc] = src.morphNrm[k] ?? null;
      mc++;
    }
  }
  const skin = st.skin;
  const nm = st.normal;
  for (let v = 0, o = 0; v < src.count; v++, o += 3) {
    let x = basePos[o]!, y = basePos[o + 1]!, z = basePos[o + 2]!;
    let nx = 0, ny = 0, nz = 0;
    if (baseNrm) (nx = baseNrm[o]!), (ny = baseNrm[o + 1]!), (nz = baseNrm[o + 2]!);
    for (let k = 0; k < mc; k++) {
      const w = activeW[k]!;
      const d = activeP[k]!;
      x += w * d[o]!;
      y += w * d[o + 1]!;
      z += w * d[o + 2]!;
      const dn = activeN[k];
      if (dn) (nx += w * dn[o]!), (ny += w * dn[o + 1]!), (nz += w * dn[o + 2]!);
    }
    let sx = 0, sy = 0, sz = 0, tx = 0, ty = 0, tz = 0;
    for (let j = v * 4, je = j + 4; j < je; j++) {
      const w = skinWeight[j]!;
      if (!w) continue;
      const bi = skinIndex[j]!;
      const e = skin[bi]!.elements;
      sx += w * (e[0]! * x + e[4]! * y + e[8]! * z + e[12]!);
      sy += w * (e[1]! * x + e[5]! * y + e[9]! * z + e[13]!);
      sz += w * (e[2]! * x + e[6]! * y + e[10]! * z + e[14]!);
      const q = nm[bi]!.elements;
      tx += w * (q[0]! * nx + q[3]! * ny + q[6]! * nz);
      ty += w * (q[1]! * nx + q[4]! * ny + q[7]! * nz);
      tz += w * (q[2]! * nx + q[5]! * ny + q[8]! * nz);
    }
    out[o] = sx;
    out[o + 1] = sy;
    out[o + 2] = sz;
    if (outN) {
      const len = Math.hypot(tx, ty, tz) || 1;
      outN[o] = tx / len;
      outN[o + 1] = ty / len;
      outN[o + 2] = tz / len;
    }
  }
  posAttr.needsUpdate = true;
  if (nrmAttr) nrmAttr.needsUpdate = true;
}
const activeW = new Float64Array(MORPH_NAMES.length);
const activeP: Float32Array[] = [];
const activeN: (Float32Array | null)[] = [];

const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0 || 1)));
  return t * t * (3 - 2 * t);
};

const tmpBoneA = new THREE.Vector3();
const tmpBoneB = new THREE.Vector3();
const tmpBoneC = new THREE.Vector3();
const tmpBoneD = new THREE.Vector3();

/** Clamps to [0,1]. */
const clamp01 = (v: number): number => (v <= 0 ? 0 : v >= 1 ? 1 : v);

/**
 * Anchor positions (mesh space, metres) the breast + gut sculpts key off. `gutY` is the abdominal
 * dome centre; the rest delimit the anterior chest band. Pure and unit-testable.
 */
export interface BodySculptAnchors {
  chestZ: number;
  gutY: number;
  upperChestY: number;
  upperChestZ: number;
  neckY: number;
  /** Optional proportional scale factor (defaults to 1 in mannequin bind space). */
  scale?: number;
}

/**
 * Displacement of one mesh-space vertex under the breast sculpt; `amount` is −1 (flat) … 1 (full).
 * Bilateral mounds centred at x = ±0.092·scale, y = upperChest + 0.365·(neck − upperChest), gated
 * strictly to the anterior upper chest so it never touches the belly or the back.
 */
export function breastDisplacement(
  vx: number,
  vy: number,
  vz: number,
  a: BodySculptAnchors,
  amount: number,
): [number, number, number] {
  if (amount === 0) return [0, 0, 0];
  const scale = a.scale ?? 1;
  const minY = a.upperChestY + 0.055 * scale;
  const maxY = a.neckY - 0.1 * scale;
  // Strict gates: anterior upper chest only — never the belly (below upperChest + 0.055) or the back.
  if (vz <= a.upperChestZ + 0.045 * scale) return [0, 0, 0];
  if (vy <= minY || vy >= maxY) return [0, 0, 0];

  const breastY = a.upperChestY + 0.365 * (a.neckY - a.upperChestY);
  const breastX = 0.092 * scale;
  const sigmaX = 0.056 * scale;
  const sigmaY = 0.052 * scale;
  const gxL = Math.exp(-((vx + breastX) * (vx + breastX)) / (2 * sigmaX * sigmaX));
  const gxR = Math.exp(-((vx - breastX) * (vx - breastX)) / (2 * sigmaX * sigmaX));
  const gx = Math.max(gxL, gxR);
  const dy = vy - breastY;
  const edgeY =
    smoothstep(minY, minY + 0.025 * scale, vy) * smoothstep(maxY, maxY - 0.025 * scale, vy);
  const gy = Math.exp(-(dy * dy) / (2 * sigmaY * sigmaY)) * edgeY;
  const gz = smoothstep(a.upperChestZ + 0.045 * scale, a.upperChestZ + 0.14 * scale, vz);
  const w = gx * gy * gz;
  if (w < 1e-4) return [0, 0, 0];
  const push = w * amount * 0.045 * scale;
  const side = vx >= 0 ? 1 : -1;
  // Push forward (+Z), slightly outward (±X) and subtly rounded downward (−Y) at larger sizes.
  const droop = amount > 0 ? -push * 0.18 : 0;
  return [side * push * 0.14, droop, push];
}

/**
 * Displacement of one mesh-space vertex under the gut sculpt; `amount` is −1 (flat) … 1 (full).
 * A single smooth anterior abdominal dome centred at (0, gutY), gated to the anterior skin and a
 * vertical belly band, pushing forward with a slight downward droop at larger sizes.
 */
export function gutDisplacement(
  vx: number,
  vy: number,
  vz: number,
  a: BodySculptAnchors,
  amount: number,
): [number, number, number] {
  if (amount === 0) return [0, 0, 0];
  const scale = a.scale ?? 1;
  const minY = a.gutY - 0.115 * scale;
  const maxY = a.gutY + 0.102 * scale;
  // Strict gates: anterior skin only, plus a vertical band so it never reaches the chest or hips.
  if (vz <= a.chestZ + 0.035 * scale) return [0, 0, 0];
  if (vy <= minY || vy >= maxY) return [0, 0, 0];

  const sigmaX = 0.115 * scale;
  const sigmaY = 0.095 * scale;
  const dx = vx;
  const dy = vy - a.gutY;
  const gx = Math.exp(-(dx * dx) / (2 * sigmaX * sigmaX));
  const edgeY =
    smoothstep(minY, minY + 0.03 * scale, vy) * smoothstep(maxY, maxY - 0.03 * scale, vy);
  const gy = Math.exp(-(dy * dy) / (2 * sigmaY * sigmaY)) * edgeY;
  const gz = smoothstep(a.chestZ + 0.035 * scale, a.chestZ + 0.13 * scale, vz);
  const w = gx * gy * gz;
  if (w < 1e-4) return [0, 0, 0];
  const push = w * amount * 0.05 * scale;
  // Push forward (+Z); at larger sizes it droops slightly downward; negative amount tucks inward.
  const droop = amount > 0 ? -0.12 * push : 0;
  return [0, droop, push];
}

/**
 * Smooth, symmetric procedural vertex deformations (breast, gut, glutes, spherical chibi head)
 * applied in proportioned mesh space, followed by vertex normal recomputation.
 */
function applySculptDeformations(
  mb: MeshBake,
  skel: THREE.Skeleton,
  st: BodyState,
  sculpt: SculptParams,
  headScale: number,
  breast: number,
  gut: number,
): void {
  const breastAmount = (breast - 0.5) * 2;
  const gutAmount = (gut - 0.5) * 2;
  if (breastAmount === 0 && gutAmount === 0 && sculpt.glutes === 0 && sculpt.chibiHead <= 0) return;

  const posAttr = mb.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
  const out = posAttr.array as Float32Array;
  const count = mb.src.count;

  const boneMeshPos = (human: HumanBone, outV: THREE.Vector3): boolean => {
    const bone = st.humans.get(human);
    if (!bone) return false;
    const idx = skel.bones.indexOf(bone);
    if (idx < 0) return false;
    outV.set(st.prop[idx * 3]!, st.prop[idx * 3 + 1]!, st.prop[idx * 3 + 2]!).applyMatrix4(mb.rootToMesh);
    return true;
  };

  if (breastAmount !== 0 || gutAmount !== 0) {
    // Shared anchors (mesh space) with sane fallbacks for rigs that omit the optional `upperChest`.
    const hasSpine = boneMeshPos('spine', tmpBoneA);
    const hasChest = boneMeshPos('chest', tmpBoneB);
    const hasUpper = boneMeshPos('upperChest', tmpBoneC);
    const hasNeck = boneMeshPos('neck', tmpBoneD);
    const spineY = hasSpine ? tmpBoneA.y : hasChest ? tmpBoneB.y - 0.14 : 0;
    const chestY = hasChest ? tmpBoneB.y : spineY;
    const chestZ = hasChest ? tmpBoneB.z : 0;
    const upperChestY = hasUpper ? tmpBoneC.y : chestY + 0.1;
    const upperChestZ = hasUpper ? tmpBoneC.z : chestZ;
    const neckY = hasNeck ? tmpBoneD.y : upperChestY + 0.3;
    const anchors: BodySculptAnchors = {
      chestZ,
      gutY: hasUpper ? spineY + 0.45 * (upperChestY - spineY) : chestY,
      upperChestY,
      upperChestZ,
      neckY,
    };

    // 1. Gut (single smooth anterior abdominal dome, centred mid-torso).
    if (gutAmount !== 0) {
      for (let v = 0, o = 0; v < count; v++, o += 3) {
        const d = gutDisplacement(out[o]!, out[o + 1]!, out[o + 2]!, anchors, gutAmount);
        if (d[0] === 0 && d[1] === 0 && d[2] === 0) continue;
        out[o] += d[0];
        out[o + 1] += d[1];
        out[o + 2] += d[2];
      }
    }

    // 2. Breast (bilateral anatomical mounds, above the stomach, below the clavicles).
    if (breastAmount !== 0) {
      for (let v = 0, o = 0; v < count; v++, o += 3) {
        const d = breastDisplacement(out[o]!, out[o + 1]!, out[o + 2]!, anchors, breastAmount);
        if (d[0] === 0 && d[1] === 0 && d[2] === 0) continue;
        out[o] += d[0];
        out[o + 1] += d[1];
        out[o + 2] += d[2];
      }
    }
  }

  // 2. Glute size (posterior pelvis bilateral Gaussian)
  if (sculpt.glutes !== 0 && boneMeshPos('hips', tmpBoneA)) {
    const hipsX = tmpBoneA.x;
    const hipsY = tmpBoneA.y;
    const hipsZ = tmpBoneA.z;
    let legHalfSpan = 0.095;
    let gluteY = hipsY - 0.04;
    if (boneMeshPos('leftUpperLeg', tmpBoneB) && boneMeshPos('rightUpperLeg', tmpBoneC)) {
      legHalfSpan = Math.max(0.05, Math.abs(tmpBoneB.x - tmpBoneC.x) * 0.5);
      const legY = (tmpBoneB.y + tmpBoneC.y) * 0.5;
      gluteY = hipsY + (legY - hipsY) * 0.7;
    }
    const gluteX = legHalfSpan * 0.72;
    const sigmaX = legHalfSpan * 0.55;
    const sigmaY = 0.075;
    const inv2sx2 = 1 / (2 * sigmaX * sigmaX);
    const inv2sy2 = 1 / (2 * sigmaY * sigmaY);
    const amount = sculpt.glutes * 0.045;

    for (let v = 0, o = 0; v < count; v++, o += 3) {
      const vx = out[o]!;
      const vy = out[o + 1]!;
      const vz = out[o + 2]!;
      const dzBack = hipsZ - vz;
      if (dzBack <= 0.005) continue;
      const dxAbs = Math.abs(vx - hipsX) - gluteX;
      const dy = vy - gluteY;
      const gx = Math.exp(-(dxAbs * dxAbs) * inv2sx2);
      const gy = Math.exp(-(dy * dy) * inv2sy2);
      const gz = smoothstep(0.005, 0.055, dzBack);
      const w = gx * gy * gz;
      if (w < 1e-4) continue;
      const dispZ = Math.max(-dzBack * 0.65, w * amount);
      out[o + 2] = vz - dispZ;
      const side = vx - hipsX;
      if (Math.abs(side) > 1e-4) {
        out[o] = vx + Math.sign(side) * w * (sculpt.glutes * 0.008);
      }
    }
  }

  // 3. Stylised spherical chibi head (preserves neck seam)
  if (sculpt.chibiHead > 0 && boneMeshPos('head', tmpBoneA) && boneMeshPos('neck', tmpBoneB)) {
    const neckY = tmpBoneB.y;
    const hs = Math.max(0.5, headScale);
    const neckCutoff = neckY + 0.015 * hs;

    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;
    let headVertCount = 0;
    for (let v = 0, o = 0; v < count; v++, o += 3) {
      const vy = out[o + 1]!;
      if (vy <= neckCutoff) continue;
      const vx = out[o]!;
      const vz = out[o + 2]!;
      if (vx < minX) minX = vx;
      if (vx > maxX) maxX = vx;
      if (vy < minY) minY = vy;
      if (vy > maxY) maxY = vy;
      if (vz < minZ) minZ = vz;
      if (vz > maxZ) maxZ = vz;
      headVertCount++;
    }

    if (headVertCount > 0) {
      const cx = (minX + maxX) * 0.5;
      const cy = (minY + maxY) * 0.5;
      const cz = (minZ + maxZ) * 0.5;
      let sumR = 0;
      for (let v = 0, o = 0; v < count; v++, o += 3) {
        const vy = out[o + 1]!;
        if (vy <= neckCutoff) continue;
        sumR += Math.hypot(out[o]! - cx, vy - cy, out[o + 2]! - cz);
      }
      const meanR = sumR / headVertCount;
      const targetSphereR = meanR * 1.05;
      const blendStrength = sculpt.chibiHead * 0.65;
      const seamEnd = neckY + 0.045 * hs;

      for (let v = 0, o = 0; v < count; v++, o += 3) {
        const vy = out[o + 1]!;
        if (vy <= neckY) continue;
        const tNeck = smoothstep(neckY + 0.005, seamEnd, vy);
        if (tNeck < 1e-4) continue;
        const vx = out[o]!;
        const vz = out[o + 2]!;
        const dx = vx - cx;
        const dy = vy - cy;
        const dz = vz - cz;
        const r = Math.hypot(dx, dy, dz);
        if (r < 1e-5) continue;
        const targetR = r + (targetSphereR - r) * 0.55;
        const scale = targetR / r;
        const sx = cx + dx * scale;
        const sy = cy + dy * scale;
        const sz = cz + dz * scale;
        const w = blendStrength * tNeck;
        out[o] = vx + (sx - vx) * w;
        out[o + 1] = vy + (sy - vy) * w;
        out[o + 2] = vz + (sz - vz) * w;
      }
    }
  }

  posAttr.needsUpdate = true;
  mb.mesh.geometry.computeVertexNormals();
}

/**
 * Bakes the body into the bind geometry and re-binds:
 * 1. morphed vertices; morph-offset joints J (parent-relative jointOffsets),
 * 2. proportion pose in bind orientation: limb/torso bones scaled along their own +Y about their
 *    head, head uniformly; child heads placed at the parent's scaled end (no inherited scale);
 *    feet re-grounded; vertices linear-blend skinned under it,
 * 3. bones moved to the proportioned joints (scale 1), world update, `calculateInverses()`.
 */
function bake(
  skel: THREE.Skeleton,
  bind: BindData,
  st: BodyState,
  weights: Record<MorphName, number>,
  limb: number,
  torso: number,
  head: number,
  sculpt: SculptParams,
  breast: number,
  gut: number,
): void {
  const { restModel, parentIndex, order } = bind;
  const { delta, joint, prop, scaleOf } = st;
  const n = skel.bones.length;

  // Morph deltas (root space): mapped bones from jointOffsets, unmapped ones ride with the parent.
  for (let oi = 0; oi < n; oi++) {
    const i = order[oi]!;
    const human = st.humanOfIndex[i];
    const p = parentIndex[i]!;
    let dx = 0, dy = 0, dz = 0;
    if (human) {
      for (const morph of MORPH_NAMES) {
        const w = weights[morph];
        const off = w ? st.manifest.jointOffsets[morph]?.[human] : undefined;
        if (off) (dx += w * off[0]), (dy += w * off[1]), (dz += w * off[2]);
      }
    } else if (p >= 0) (dx = delta[p * 3]!), (dy = delta[p * 3 + 1]!), (dz = delta[p * 3 + 2]!);
    delta[i * 3] = dx;
    delta[i * 3 + 1] = dy;
    delta[i * 3 + 2] = dz;
    const e = restModel[i]!.elements;
    joint[i * 3] = e[12]! + dx;
    joint[i * 3 + 1] = e[13]! + dy;
    joint[i * 3 + 2] = e[14]! + dz;
    scaleOf[i * 3] = scaleOf[i * 3 + 1] = scaleOf[i * 3 + 2] = 1;
  }
  const setScale = (h: HumanBone, sx: number, sy: number, sz: number) => {
    const b = st.humans.get(h);
    if (!b) return;
    const i = skel.bones.indexOf(b);
    scaleOf[i * 3] = sx;
    scaleOf[i * 3 + 1] = sy;
    scaleOf[i * 3 + 2] = sz;
  };
  for (const h of LIMB_BONES) setScale(h, 1, limb, 1);
  for (const h of TORSO_BONES) setScale(h, 1, torso, 1);
  setScale('head', head, head, head);

  // Proportioned joints: child head = parent head + R_p · (s_p ⊙ R_pᵀ · (J − J_p)).
  for (let oi = 0; oi < n; oi++) {
    const i = order[oi]!;
    const p = parentIndex[i]!;
    if (p < 0) {
      prop[i * 3] = joint[i * 3]!;
      prop[i * 3 + 1] = joint[i * 3 + 1]!;
      prop[i * 3 + 2] = joint[i * 3 + 2]!;
      continue;
    }
    const r = restModel[p]!.elements;
    const ox = joint[i * 3]! - joint[p * 3]!, oy = joint[i * 3 + 1]! - joint[p * 3 + 1]!, oz = joint[i * 3 + 2]! - joint[p * 3 + 2]!;
    // Rᵀ·o (columns of R are e[0..2], e[4..6], e[8..10]), scaled, then R·.
    const lx = (r[0]! * ox + r[1]! * oy + r[2]! * oz) * scaleOf[p * 3]!;
    const ly = (r[4]! * ox + r[5]! * oy + r[6]! * oz) * scaleOf[p * 3 + 1]!;
    const lz = (r[8]! * ox + r[9]! * oy + r[10]! * oz) * scaleOf[p * 3 + 2]!;
    prop[i * 3] = prop[p * 3]! + r[0]! * lx + r[4]! * ly + r[8]! * lz;
    prop[i * 3 + 1] = prop[p * 3 + 1]! + r[1]! * lx + r[5]! * ly + r[9]! * lz;
    prop[i * 3 + 2] = prop[p * 3 + 2]! + r[2]! * lx + r[6]! * ly + r[10]! * lz;
  }

  // Keep the feet on the ground: lower the hips subtree by what the legs lost.
  if (st.feet.length) {
    let shift = 0;
    for (const f of st.feet) shift += joint[f * 3 + 1]! - prop[f * 3 + 1]!;
    shift /= st.feet.length;
    for (let i = 0; i < n; i++) if (st.inHipsTree[i]) prop[i * 3 + 1]! += shift;

    let minFootY = Infinity;
    for (const f of st.feet) minFootY = Math.min(minFootY, prop[f * 3 + 1]!);
    st.footSoleOffset = Number.isFinite(minFootY) ? Math.max(0, minFootY) : 0;
  } else {
    st.footSoleOffset = 0;
  }

  // Skin matrices K = T(P) · R·S·Rᵀ · T(−J), in mesh space; normal matrix = R·S⁻¹·Rᵀ.
  for (const mb of bind.bakes) {
    for (let i = 0; i < n; i++) {
      const r = restModel[i]!.elements;
      const sx = scaleOf[i * 3]!, sy = scaleOf[i * 3 + 1]!, sz = scaleOf[i * 3 + 2]!;
      const k = st.skin[i]!;
      const e = k.elements;
      // A = R · diag(s) · Rᵀ, column-major.
      for (let c = 0; c < 3; c++) {
        for (let rI = 0; rI < 3; rI++) {
          e[c * 4 + rI] = r[rI]! * sx * r[c]! + r[4 + rI]! * sy * r[4 + c]! + r[8 + rI]! * sz * r[8 + c]!;
        }
        e[c * 4 + 3] = 0;
      }
      const jx = joint[i * 3]!, jy = joint[i * 3 + 1]!, jz = joint[i * 3 + 2]!;
      e[12] = prop[i * 3]! - (e[0]! * jx + e[4]! * jy + e[8]! * jz);
      e[13] = prop[i * 3 + 1]! - (e[1]! * jx + e[5]! * jy + e[9]! * jz);
      e[14] = prop[i * 3 + 2]! - (e[2]! * jx + e[6]! * jy + e[10]! * jz);
      e[15] = 1;
      k.premultiply(mb.rootToMesh).multiply(mb.meshToRoot);
      st.normal[i]!.getNormalMatrix(k);
    }
    bakeMesh(mb, st, weights);
    applySculptDeformations(mb, skel, st, sculpt, head, breast, gut);
  }

  // Bones at the proportioned joints, rest orientation, unit scale.
  for (let i = 0; i < n; i++) {
    const bone = skel.bones[i]!;
    const p = parentIndex[i]!;
    const v = st.rebound[i]!;
    if (p >= 0) {
      v.set(prop[i * 3]! - prop[p * 3]!, prop[i * 3 + 1]! - prop[p * 3 + 1]!, prop[i * 3 + 2]! - prop[p * 3 + 2]!);
      v.applyMatrix3(bind.toParentLocal.get(bone)!);
    } else {
      const e = restModel[i]!.elements;
      v.set(prop[i * 3]! - e[12]!, prop[i * 3 + 1]! - e[13]!, prop[i * 3 + 2]! - e[14]!);
      v.applyMatrix3(bind.toParentLocal.get(bone)!).add(bind.restPositions.get(bone)!);
    }
    bone.position.copy(v);
  }

  // Re-bind so the baked skin and the moved joints agree.
  bind.root.updateWorldMatrix(true, true);
  skel.calculateInverses();
  for (const mesh of bind.meshes) {
    mesh.updateWorldMatrix(false, false);
    mesh.bindMatrix.copy(mesh.matrixWorld);
    mesh.bindMatrixInverse.copy(mesh.matrixWorld).invert();
  }
}

/**
 * Distance in character-root metres from the lowest of `leftFoot`/`rightFoot` bone head to `y = 0`
 * at bind pose after feet re-grounding (scaled by `rootScale`), or `0` before the first bake.
 */
export function getFootSoleOffset(bind: BindData): number {
  const st = states.get(bind);
  if (!st) return 0;
  return st.footSoleOffset * (bind.root.scale.y || 1);
}

/**
 * Applies body sliders, an optional character-root hips offset, and a pose. When the morph weights
 * or proportions change, the body is baked into the bind geometry and the skeleton re-bound;
 * `rootScale` (height) is a root scale; `poseRootOffset` translates the hips without a re-bind;
 * the pose is rotations only (`bone.quaternion = restQuat * poseQuat`), never a re-bind.
 */
export function applyBody(
  skel: THREE.Skeleton,
  bind: BindData,
  manifest: RigManifest,
  b: BodyParams,
  pose: Partial<Record<HumanBone, Quat>>,
  poseRootOffset?: Vec3,
): { rootScale: number; footSoleOffset: number } {
  let st = states.get(bind);
  if (!st || st.manifest !== manifest) {
    st = makeState(skel, manifest);
    states.set(bind, st);
  }

  for (const bone of skel.bones) {
    bone.quaternion.copy(bind.restQuats.get(bone)!);
    bone.scale.set(1, 1, 1);
  }

  const weights = bodyToMorphWeights(b);
  const p = bodyToProportions(b);
  const sculpt = bodyToSculptParams(b);
  const breast = clamp01(b.breast ?? 0.5);
  const gut = clamp01(b.gut ?? b.bust ?? 0.5);
  // `bodyMorphKey` covers morphs, proportions, glutes and chibi; breast and gut are appended so a
  // change to either still re-bakes (and `bodyToSculptParams`'s deprecated `bust` stays neutral).
  const key = `${bodyMorphKey(b)}|breast:${breast}|gut:${gut}`;
  if (key !== st.key) {
    bake(skel, bind, st, weights, p.limbLength, p.torsoLength, p.headScale, sculpt, breast, gut);
    st.key = key;
  } else {
    skel.bones.forEach((bone, i) => bone.position.copy(st.rebound[i]!));
  }

  if (poseRootOffset && (poseRootOffset[0] !== 0 || poseRootOffset[1] !== 0 || poseRootOffset[2] !== 0)) {
    const hips = st.humans.get('hips');
    const toLocal = hips && bind.toParentLocal.get(hips);
    if (hips && toLocal) {
      const invScale = 1 / (p.rootScale || 1);
      tmpV
        .set(poseRootOffset[0] * invScale, poseRootOffset[1] * invScale, poseRootOffset[2] * invScale)
        .applyMatrix3(toLocal);
      hips.position.add(tmpV);
    }
  }

  bind.root.scale.setScalar(p.rootScale);

  for (const [human, q] of Object.entries(pose) as [HumanBone, Quat | undefined][]) {
    const bone = q && st.humans.get(human);
    if (bone) bone.quaternion.multiply(tmpQ.set(q[0], q[1], q[2], q[3]).normalize());
  }

  bind.root.updateMatrixWorld(true);

  return { rootScale: p.rootScale, footSoleOffset: st.footSoleOffset * p.rootScale };
}
