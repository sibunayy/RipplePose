import * as THREE from 'three';
import type { BodyParams, Quat, Vec3 } from '../doc/types';
import type { HumanBone } from '../rig/humanBones';
import { bodyToProportions } from './bodyParams';

/** HumanBone -> skeleton bone name. */
export interface RigManifest {
  version: 1;
  /** HumanBone → bone name. Optional bones may be absent. */
  bones: Partial<Record<HumanBone, string>>;
}

/**
 * One MakeHuman body from the engine, in the mesh space of the figure's skinned mesh (metres,
 * Y up, feet on the ground): vertex positions and normals in render-vertex order, and every
 * bone's head indexed like `skeleton.bones`.
 */
export interface BodyShape {
  /** changes whenever the shape changes */
  key: string;
  positions: Float32Array;
  normals: Float32Array;
  heads: Float32Array;
  /** all 19,158 hm08 vertices in the same frame (garments hang off them); absent in old callers */
  mhPositions?: Float32Array;
}

/** Read-only float copy of a skinned mesh's bind geometry; shared by every instance of it. */
export interface BakeSource {
  count: number;
  basePos: Float32Array;
  baseNrm: Float32Array | null;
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
  const si = geo.getAttribute('skinIndex');
  const skinIndex = new Uint16Array(si.count * 4);
  for (let i = 0; i < si.count * 4; i++) skinIndex[i] = si.getComponent(i >> 2, i & 3);
  src = {
    count: pos.count,
    basePos: floatCopy(pos),
    baseNrm: nrm ? floatCopy(nrm) : null,
    skinIndex,
    skinWeight: floatCopy(geo.getAttribute('skinWeight')),
  };
  bakeSources.set(geo, src);
  return src;
}

/**
 * Gives the mesh its own render geometry: position + normal written by the CPU bake, and its own
 * copy of the index and skin attributes (so disposing one instance never frees another's GPU buffers).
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
  /** Key of the last bake (shape + proportions). */
  key: string;
  humans: Map<HumanBone, THREE.Bone>;
  /** Per-bone (sx, sy, sz) proportion scale. */
  scaleOf: Float64Array;
  inHipsTree: Uint8Array;
  feet: number[];
  /** Root-space: body joint J and proportioned joint P (xyz per bone). */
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
  const hips = humans.get('hips');
  const inHipsTree = new Uint8Array(n);
  skel.bones.forEach((b, i) => {
    for (let p: THREE.Object3D | null = b; p; p = p.parent) if (p === hips) inHipsTree[i] = 1;
  });
  return {
    manifest,
    key: '',
    humans,
    scaleOf: new Float64Array(n * 3),
    inHipsTree,
    feet: FEET.map((f) => humans.get(f)).filter((b): b is THREE.Bone => !!b).map((b) => skel.bones.indexOf(b)),
    joint: new Float64Array(n * 3),
    prop: new Float64Array(n * 3),
    skin: skel.bones.map(() => new THREE.Matrix4()),
    normal: skel.bones.map(() => new THREE.Matrix3()),
    rebound: skel.bones.map(() => new THREE.Vector3()),
    footSoleOffset: 0,
  };
}

