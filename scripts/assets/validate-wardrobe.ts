/**
 * Contract validator for the 15 MakeHuman Community CC0 1.0 wardrobe GLB assets
 * (7 clothing + hat in public/models/clothing/, 8 hairstyles in public/models/hair/)
 * and public/models/wardrobe.manifest.json.
 *
 * Regression guards enforced:
 *   - ZERO KHR_mesh_quantization on all 15 GLBs (raw Float32 metric POSITION, identity bind-pose IBMs)
 *   - Raw POSITION bbox in true metric metres (y in [0, 1.85], |x| <= 0.8)
 *   - 0 vertices weighted to `head` (or legs/feet) on tee/sweater/jacket
 *   - 0 vertices weighted to `foot_*`/`ball_*` on pants/shorts/skirt
 *   - 0% L+R leg cross-blending on pants/shorts
 *   - Positive outward clearance from mannequin rest mesh (0 interior clipping) & < 0.5% inverted winding on clothing
 *   - Lightweight total size <= 2.5 MB (<= 350 KB per file)
 *
 * Run: node scripts/assets/validate-wardrobe.ts   (or: npm run validate:wardrobe)
 * Exits 0 when every check passes, 1 otherwise.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO, Primitive } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import * as THREE from 'three';

const MAX_BYTES_PER_FILE = 350 * 1024;
const MAX_TOTAL_BYTES = 2.5 * 1024 * 1024;
const MAX_TRIANGLES = 12000;
const GLB_MAGIC = 0x46546c67; // 'glTF'

type ValidationRole = 'top' | 'bottom' | 'skirt' | 'hat' | 'hair';

interface ExpectedSpec {
  id: string;
  category: 'clothing' | 'hair';
  role: ValidationRole;
  minYRange: [number, number];
  maxYRange: [number, number];
}

const EXPECTED_ITEMS: readonly ExpectedSpec[] = [
  { id: 'tee', category: 'clothing', role: 'top', minYRange: [0.68, 1.05], maxYRange: [1.35, 1.50] },
  { id: 'sweater', category: 'clothing', role: 'top', minYRange: [0.68, 1.05], maxYRange: [1.35, 1.50] },
  { id: 'jacket', category: 'clothing', role: 'top', minYRange: [0.68, 1.05], maxYRange: [1.35, 1.50] },
  { id: 'shorts', category: 'clothing', role: 'bottom', minYRange: [0.55, 0.82], maxYRange: [0.90, 1.12] },
  { id: 'pants', category: 'clothing', role: 'bottom', minYRange: [0.02, 0.20], maxYRange: [0.90, 1.12] },
  { id: 'skirt', category: 'clothing', role: 'skirt', minYRange: [0.02, 0.50], maxYRange: [0.90, 1.12] },
  { id: 'hat', category: 'clothing', role: 'hat', minYRange: [1.48, 1.65], maxYRange: [1.62, 1.78] },
  { id: 'short-clean', category: 'hair', role: 'hair', minYRange: [1.35, 1.55], maxYRange: [1.62, 1.76] },
  { id: 'short-messy', category: 'hair', role: 'hair', minYRange: [1.35, 1.55], maxYRange: [1.62, 1.76] },
  { id: 'medium-clean', category: 'hair', role: 'hair', minYRange: [1.20, 1.48], maxYRange: [1.62, 1.76] },
  { id: 'medium-messy', category: 'hair', role: 'hair', minYRange: [1.20, 1.48], maxYRange: [1.62, 1.76] },
  { id: 'long-clean', category: 'hair', role: 'hair', minYRange: [0.80, 1.25], maxYRange: [1.62, 1.76] },
  { id: 'long-messy', category: 'hair', role: 'hair', minYRange: [0.80, 1.30], maxYRange: [1.62, 1.76] },
  { id: 'ponytail-short', category: 'hair', role: 'hair', minYRange: [1.10, 1.45], maxYRange: [1.62, 1.76] },
  { id: 'ponytail-long', category: 'hair', role: 'hair', minYRange: [0.85, 1.25], maxYRange: [1.62, 1.76] },
];

interface ManifestItem {
  id?: unknown;
  category?: unknown;
  path?: unknown;
  triangles?: unknown;
  bytes?: unknown;
  license?: unknown;
  source?: unknown;
  author?: unknown;
  sourceUrl?: unknown;
}

interface WardrobeManifest {
  version?: unknown;
  skeleton?: {
    jointCount?: unknown;
    jointNames?: unknown;
  };
  items?: ManifestItem[];
}

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = resolve(here, '../../public');
const modelsDir = resolve(publicDir, 'models');

const failures: string[] = [];
const fail = (msg: string) => failures.push(msg);
const info: string[] = [];

function gridKey(cx: number, cy: number, cz: number): number {
  return (cx * 73856093) ^ (cy * 19349663) ^ (cz * 83492791);
}

interface SpatialGrid {
  cellSize: number;
  cells: Map<number, number[]>;
  pos: Float32Array;
  nrm: Float32Array;
  count: number;
}

function buildSpatialGrid(pos: Float32Array, nrm: Float32Array, count: number, cellSize = 0.02): SpatialGrid {
  const cells = new Map<number, number[]>();
  for (let i = 0; i < count; i++) {
    const cx = Math.floor(pos[i * 3]! / cellSize);
    const cy = Math.floor(pos[i * 3 + 1]! / cellSize);
    const cz = Math.floor(pos[i * 3 + 2]! / cellSize);
    const key = gridKey(cx, cy, cz);
    let arr = cells.get(key);
    if (!arr) cells.set(key, (arr = []));
    arr.push(i);
  }
  return { cellSize, cells, pos, nrm, count };
}

function findNearest(grid: SpatialGrid, qx: number, qy: number, qz: number): { index: number; distSq: number } {
  const { cellSize: cs, cells, pos, count } = grid;
  const cx = Math.floor(qx / cs);
  const cy = Math.floor(qy / cs);
  const cz = Math.floor(qz / cs);
  let best = -1;
  let bestD = Infinity;
  for (let radius = 0; radius <= 8; radius++) {
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dz = -radius; dz <= radius; dz++) {
          if (radius > 0 && Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== radius) continue;
          const arr = cells.get(gridKey(cx + dx, cy + dy, cz + dz));
          if (!arr) continue;
          for (const j of arr) {
            const ddx = pos[j * 3]! - qx;
            const ddy = pos[j * 3 + 1]! - qy;
            const ddz = pos[j * 3 + 2]! - qz;
            const d = ddx * ddx + ddy * ddy + ddz * ddz;
            if (d < bestD) {
              bestD = d;
              best = j;
            }
          }
        }
      }
    }
    if (best >= 0 && bestD <= radius * cs * (radius * cs)) break;
  }
  if (best < 0) {
    for (let j = 0; j < count; j++) {
      const ddx = pos[j * 3]! - qx;
      const ddy = pos[j * 3 + 1]! - qy;
      const ddz = pos[j * 3 + 2]! - qz;
      const d = ddx * ddx + ddy * ddy + ddz * ddz;
      if (d < bestD) {
        bestD = d;
        best = j;
      }
    }
  }
  return { index: best, distSq: bestD };
}

async function main(): Promise<void> {
  await MeshoptDecoder.ready;
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

  // Load mannequin.glb joint list & dequantized metric rest surface as authoritative reference
  // The pre-MakeHuman-engine mannequin the legacy garments are fitted to (reference only, not shipped).
  const mannequinPath = resolve(publicDir, '../scripts/assets/reference/mannequin-v6.glb');
  if (!existsSync(mannequinPath)) {
    fail(`Missing reference mannequin GLB: ${mannequinPath}`);
    return;
  }
  const mannequinDoc = await io.read(mannequinPath);
  const mannequinRoot = mannequinDoc.getRoot();
  const mannequinSkin = mannequinRoot.listSkins()[0];
  if (!mannequinSkin) {
    fail('Reference mannequin.glb missing skin');
    return;
  }
  const mannequinJoints = mannequinSkin.listJoints();
  const expectedJointNames = mannequinJoints.map((j) => j.getName());
  const jointIdx = (name: string) => expectedJointNames.indexOf(name);

  // Build dequantized mannequin rest mesh + outward normals for clearance & winding checks
  const mIbm = mannequinSkin.getInverseBindMatrices()!;
  const mBoneMats = mannequinJoints.map((j, i) =>
    new THREE.Matrix4()
      .fromArray(j.getWorldMatrix() as unknown as number[])
      .multiply(new THREE.Matrix4().fromArray(mIbm.getElement(i, new Array(16)) as number[])),
  );
  const mPts: number[] = [];
  const mIdx: number[] = [];
  const mv = [0, 0, 0];
  const mjj = [0, 0, 0, 0];
  const mww = [0, 0, 0, 0];
  const mpv = new THREE.Vector3();
  const macc = new THREE.Vector3();
  const mtmp = new THREE.Vector3();
  for (const mesh of mannequinRoot.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const baseV = mPts.length / 3;
      const pos = prim.getAttribute('POSITION')!;
      const jn = prim.getAttribute('JOINTS_0')!;
      const wt = prim.getAttribute('WEIGHTS_0')!;
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, mv);
        jn.getElement(i, mjj);
        wt.getElement(i, mww);
        mpv.set(mv[0]!, mv[1]!, mv[2]!);
        macc.set(0, 0, 0);
        for (let k = 0; k < 4; k++) {
          if (!mww[k]) continue;
          mtmp.copy(mpv).applyMatrix4(mBoneMats[Math.round(mjj[k]!)]!);
          macc.addScaledVector(mtmp, mww[k]!);
        }
        mPts.push(macc.x, macc.y, macc.z);
      }
      const idx = prim.getIndices();
      if (idx) {
        const arr = idx.getArray()!;
        for (let i = 0; i < arr.length; i++) mIdx.push(baseV + arr[i]!);
      }
    }
  }
  const mCount = mPts.length / 3;
  const mPos = new Float32Array(mPts);
  const mNrm = new Float32Array(mCount * 3);
  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const fn = new THREE.Vector3();
  for (let t = 0; t < mIdx.length; t += 3) {
    const a = mIdx[t]!;
    const b = mIdx[t + 1]!;
    const c = mIdx[t + 2]!;
    v0.set(mPos[a * 3]!, mPos[a * 3 + 1]!, mPos[a * 3 + 2]!);
    v1.set(mPos[b * 3]!, mPos[b * 3 + 1]!, mPos[b * 3 + 2]!);
    v2.set(mPos[c * 3]!, mPos[c * 3 + 1]!, mPos[c * 3 + 2]!);
    e1.subVectors(v1, v0);
    e2.subVectors(v2, v0);
    fn.crossVectors(e1, e2);
    for (const vi of [a, b, c]) {
      mNrm[vi * 3]! += fn.x;
      mNrm[vi * 3 + 1]! += fn.y;
      mNrm[vi * 3 + 2]! += fn.z;
    }
  }
  for (let i = 0; i < mCount; i++) {
    const l = Math.hypot(mNrm[i * 3]!, mNrm[i * 3 + 1]!, mNrm[i * 3 + 2]!) || 1;
    mNrm[i * 3]! /= l;
    mNrm[i * 3 + 1]! /= l;
    mNrm[i * 3 + 2]! /= l;
  }
  const mannequinGrid = buildSpatialGrid(mPos, mNrm, mCount, 0.02);

  // Joint sets for weight-bleed regression guards
  const headIdx = jointIdx('head');
  const footSet = new Set(['foot_l', 'foot_r', 'ball_l', 'ball_r'].map(jointIdx));
  const leftLegSet = new Set(['thigh_l', 'calf_l', 'foot_l', 'ball_l'].map(jointIdx));
  const rightLegSet = new Set(['thigh_r', 'calf_r', 'foot_r', 'ball_r'].map(jointIdx));
  const topDisallowedSet = new Set([
    headIdx,
    ...leftLegSet,
    ...rightLegSet,
  ]);
  const bottomDisallowedSet = new Set([
    headIdx,
    jointIdx('neck_01'),
    jointIdx('clavicle_l'),
    jointIdx('clavicle_r'),
    jointIdx('upperarm_l'),
    jointIdx('lowerarm_l'),
    jointIdx('hand_l'),
    jointIdx('upperarm_r'),
    jointIdx('lowerarm_r'),
    jointIdx('hand_r'),
    ...footSet,
  ]);

  // Validate wardrobe.manifest.json
  const manifestPath = resolve(modelsDir, 'wardrobe.manifest.json');
  if (!existsSync(manifestPath)) {
    fail(`Missing manifest: ${manifestPath}`);
    return;
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as WardrobeManifest;
  if (manifest.version !== 1) fail(`manifest.version=${String(manifest.version)} !== 1`);
  const manifestItems = Array.isArray(manifest.items) ? manifest.items : [];
  if (manifestItems.length !== EXPECTED_ITEMS.length) {
    fail(`manifest.items length=${manifestItems.length}, expected ${EXPECTED_ITEMS.length}`);
  }
  const manifestById = new Map(manifestItems.map((m) => [String(m.id ?? ''), m]));

  let totalBytes = 0;
  const identity = new THREE.Matrix4();

  for (const spec of EXPECTED_ITEMS) {
    const relPath = `models/${spec.category}/${spec.id}.glb`;
    const glbPath = resolve(publicDir, relPath);
    const tag = `${spec.category}/${spec.id}`;

    if (!existsSync(glbPath)) {
      fail(`${tag}: missing GLB ${glbPath}`);
      continue;
    }

    const bytes = statSync(glbPath).size;
    totalBytes += bytes;
    if (bytes === 0) {
      fail(`${tag}: empty file`);
      continue;
    }
    if (bytes > MAX_BYTES_PER_FILE) {
      fail(`${tag}: size ${bytes} bytes exceeds ${MAX_BYTES_PER_FILE}`);
    }

    const header = readFileSync(glbPath).subarray(0, 4);
    if (header.length < 4 || header.readUInt32LE(0) !== GLB_MAGIC) {
      fail(`${tag}: invalid GLB magic`);
      continue;
    }

    const mItem = manifestById.get(spec.id);
    if (!mItem) {
      fail(`${tag}: missing entry in wardrobe.manifest.json`);
    } else {
      if (mItem.path !== relPath) fail(`${tag}: manifest path="${String(mItem.path)}" !== "${relPath}"`);
      if (mItem.license !== 'CC0 1.0 Universal') fail(`${tag}: manifest license="${String(mItem.license)}" !== "CC0 1.0 Universal"`);
      if (typeof mItem.author !== 'string' || !mItem.author) fail(`${tag}: manifest missing author`);
      if (typeof mItem.sourceUrl !== 'string' || !mItem.sourceUrl) fail(`${tag}: manifest missing sourceUrl`);
    }

    const doc = await io.read(glbPath);
    const root = doc.getRoot();

    // Regression Guard #1: ZERO KHR_mesh_quantization
    const extNames = root.listExtensionsUsed().map((e) => e.extensionName);
    if (extNames.includes('KHR_mesh_quantization')) {
      fail(`${tag}: uses forbidden KHR_mesh_quantization extension (${extNames.join(', ')})`);
    }

    const skins = root.listSkins();
    if (skins.length !== 1) {
      fail(`${tag}: expected 1 skin, found ${skins.length}`);
      continue;
    }
    const skin = skins[0]!;
    const joints = skin.listJoints();
    if (joints.length !== expectedJointNames.length) {
      fail(`${tag}: skin joint count=${joints.length}, expected ${expectedJointNames.length}`);
    } else {
      for (let j = 0; j < joints.length; j++) {
        if (joints[j]!.getName() !== expectedJointNames[j]) {
          fail(`${tag}: joint[${j}]="${joints[j]!.getName()}", expected "${expectedJointNames[j]}"`);
          break;
        }
      }
    }

    const meshNodes = root.listNodes().filter((n) => n.getMesh() !== null);
    if (meshNodes.length !== 1) {
      fail(`${tag}: expected 1 mesh node, found ${meshNodes.length}`);
    } else {
      const extras = meshNodes[0]!.getExtras() as { jointNames?: unknown };
      if (!Array.isArray(extras?.jointNames) || extras.jointNames.length !== expectedJointNames.length) {
        fail(`${tag}: mesh node extras.jointNames missing or wrong length`);
      }
    }

    if (root.listTextures().length !== 0) {
      fail(`${tag}: expected 0 textures, found ${root.listTextures().length}`);
    }
    if (root.listAnimations().length !== 0) {
      fail(`${tag}: expected 0 animations, found ${root.listAnimations().length}`);
    }

    for (const mat of root.listMaterials()) {
      if (Math.abs(mat.getMetallicFactor()) > 1e-4) {
        fail(`${tag}: material metallicFactor=${mat.getMetallicFactor()}, expected 0`);
      }
      if (Math.abs(mat.getRoughnessFactor() - 0.72) > 0.05) {
        fail(`${tag}: material roughnessFactor=${mat.getRoughnessFactor()}, expected ~0.72`);
      }
      if (!mat.getDoubleSided()) {
        fail(`${tag}: material must be doubleSided=true`);
      }
    }

    // Validate exact identity bind-pose IBMs (joint.world * IBM == I)
    const ibmArr = skin.getInverseBindMatrices()?.getArray();
    if (!ibmArr) {
      fail(`${tag}: missing inverseBindMatrices`);
      continue;
    }
    let maxIbmErr = 0;
    for (let i = 0; i < joints.length; i++) {
      const sm = new THREE.Matrix4()
        .fromArray(joints[i]!.getWorldMatrix() as unknown as number[])
        .multiply(new THREE.Matrix4().fromArray(ibmArr, i * 16));
      for (let k = 0; k < 16; k++) {
        maxIbmErr = Math.max(maxIbmErr, Math.abs(sm.elements[k]! - identity.elements[k]!));
      }
    }
    if (maxIbmErr > 1e-3) {
      fail(`${tag}: inverseBindMatrices not in identity metric bind space (maxErr=${maxIbmErr.toExponential(2)})`);
    }

    let triangles = 0;
    let badVerts = 0;
    let badWeights = 0;
    let headBleed = 0;
    let disallowedBleed = 0;
    let footBleed = 0;
    let lrLegCross = 0;
    let clipVerts = 0;
    let invTris = 0;
    let minClearance = Infinity;

    const rawBox = new THREE.Box3();
    const va = [0, 0, 0];
    const na = [0, 0, 0];
    const ja = [0, 0, 0, 0];
    const wa = [0, 0, 0, 0];
    const pv = new THREE.Vector3();

    for (const mesh of root.listMeshes()) {
      for (const prim of mesh.listPrimitives()) {
        if (prim.getMode() !== Primitive.Mode.TRIANGLES) {
          fail(`${tag}: primitive mode ${prim.getMode()} is not TRIANGLES`);
        }
        const pos = prim.getAttribute('POSITION');
        const norm = prim.getAttribute('NORMAL');
        const jn = prim.getAttribute('JOINTS_0');
        const wt = prim.getAttribute('WEIGHTS_0');
        if (!pos || !norm || !jn || !wt) {
          fail(`${tag}: primitive missing POSITION/NORMAL/JOINTS_0/WEIGHTS_0`);
          continue;
        }
        if (pos.getNormalized()) {
          fail(`${tag}: POSITION attribute must be unquantized Float32 (normalized=false)`);
        }

        const vCount = pos.getCount();
        const rawPos = new Float32Array(vCount * 3);
        const idx = prim.getIndices();
        triangles += (idx ? idx.getCount() : vCount) / 3;

        for (let i = 0; i < vCount; i++) {
          pos.getElement(i, va);
          norm.getElement(i, na);
          jn.getElement(i, ja);
          wt.getElement(i, wa);
          if (
            !Number.isFinite(va[0]) ||
            !Number.isFinite(va[1]) ||
            !Number.isFinite(va[2]) ||
            !Number.isFinite(na[0]) ||
            !Number.isFinite(na[1]) ||
            !Number.isFinite(na[2])
          ) {
            badVerts++;
            continue;
          }
          const wSum = wa[0]! + wa[1]! + wa[2]! + wa[3]!;
          if (
            !Number.isFinite(wSum) ||
            Math.abs(wSum - 1) > 0.02 ||
            wa.some((w) => w < -1e-4) ||
            ja.some((ji) => ji < 0 || ji >= joints.length)
          ) {
            badWeights++;
          }

          const x = va[0]!;
          const y = va[1]!;
          const z = va[2]!;
          rawPos[i * 3] = x;
          rawPos[i * 3 + 1] = y;
          rawPos[i * 3 + 2] = z;
          pv.set(x, y, z);
          rawBox.expandByPoint(pv);

          let hasHead = false;
          let hasFoot = false;
          let hasL = false;
          let hasR = false;
          let hasDisallowed = false;

          for (let k = 0; k < 4; k++) {
            const w = wa[k]!;
            if (w <= 1e-4) continue;
            const ji = Math.round(ja[k]!);
            if (ji === headIdx) hasHead = true;
            if (footSet.has(ji)) hasFoot = true;
            if (leftLegSet.has(ji)) hasL = true;
            if (rightLegSet.has(ji)) hasR = true;
            if (spec.role === 'top' && topDisallowedSet.has(ji)) hasDisallowed = true;
            if ((spec.role === 'bottom' || spec.role === 'skirt') && bottomDisallowedSet.has(ji)) {
              hasDisallowed = true;
            }
          }

          if (hasHead) headBleed++;
          if (hasFoot) footBleed++;
          if (hasL && hasR) lrLegCross++;
          if (hasDisallowed) disallowedBleed++;

          // Clearance check on all clothing items (including hat)
          if (spec.category === 'clothing') {
            const near = findNearest(mannequinGrid, x, y, z);
            if (near.index >= 0 && near.distSq < 0.04 * 0.04) {
              const ni = near.index;
              const signed =
                (x - mPos[ni * 3]!) * mNrm[ni * 3]! +
                (y - mPos[ni * 3 + 1]!) * mNrm[ni * 3 + 1]! +
                (z - mPos[ni * 3 + 2]!) * mNrm[ni * 3 + 2]!;
              if (signed < minClearance) minClearance = signed;
              if (signed < 0) clipVerts++;
            }
          }
        }

        // Outward winding check on clothing garments
        if (idx && (spec.role === 'top' || spec.role === 'bottom' || spec.role === 'skirt')) {
          const arr = idx.getArray()!;
          for (let t = 0; t < arr.length; t += 3) {
            const a = arr[t]!;
            const b = arr[t + 1]!;
            const c = arr[t + 2]!;
            v0.set(rawPos[a * 3]!, rawPos[a * 3 + 1]!, rawPos[a * 3 + 2]!);
            v1.set(rawPos[b * 3]!, rawPos[b * 3 + 1]!, rawPos[b * 3 + 2]!);
            v2.set(rawPos[c * 3]!, rawPos[c * 3 + 1]!, rawPos[c * 3 + 2]!);
            e1.subVectors(v1, v0);
            e2.subVectors(v2, v0);
            fn.crossVectors(e1, e2);
            const cx = (v0.x + v1.x + v2.x) / 3;
            const cy = (v0.y + v1.y + v2.y) / 3;
            const cz = (v0.z + v1.z + v2.z) / 3;
            const near = findNearest(mannequinGrid, cx, cy, cz);
            if (near.index >= 0) {
              const ox = cx - mPos[near.index * 3]!;
              const oy = cy - mPos[near.index * 3 + 1]!;
              const oz = cz - mPos[near.index * 3 + 2]!;
              if (fn.x * ox + fn.y * oy + fn.z * oz < 0) invTris++;
            }
          }
        }
      }
    }

    if (triangles <= 0 || triangles > MAX_TRIANGLES) {
      fail(`${tag}: triangle count ${triangles} out of range (1..${MAX_TRIANGLES})`);
    }
    if (badVerts > 0) fail(`${tag}: ${badVerts} vertices with non-finite POSITION/NORMAL`);
    if (badWeights > 0) fail(`${tag}: ${badWeights} vertices with invalid JOINTS_0/WEIGHTS_0`);

    // Regression Guard #2: Raw metric POSITION bbox (not quantized [-1, 1])
    if (rawBox.min.y < 0 || rawBox.max.y > 1.85 || Math.abs(rawBox.min.x) > 0.8 || Math.abs(rawBox.max.x) > 0.8) {
      fail(
        `${tag}: raw POSITION bbox out of metric bounds X=[${rawBox.min.x.toFixed(3)},${rawBox.max.x.toFixed(3)}] Y=[${rawBox.min.y.toFixed(3)},${rawBox.max.y.toFixed(3)}]`,
      );
    }
    if (rawBox.min.y < spec.minYRange[0] || rawBox.min.y > spec.minYRange[1]) {
      fail(
        `${tag}: bbox minY=${rawBox.min.y.toFixed(3)} outside expected [${spec.minYRange[0]}, ${spec.minYRange[1]}]`,
      );
    }
    if (rawBox.max.y < spec.maxYRange[0] || rawBox.max.y > spec.maxYRange[1]) {
      fail(
        `${tag}: bbox maxY=${rawBox.max.y.toFixed(3)} outside expected [${spec.maxYRange[0]}, ${spec.maxYRange[1]}]`,
      );
    }

    // Regression Guard #3: Region-locked skin weight bleed checks
    if (spec.role === 'top') {
      if (headBleed > 0) fail(`${tag}: ${headBleed} vertices weighted to head (expected 0)`);
      if (disallowedBleed > 0) fail(`${tag}: ${disallowedBleed} vertices weighted to disallowed leg/head bones`);
    }
    if (spec.role === 'bottom' || spec.role === 'skirt') {
      if (footBleed > 0) fail(`${tag}: ${footBleed} vertices weighted to foot/ball bones (expected 0)`);
      if (disallowedBleed > 0) fail(`${tag}: ${disallowedBleed} vertices weighted to disallowed upper-body/foot bones`);
    }
    if (spec.role === 'bottom' && lrLegCross > 0) {
      fail(`${tag}: ${lrLegCross} vertices have L+R leg cross-blending (expected 0)`);
    }

    // Regression Guard #4: Positive outward clearance & outward winding on clothing
    if (spec.category === 'clothing' && clipVerts > 0) {
      fail(`${tag}: ${clipVerts} vertices clip inside mannequin rest mesh (minClearance=${(minClearance * 1000).toFixed(1)}mm)`);
    }
    if (spec.role === 'top' || spec.role === 'bottom' || spec.role === 'skirt') {
      const invPct = triangles > 0 ? (100 * invTris) / triangles : 0;
      if (invPct >= 0.5) {
        fail(`${tag}: ${invPct.toFixed(2)}% inverted triangle winding (must be < 0.5%)`);
      }
    }

    const clrStr =
      spec.category === 'clothing' && Number.isFinite(minClearance)
        ? ` clr=${(minClearance * 1000).toFixed(1)}mm`
        : '';
    info.push(
      `${tag.padEnd(24)} ${(bytes / 1024).toFixed(1).padStart(6)} KB  ${String(triangles).padStart(5)} tris  Y=[${rawBox.min.y.toFixed(3)}, ${rawBox.max.y.toFixed(3)}]${clrStr}`,
    );
  }

  if (totalBytes > MAX_TOTAL_BYTES) {
    fail(`total wardrobe GLB size ${totalBytes} bytes exceeds ${MAX_TOTAL_BYTES}`);
  }
  info.push(`TOTAL: ${(totalBytes / 1024).toFixed(1)} KB across ${EXPECTED_ITEMS.length} GLBs`);
}

main()
  .catch((err: unknown) => fail(`exception: ${err instanceof Error ? err.stack : String(err)}`))
  .finally(() => {
    for (const line of info) console.log(`  ${line}`);
    if (failures.length) {
      console.error(`validate-wardrobe: FAIL (${failures.length})`);
      for (const f of failures) console.error(`  x ${f}`);
      process.exitCode = 1;
    } else {
      console.log('validate-wardrobe: PASS');
    }
  });