/** Vertex loop: linear-blend skinning of the body under the proportion pose. Allocation-free. */
function bakeMesh(b: MeshBake, st: BodyState, srcPos: Float32Array, srcNrm: Float32Array | null): void {
  const { src } = b;
  const posAttr = b.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
  const nrmAttr = b.mesh.geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const out = posAttr.array as Float32Array;
  const outN = nrmAttr ? (nrmAttr.array as Float32Array) : null;
  const { skinIndex, skinWeight } = src;
  const skin = st.skin;
  const nm = st.normal;
  for (let v = 0, o = 0; v < src.count; v++, o += 3) {
    const x = srcPos[o]!, y = srcPos[o + 1]!, z = srcPos[o + 2]!;
    let nx = 0, ny = 0, nz = 0;
    if (srcNrm) (nx = srcNrm[o]!), (ny = srcNrm[o + 1]!), (nz = srcNrm[o + 2]!);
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
  b.mesh.geometry.computeBoundingBox();
  b.mesh.geometry.computeBoundingSphere();
}

/**
 * Bakes the body into the bind geometry and re-binds:
 * 1. body joints J: the engine's bone heads (or the rest joints when there is no shape),
 * 2. proportion pose in bind orientation: limb/torso bones scaled along their own +Y about their
 *    head, head uniformly; child heads placed at the parent's scaled end (no inherited scale);
 *    feet re-grounded; body vertices linear-blend skinned under it,
 * 3. bones moved to the proportioned joints (scale 1), world update, `calculateInverses()`.
 * Bone orientations stay the rest frames, so a pose means the same on every body.
 */
function bake(
  skel: THREE.Skeleton,
  bind: BindData,
  st: BodyState,
  shape: BodyShape | undefined,
  limb: number,
  torso: number,
  head: number,
): void {
  const { restModel, parentIndex, order } = bind;
  const { joint, prop, scaleOf } = st;
  const n = skel.bones.length;

  for (let i = 0; i < n; i++) {
    if (shape) {
      joint[i * 3] = shape.heads[i * 3]!;
      joint[i * 3 + 1] = shape.heads[i * 3 + 1]!;
      joint[i * 3 + 2] = shape.heads[i * 3 + 2]!;
    } else {
      const e = restModel[i]!.elements;
      joint[i * 3] = e[12]!;
      joint[i * 3 + 1] = e[13]!;
      joint[i * 3 + 2] = e[14]!;
    }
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
    const own = shape && shape.positions.length === mb.src.count * 3;
    bakeMesh(mb, st, own ? shape.positions : mb.src.basePos, own ? shape.normals : mb.src.baseNrm);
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
 * Bakes another mesh's rest positions (same mesh space as the body, e.g. a fitted garment) under
 * the body's last proportion pose, so garments follow the anime/chibi/heroic proportions exactly
 * like the skin under them. `skinIndex` holds skeleton bone indices. Returns false before the
 * body's first bake.
 */
export function bakeLikeBody(bind: BindData, src: Float32Array, skinIndex: ArrayLike<number>, skinWeight: ArrayLike<number>, out: Float32Array): boolean {
  const st = states.get(bind);
  if (!st || !st.key) return false;
  const skin = st.skin;
  for (let v = 0, o = 0; o < src.length; v++, o += 3) {
    const x = src[o]!, y = src[o + 1]!, z = src[o + 2]!;
    let sx = 0, sy = 0, sz = 0, wsum = 0;
    for (let j = v * 4, je = j + 4; j < je; j++) {
      const w = skinWeight[j]!;
      if (!w) continue;
      wsum += w;
      const e = skin[skinIndex[j]!]!.elements;
      sx += w * (e[0]! * x + e[4]! * y + e[8]! * z + e[12]!);
      sy += w * (e[1]! * x + e[5]! * y + e[9]! * z + e[13]!);
      sz += w * (e[2]! * x + e[6]! * y + e[10]! * z + e[14]!);
    }
    if (wsum > 0) (out[o] = sx / wsum), (out[o + 1] = sy / wsum), (out[o + 2] = sz / wsum);
    else (out[o] = x), (out[o + 1] = y), (out[o + 2] = z);
  }
  return true;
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
 * Applies a body (the engine's MakeHuman shape plus the style proportion layer), an optional
 * character-root hips offset, and a pose. When the shape or proportions change, the body is
 * baked into the bind geometry and the skeleton re-bound; the style's `rootScale` is a root
 * scale; `poseRootOffset` translates the hips without a re-bind; the pose is rotations only
 * (`bone.quaternion = restQuat * poseQuat`), never a re-bind and never an engine run.
 */
export function applyBody(
  skel: THREE.Skeleton,
  bind: BindData,
  manifest: RigManifest,
  b: BodyParams,
  pose: Partial<Record<HumanBone, Quat>>,
  poseRootOffset?: Vec3,
  shape?: BodyShape,
): { rootScale: number; footSoleOffset: number; rebaked: boolean } {
  let st = states.get(bind);
  if (!st || st.manifest !== manifest) {
    st = makeState(skel, manifest);
    states.set(bind, st);
  }

  for (const bone of skel.bones) {
    bone.quaternion.copy(bind.restQuats.get(bone)!);
    bone.scale.set(1, 1, 1);
  }

  const p = bodyToProportions(b);
  const key = `${shape?.key ?? 'rest'}|${p.limbLength},${p.torsoLength},${p.headScale}`;
  const rebaked = key !== st.key;
  if (rebaked) {
    bake(skel, bind, st, shape, p.limbLength, p.torsoLength, p.headScale);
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

  return { rootScale: p.rootScale, footSoleOffset: st.footSoleOffset * p.rootScale, rebaked };
}
