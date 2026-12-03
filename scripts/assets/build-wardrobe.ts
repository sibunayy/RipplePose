/**
 * Builds the 15 CC0 1.0 MakeHuman Community wardrobe GLB assets
 * (7 clothing + hat, 8 hairstyles) into public/models/clothing/ and public/models/hair/.
 *
 * Run: node scripts/assets/build-wardrobe.ts
 * Requires: SOURCE_DIR=<folder> holding the extracted MakeHuman asset packs + hm08_base.obj.
 * (This builder is retired in Phase 4 of the MakeHuman port; garments are then built from the
 * pinned CC0 packs by scripts/mh-pack.)
 *
 * No Blender is used. The converter:
 *   1. Parses each MakeHuman .mhclo + .obj and evaluates the exact .mhclo barycentric
 *      vertex mapping against hm08_base.obj so assets sculpted on different character
 *      macros all refit to the canonical hm08 neutral mesh.
 *   2. Applies the exact affine transform mapping hm08_base.obj onto public/models/mannequin.glb's
 *      dequantized metric bind pose (feet at y = 0, crown at y = 1.6594, head/chest Z aligned to < 1 mm).
 *   3. Optionally strips lower-body connected components (e.g. pants from a suit pack)
 *      when building standalone tops like the tailored jacket.
 *   4. Simplifies any garment over the 8,000-triangle budget BEFORE clearance, winding & skinning.
 *   5. Enforces generous skin clearance on clothing (>= 7 mm baseline, >= 9.5 mm on high-flex
 *      zones: shoulders, elbows, hips, knees, chest/belly) along the mannequin's outward normal.
 *   6. Verifies every clothing triangle's outward winding against the vector from the nearest
 *      mannequin surface point (flipping any inverted triangle indices), then recomputes smooth
 *      area-weighted vertex normals.
 *   7. Transfers region-locked skin weights (zero head bleed on tops, zero foot/ball bleed on
 *      bottoms/skirt, strict 0% L+R leg isolation on pants/shorts, sleeve-to-arm isolation on tops)
 *      followed by 3 passes of mesh-adjacency Laplacian smoothing, top-4 truncation & normalization.
 *   8. Writes unquantized Float32 metric GLBs (ZERO KHR_mesh_quantization!) with exact identity
 *      bind-pose IBMs and lossless EXT_meshopt_compression (FILTER) buffer compression.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, Node, NodeIO, Primitive } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { prune, reorder, simplify } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import * as THREE from 'three';

const here = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(here, '../..');
const modelsDir = resolve(rootDir, 'public/models');
/** The pre-MakeHuman-engine mannequin the legacy garments are fitted to (build/test reference only, not shipped). */
const LEGACY_MANNEQUIN = resolve(rootDir, 'scripts/assets/reference/mannequin-v6.glb');
const sourceDir = process.env.SOURCE_DIR ?? '';
if (!sourceDir) {
  console.error(
    'Set SOURCE_DIR=<folder holding the extracted MakeHuman asset packs and hm08_base.obj>. Where each source file comes from is listed in CREDITS.md.',
  );
  process.exit(2);
}

const MAX_TRIANGLES = 8000;
const BASE_SKIN_CLEARANCE = 0.0075; // 7.5 mm baseline outward clearance on torso/legs
const FLEX_SKIN_CLEARANCE = 0.0098; // 9.8 mm outward clearance on high-flex zones
const CLAY_COLOR: [number, number, number, number] = [0.78, 0.76, 0.73, 1.0];

// ---------------------------------------------------------------------------
// Asset table (every bundled garment, hat and hairstyle + its CC0 provenance)
// ---------------------------------------------------------------------------

type SkinRole = 'top' | 'bottom' | 'skirt' | 'hat' | 'hair-short' | 'hair-long';

interface WardrobeSpec {
  id: string;
  category: 'clothing' | 'hair';
  label: string;
  mhcloRel: string;
  source: string;
  author: string;
  sourceUrl: string;
  pack: string;
  /** whether generous outward skin clearance & winding verification apply */
  applyClothingClearance: boolean;
  /** region-locked skinning profile */
  skinRole: SkinRole;
  /** drop any connected mesh component whose minY (metres) is below this threshold */
  minComponentY?: number;
}

const WARDROBE: readonly WardrobeSpec[] = [
  // --- Clothing ---
  {
    id: 'tee',
    category: 'clothing',
    label: 'Casual Tee',
    mhcloRel: 'shirts01/clothes/toigo_basic_tucked_t-shirt/toigo_basic_tucked_t-shirt.mhclo',
    source: 'toigo_basic_tucked_t-shirt',
    author: 'MargaretToigo',
    sourceUrl: 'http://www.makehumancommunity.org/node/1203',
    pack: 'Shirts 01',
    applyClothingClearance: true,
    skinRole: 'top',
  },
  {
    id: 'sweater',
    category: 'clothing',
    label: 'Fisherman Sweater',
    mhcloRel: 'shirts01/clothes/toigo_fisherman_sweater/toigo_fisherman_sweater.mhclo',
    source: 'toigo_fisherman_sweater',
    author: 'MargaretToigo',
    sourceUrl: 'http://www.makehumancommunity.org/node/1187',
    pack: 'Shirts 01',
    applyClothingClearance: true,
    skinRole: 'top',
  },
  {
    id: 'jacket',
    category: 'clothing',
    label: 'Tailored Jacket',
    mhcloRel: 'suits01/clothes/toigo_male_suit_tie_and_jacket/toigo_male_suit_tie_and_jacket.mhclo',
    source: 'toigo_male_suit_tie_and_jacket',
    author: 'MargaretToigo',
    sourceUrl: 'http://www.makehumancommunity.org/node/1265',
    pack: 'Suits 01',
    applyClothingClearance: true,
    skinRole: 'top',
    minComponentY: 0.5, // strip pants component (minY ~0.07), keep jacket + lapels + tie + buttons
  },
  {
    id: 'shorts',
    category: 'clothing',
    label: 'Denim Shorts',
    mhcloRel: 'pants01/clothes/cortu_jeans_shorts/cortu_jeans_shorts.mhclo',
    source: 'cortu_jeans_shorts',
    author: 'Cortu',
    sourceUrl: 'http://www.makehumancommunity.org/node/2800',
    pack: 'Pants 01',
    applyClothingClearance: true,
    skinRole: 'bottom',
  },
  {
    id: 'pants',
    category: 'clothing',
    label: 'Tailored Pants',
    mhcloRel: 'pants01/clothes/toigo_wool_pants/toigo_wool_pants.mhclo',
    source: 'toigo_wool_pants',
    author: 'MargaretToigo',
    sourceUrl: 'http://www.makehumancommunity.org/node/1194',
    pack: 'Pants 01',
    applyClothingClearance: true,
    skinRole: 'bottom',
  },
  {
    id: 'skirt',
    category: 'clothing',
    label: 'Draped Skirt',
    mhcloRel: 'skirts01/clothes/toigo_long_full_skirt/toigo_long_full_skirt.mhclo',
    source: 'toigo_long_full_skirt',
    author: 'MargaretToigo',
    sourceUrl: 'http://www.makehumancommunity.org/node/1727',
    pack: 'Skirts 01',
    applyClothingClearance: true,
    skinRole: 'skirt',
  },
  {
    id: 'hat',
    category: 'clothing',
    label: 'Fedora Hat',
    mhcloRel: 'makehuman_system_assets/clothes/fedora01/fedora01.mhclo',
    source: 'fedora01',
    author: 'MakeHuman Project',
    sourceUrl: 'https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html',
    pack: 'MakeHuman system assets',
    applyClothingClearance: false,
    skinRole: 'hat',
  },
  // --- Hair ---
  {
    id: 'short-clean',
    category: 'hair',
    label: 'Short Clean',
    mhcloRel: 'makehuman_system_assets/hair/short02/short02.mhclo',
    source: 'short02',
    author: 'MakeHuman Project',
    sourceUrl: 'https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html',
    pack: 'MakeHuman system assets',
    applyClothingClearance: false,
    skinRole: 'hair-short',
  },
  {
    id: 'short-messy',
    category: 'hair',
    label: 'Short Messy',
    mhcloRel: 'hair01/hair/cortu_short_messy_hair/cortu_short_messy_hair.mhclo',
    source: 'cortu_short_messy_hair',
    author: 'Cortu',
    sourceUrl: 'http://www.makehumancommunity.org/node/2809',
    pack: 'Hair 01',
    applyClothingClearance: false,
    skinRole: 'hair-short',
  },
  {
    id: 'medium-clean',
    category: 'hair',
    label: 'Shoulder-Length Clean',
    mhcloRel: 'hair01/hair/toigo_blunt_bob/toigo_blunt_bob.mhclo',
    source: 'toigo_blunt_bob',
    author: 'MargaretToigo',
    sourceUrl: 'http://www.makehumancommunity.org/node/1669',
    pack: 'Hair 01',
    applyClothingClearance: false,
    skinRole: 'hair-short',
  },
  {
    id: 'medium-messy',
    category: 'hair',
    label: 'Shoulder-Length Messy',
    mhcloRel: 'hair01/hair/cortu_shaggy_green_hair/cortu_shaggy_green_hair.mhclo',
    source: 'cortu_shaggy_green_hair',
    author: 'Cortu',
    sourceUrl: 'http://www.makehumancommunity.org/node/2811',
    pack: 'Hair 01',
    applyClothingClearance: false,
    skinRole: 'hair-short',
  },
  {
    id: 'long-clean',
    category: 'hair',
    label: 'Long Clean',
    mhcloRel: 'makehuman_system_assets/hair/long01/long01.mhclo',
    source: 'long01',
    author: 'MakeHuman Project',
    sourceUrl: 'https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html',
    pack: 'MakeHuman system assets',
    applyClothingClearance: false,
    skinRole: 'hair-long',
  },
  {
    id: 'long-messy',
    category: 'hair',
    label: 'Long Messy',
    mhcloRel: 'hair01/hair/o4saken_long01/o4saken_long01.mhclo',
    source: 'o4saken_long01',
    author: 'punkduck',
    sourceUrl: 'http://www.makehumancommunity.org/node/1471',
    pack: 'Hair 01',
    applyClothingClearance: false,
    skinRole: 'hair-long',
  },
  {
    id: 'ponytail-short',
    category: 'hair',
    label: 'Short Ponytail',
    mhcloRel: 'makehuman_system_assets/hair/ponytail01/ponytail01.mhclo',
    source: 'ponytail01',
    author: 'MakeHuman Project',
    sourceUrl: 'https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html',
    pack: 'MakeHuman system assets',
    applyClothingClearance: false,
    skinRole: 'hair-short',
  },
  {
    id: 'ponytail-long',
    category: 'hair',
    label: 'Long Braid',
    mhcloRel: 'makehuman_system_assets/hair/braid01/braid01.mhclo',
    source: 'braid01',
    author: 'MakeHuman Project',
    sourceUrl: 'https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html',
    pack: 'MakeHuman system assets',
    applyClothingClearance: false,
    skinRole: 'hair-long',
  },
];

// ---------------------------------------------------------------------------
// OBJ & MHCLO parsing
// ---------------------------------------------------------------------------

interface ObjMesh {
  positions: Float32Array; // xyz per vertex
  indices: Uint32Array; // triangle indices
}

function parseObj(path: string): ObjMesh {
  const lines = readFileSync(path, 'utf8').split(/\r?\n/);
  const pos: number[] = [];
  const faces: number[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line[0] === '#') continue;
    const p = line.split(/\s+/);
    if (p[0] === 'v') {
      pos.push(Number(p[1]), Number(p[2]), Number(p[3]));
    } else if (p[0] === 'f') {
      const n = p.length - 1;
      const idx: number[] = new Array(n);
      for (let k = 0; k < n; k++) {
        const s = p[k + 1]!.split('/')[0]!;
        const vi = Number(s);
        idx[k] = vi > 0 ? vi - 1 : pos.length / 3 + vi;
      }
      for (let k = 1; k + 1 < n; k++) faces.push(idx[0]!, idx[k]!, idx[k + 1]!);
    }
  }
  const vertexCount = pos.length / 3;
  for (const i of faces) {
    if (i < 0 || i >= vertexCount) {
      throw new Error(`${path}: face index ${i} out of range (${vertexCount} verts)`);
    }
  }
  return { positions: new Float32Array(pos), indices: new Uint32Array(faces) };
}

/**
 * Evaluates a MakeHuman .mhclo file against the canonical hm08 base mesh,
 * producing refitted vertex positions in hm08 decimetre space + triangulated faces from its .obj.
 */
function loadMhcloFittedMesh(mhcloPath: string, hmBase: Float32Array): ObjMesh {
  const lines = readFileSync(mhcloPath, 'utf8').split(/\r?\n/);
  let objFile = '';
  let xs: [number, number, number] | null = null;
  let ys: [number, number, number] | null = null;
  let zs: [number, number, number] | null = null;
  let inVerts = false;
  const fitted: number[] = [];

  const getScale = (sc: [number, number, number] | null, axis: number): number => {
    if (!sc) return 1;
    const d = Math.abs(hmBase[sc[0] * 3 + axis]! - hmBase[sc[1] * 3 + axis]!);
    return sc[2] > 1e-8 ? d / sc[2] : 1;
  };

  let sx = 1;
  let sy = 1;
  let sz = 1;

  for (const raw of lines) {
    const l = raw.trim();
    if (!l || l[0] === '#') continue;
    if (!inVerts) {
      const p = l.split(/\s+/);
      if (p[0] === 'obj_file') objFile = p.slice(1).join(' ');
      else if (p[0] === 'x_scale') xs = [Number(p[1]), Number(p[2]), Number(p[3])];
      else if (p[0] === 'y_scale') ys = [Number(p[1]), Number(p[2]), Number(p[3])];
      else if (p[0] === 'z_scale') zs = [Number(p[1]), Number(p[2]), Number(p[3])];
      else if (p[0] === 'verts') {
        inVerts = true;
        sx = getScale(xs, 0);
        sy = getScale(ys, 1);
        sz = getScale(zs, 2);
      }
    } else {
      if (l.startsWith('delete_verts')) break;
      if (l.startsWith('material') || l.startsWith('tag') || l.startsWith('name')) continue;
      const p = l.split(/\s+/);
      if (p.length === 1 && /^\d+$/.test(p[0]!)) {
        const vi = Number(p[0]);
        fitted.push(hmBase[vi * 3]!, hmBase[vi * 3 + 1]!, hmBase[vi * 3 + 2]!);
      } else if (p.length >= 9) {
        const v0 = Number(p[0]);
        const v1 = Number(p[1]);
        const v2 = Number(p[2]);
        const w0 = Number(p[3]);
        const w1 = Number(p[4]);
        const w2 = Number(p[5]);
        const dx = Number(p[6]);
        const dy = Number(p[7]);
        const dz = Number(p[8]);
        const bx = w0 * hmBase[v0 * 3]! + w1 * hmBase[v1 * 3]! + w2 * hmBase[v2 * 3]! + dx * sx;
        const by = w0 * hmBase[v0 * 3 + 1]! + w1 * hmBase[v1 * 3 + 1]! + w2 * hmBase[v2 * 3 + 1]! + dy * sy;
        const bz = w0 * hmBase[v0 * 3 + 2]! + w1 * hmBase[v1 * 3 + 2]! + w2 * hmBase[v2 * 3 + 2]! + dz * sz;
        fitted.push(bx, by, bz);
      }
    }
  }

  if (!objFile) throw new Error(`${mhcloPath}: missing obj_file`);
  const objPath = resolve(dirname(mhcloPath), objFile);
  if (!existsSync(objPath)) throw new Error(`${mhcloPath}: missing OBJ ${objPath}`);
  const obj = parseObj(objPath);
  const objVertCount = obj.positions.length / 3;
  const fitVertCount = fitted.length / 3;
  if (fitVertCount !== objVertCount) {
    throw new Error(`${mhcloPath}: fitted verts (${fitVertCount}) !== obj verts (${objVertCount})`);
  }
  return { positions: new Float32Array(fitted), indices: obj.indices };
}

/** Filters out connected components whose minimum Y is below `minComponentY`, compacting buffers. */
function filterComponentsByMinY(pos: Float32Array, indices: Uint32Array, minComponentY: number): ObjMesh {
  const n = pos.length / 3;
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  const find = (a: number): number => {
    let cur = a;
    while (parent[cur] !== cur) {
      parent[cur] = parent[parent[cur]!]!;
      cur = parent[cur]!;
    }
    return cur;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };

  for (let t = 0; t < indices.length; t += 3) {
    union(indices[t]!, indices[t + 1]!);
    union(indices[t + 1]!, indices[t + 2]!);
  }

  const compMinY = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    const y = pos[i * 3 + 1]!;
    const prev = compMinY.get(r);
    if (prev === undefined || y < prev) compMinY.set(r, y);
  }

  const remap = new Int32Array(n).fill(-1);
  const newPos: number[] = [];
  for (let i = 0; i < n; i++) {
    if ((compMinY.get(find(i)) ?? -Infinity) >= minComponentY) {
      remap[i] = newPos.length / 3;
      newPos.push(pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!);
    }
  }

  const newIdx: number[] = [];
  for (let t = 0; t < indices.length; t += 3) {
    const a = remap[indices[t]!]!;
    const b = remap[indices[t + 1]!]!;
    const c = remap[indices[t + 2]!]!;
    if (a >= 0 && b >= 0 && c >= 0) newIdx.push(a, b, c);
  }
  return { positions: new Float32Array(newPos), indices: new Uint32Array(newIdx) };
}

/** Simplifies raw geometry BEFORE clearance, winding fix, and skin weight transfer. */
async function simplifyGeometry(
  mesh: ObjMesh,
  targetTriangles: number,
  lockBorder: boolean,
): Promise<ObjMesh> {
  const curTris = mesh.indices.length / 3;
  if (curTris <= targetTriangles) return mesh;

  const tmpDoc = new Document();
  const prim = tmpDoc.createPrimitive().setMode(Primitive.Mode.TRIANGLES);
  prim.setAttribute(
    'POSITION',
    tmpDoc.createAccessor('pos').setType('VEC3').setArray(mesh.positions.slice() as Float32Array<ArrayBuffer>),
  );
  prim.setIndices(
    tmpDoc.createAccessor('idx').setArray(mesh.indices.slice() as Uint32Array<ArrayBuffer>),
  );
  const node = tmpDoc.createNode('tmp').setMesh(tmpDoc.createMesh('tmp').addPrimitive(prim));
  tmpDoc.createScene('scene').addChild(node);

  await tmpDoc.transform(
    simplify({
      ratio: targetTriangles / curTris,
      error: lockBorder ? 0.012 : 0.025,
      lockBorder,
      simplifier: MeshoptSimplifier,
    }),
  );

  const outPrim = tmpDoc.getRoot().listMeshes()[0]!.listPrimitives()[0]!;
  const posAcc = outPrim.getAttribute('POSITION')!;
  const idxAcc = outPrim.getIndices()!;
  const outPos = new Float32Array(posAcc.getCount() * 3);
  const v = [0, 0, 0];
  for (let i = 0; i < posAcc.getCount(); i++) {
    posAcc.getElement(i, v);
    outPos[i * 3] = v[0]!;
    outPos[i * 3 + 1] = v[1]!;
    outPos[i * 3 + 2] = v[2]!;
  }
  const rawIdx = idxAcc.getArray()!;
  const outIdx = new Uint32Array(rawIdx.length);
  for (let i = 0; i < rawIdx.length; i++) outIdx[i] = rawIdx[i]!;
  return { positions: outPos, indices: outIdx };
}

// ---------------------------------------------------------------------------
// Mannequin reference (dequantized metric rest surface + skeleton), loaded once
// ---------------------------------------------------------------------------

interface MannequinRef {
  joints: { name: string; node: Node; world: THREE.Matrix4 }[];
  jointNames: string[];
  jointIndexByName: Map<string, number>;
  restPos: Float32Array; // xyz per vertex (metres)
  restNormals: Float32Array; // xyz per vertex (outward, from triangle mesh)
  restJoints: Uint8Array; // 4 joint indices per vertex (skin order)
  restWeights: Float32Array; // 4 weights per vertex
  dominantJoint: Uint8Array; // highest-weight joint per mannequin vertex
  vertexCount: number;
  grid: Grid;
}

async function loadMannequin(io: NodeIO): Promise<MannequinRef> {
  const doc = await io.read(LEGACY_MANNEQUIN);
  const root = doc.getRoot();
  const skin = root.listSkins()[0]!;
  const joints = skin.listJoints();

  const jointsInfo = joints.map((node) => ({
    name: node.getName(),
    node,
    world: new THREE.Matrix4().fromArray(node.getWorldMatrix() as unknown as number[]),
  }));
  const jointNames = jointsInfo.map((j) => j.name);
  const jointIndexByName = new Map(jointNames.map((n, i) => [n, i]));

  const ibm = skin.getInverseBindMatrices()!;
  const boneMats = joints.map((joint, i) =>
    new THREE.Matrix4()
      .fromArray(joint.getWorldMatrix() as unknown as number[])
      .multiply(new THREE.Matrix4().fromArray(ibm.getElement(i, new Array(16)) as number[])),
  );

  const pts: number[] = [];
  const jarr: number[] = [];
  const warr: number[] = [];
  const domArr: number[] = [];
  const allIndices: number[] = [];
  const v = [0, 0, 0];
  const jj = [0, 0, 0, 0];
  const ww = [0, 0, 0, 0];
  const acc = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  const pv = new THREE.Vector3();

  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const baseVertex = pts.length / 3;
      const pos = prim.getAttribute('POSITION')!;
      const jn = prim.getAttribute('JOINTS_0')!;
      const wt = prim.getAttribute('WEIGHTS_0')!;
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, v);
        jn.getElement(i, jj);
        wt.getElement(i, ww);
        pv.set(v[0]!, v[1]!, v[2]!);
        acc.set(0, 0, 0);
        let bestJ = 0;
        let bestW = -1;
        for (let k = 0; k < 4; k++) {
          const w = ww[k]!;
          const ji = Math.round(jj[k]!);
          if (w > bestW) {
            bestW = w;
            bestJ = ji;
          }
          if (!w) continue;
          tmp.copy(pv).applyMatrix4(boneMats[ji]!);
          acc.addScaledVector(tmp, w);
        }
        pts.push(acc.x, acc.y, acc.z);
        jarr.push(Math.round(jj[0]!), Math.round(jj[1]!), Math.round(jj[2]!), Math.round(jj[3]!));
        warr.push(ww[0]!, ww[1]!, ww[2]!, ww[3]!);
        domArr.push(bestJ);
      }
      const idx = prim.getIndices();
      if (idx) {
        const arr = idx.getArray()!;
        for (let i = 0; i < arr.length; i++) allIndices.push(baseVertex + arr[i]!);
      }
    }
  }

  const vertexCount = pts.length / 3;
  const restPos = new Float32Array(pts);
  const restNormals = computeSmoothNormals(restPos, new Uint32Array(allIndices));
  const grid = buildGrid(restPos, vertexCount, 0.015);
  return {
    joints: jointsInfo,
    jointNames,
    jointIndexByName,
    restPos,
    restNormals,
    restJoints: new Uint8Array(jarr),
    restWeights: new Float32Array(warr),
    dominantJoint: new Uint8Array(domArr),
    vertexCount,
    grid,
  };
}

// ---------------------------------------------------------------------------
// Spatial hash grid + alignment
// ---------------------------------------------------------------------------

interface Grid {
  cellSize: number;
  cells: Map<number, number[]>;
}

function gridKey(cx: number, cy: number, cz: number): number {
  return (cx * 73856093) ^ (cy * 19349663) ^ (cz * 83492791);
}

function buildGrid(pos: Float32Array, count: number, cellSize: number): Grid {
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
  return { cellSize, cells };
}

function findNearestMannequinVertex(
  qx: number,
  qy: number,
  qz: number,
  mannequin: MannequinRef,
  predicate?: (mi: number) => boolean,
): { index: number; distSq: number } {
  const { grid, restPos, vertexCount } = mannequin;
  const cs = grid.cellSize;
  const cx = Math.floor(qx / cs);
  const cy = Math.floor(qy / cs);
  const cz = Math.floor(qz / cs);

  let best = -1;
  let bestD = Infinity;
  for (let radius = 0; radius <= 12; radius++) {
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dz = -radius; dz <= radius; dz++) {
          if (radius > 0 && Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== radius) continue;
          const arr = grid.cells.get(gridKey(cx + dx, cy + dy, cz + dz));
          if (!arr) continue;
          for (const j of arr) {
            if (predicate && !predicate(j)) continue;
            const ddx = restPos[j * 3]! - qx;
            const ddy = restPos[j * 3 + 1]! - qy;
            const ddz = restPos[j * 3 + 2]! - qz;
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
    for (let j = 0; j < vertexCount; j++) {
      if (predicate && !predicate(j)) continue;
      const ddx = restPos[j * 3]! - qx;
      const ddy = restPos[j * 3 + 1]! - qy;
      const ddz = restPos[j * 3 + 2]! - qz;
      const d = ddx * ddx + ddy * ddy + ddz * ddz;
      if (d < bestD) {
        bestD = d;
        best = j;
      }
    }
  }
  return { index: best, distSq: bestD };
}

interface Alignment {
  scale: number;
  offsetX: number;
  offsetY: number;
  offsetZ: number;
}

/**
 * Computes the exact affine transform mapping hm08_base.obj body vertices (first 13,380 verts)
 * onto mannequin.glb's bind pose:
 *   - scale + offsetY match feet (y=0) and crown (y=1.6594) exactly
 *   - offsetZ matches mean Z of the head+upper-torso region so hair, hat, and collars sit centered
 */
function computeAlignment(mannequin: MannequinRef, hmBase: Float32Array): Alignment {
  let mMinY = Infinity;
  let mMaxY = -Infinity;
  let mHeadZSum = 0;
  let mHeadCount = 0;
  for (let i = 0; i < mannequin.vertexCount; i++) {
    const y = mannequin.restPos[i * 3 + 1]!;
    const z = mannequin.restPos[i * 3 + 2]!;
    if (y < mMinY) mMinY = y;
    if (y > mMaxY) mMaxY = y;
    if (y >= 1.45) {
      mHeadZSum += z;
      mHeadCount++;
    }
  }

  const bodyVertCount = Math.min(13380, hmBase.length / 3);
  let hMinY = Infinity;
  let hMaxY = -Infinity;
  for (let i = 0; i < bodyVertCount; i++) {
    const y = hmBase[i * 3 + 1]!;
    if (y < hMinY) hMinY = y;
    if (y > hMaxY) hMaxY = y;
  }

  const scale = (mMaxY - mMinY) / (hMaxY - hMinY);
  const offsetY = mMinY - scale * hMinY;

  let hHeadZSum = 0;
  let hHeadCount = 0;
  for (let i = 0; i < bodyVertCount; i++) {
    const y = hmBase[i * 3 + 1]! * scale + offsetY;
    if (y >= 1.45) {
      hHeadZSum += hmBase[i * 3 + 2]! * scale;
      hHeadCount++;
    }
  }
  const offsetZ = mHeadZSum / mHeadCount - hHeadZSum / hHeadCount;
  return { scale, offsetX: 0, offsetY, offsetZ };
}

// ---------------------------------------------------------------------------
// Clearance, outward winding & region-locked skin weight transfer
// ---------------------------------------------------------------------------

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0 || 1)));
  return t * t * (3 - 2 * t);
}

/**
 * Computes desired outward skin clearance (metres) for a clothing vertex at (x, y, z):
 *   - >= 7.5 mm baseline everywhere on torso/legs
 *   - >= 9.8 mm around high-flex zones: shoulders, elbows, hips, knees, anterior chest/belly
 */
function targetClearanceAt(x: number, y: number, z: number): number {
  const ax = Math.abs(x);
  let flex = 0;

  // Shoulders / armpits: |x| in [0.10..0.26], y in [1.18..1.42]
  const shX = smoothstep(0.08, 0.14, ax) * (1 - smoothstep(0.24, 0.30, ax));
  const shY = smoothstep(1.16, 1.24, y) * (1 - smoothstep(1.38, 1.44, y));
  flex = Math.max(flex, shX * shY);

  // Elbows: centred near (±0.331, 1.139, 0.020)
  const dElbow = Math.hypot(ax - 0.331, y - 1.139, z - 0.02);
  flex = Math.max(flex, 1 - smoothstep(0.04, 0.11, dElbow));

  // Hips / pelvis / glutes: y in [0.74..0.98]
  const hipY = smoothstep(0.70, 0.78, y) * (1 - smoothstep(0.95, 1.03, y));
  flex = Math.max(flex, hipY);

  // Knees: y in [0.38..0.56]
  const kneeY = smoothstep(0.35, 0.43, y) * (1 - smoothstep(0.53, 0.61, y));
  flex = Math.max(flex, kneeY);

  // Chest / belly (anterior torso for Breast / Gut / Weight morphs): y in [0.92..1.32], z > 0.01
  const cbY = smoothstep(0.90, 0.96, y) * (1 - smoothstep(1.28, 1.35, y));
  const cbZ = smoothstep(0.0, 0.05, z);
  const cbX = 1 - smoothstep(0.16, 0.22, ax);
  flex = Math.max(flex, cbY * cbZ * cbX);

  return BASE_SKIN_CLEARANCE + (FLEX_SKIN_CLEARANCE - BASE_SKIN_CLEARANCE) * flex;
}

/**
 * Enforces generous outward skin clearance on clothing meshes while preserving sculpted fold
 * ridges and loose drapes (skirts, wide cuffs). Runs 2 passes:
 *   Pass 1: L/R-leg-aware clearance for close vertices (including deeply embedded armpit/collar verts)
 *   Pass 2: Global verification pass ensuring zero vertices remain inside or below baseline clearance.
 */
function applyClothingClearance(pos: Float32Array, mannequin: MannequinRef, role: SkinRole): void {
  const vCount = pos.length / 3;
  const maxCheckSq = 0.055 * 0.055; // catch deeply embedded creases up to 5.5 cm away

  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < vCount; i++) {
      const qx = pos[i * 3]!;
      const qy = pos[i * 3 + 1]!;
      const qz = pos[i * 3 + 2]!;

      let pred: ((mi: number) => boolean) | undefined;
      if (pass === 0 && (role === 'bottom' || role === 'skirt') && qy < 0.78) {
        if (qx > 0.01) pred = (mi) => mannequin.restPos[mi * 3]! >= 0;
        else if (qx < -0.01) pred = (mi) => mannequin.restPos[mi * 3]! <= 0;
      }

      const { index: best, distSq } = findNearestMannequinVertex(qx, qy, qz, mannequin, pred);
      if (best < 0 || distSq > maxCheckSq) continue;

      const nx = mannequin.restNormals[best * 3]!;
      const ny = mannequin.restNormals[best * 3 + 1]!;
      const nz = mannequin.restNormals[best * 3 + 2]!;
      const nlen = Math.hypot(nx, ny, nz);
      if (nlen < 1e-6) continue;
      const ux = nx / nlen;
      const uy = ny / nlen;
      const uz = nz / nlen;

      const bx = mannequin.restPos[best * 3]!;
      const by = mannequin.restPos[best * 3 + 1]!;
      const bz = mannequin.restPos[best * 3 + 2]!;
      const signed = (qx - bx) * ux + (qy - by) * uy + (qz - bz) * uz;

      const target = targetClearanceAt(qx, qy, qz);
      if (signed < target) {
        const push = target - signed;
        pos[i * 3] = qx + ux * push;
        pos[i * 3 + 1] = qy + uy * push;
        pos[i * 3 + 2] = qz + uz * push;
      }
    }
  }
}

/** Light outward scalp clearance for hats so the head crown never pokes through. */
function applyLightScalpClearance(pos: Float32Array, mannequin: MannequinRef, clearance: number): void {
  const vCount = pos.length / 3;
  const maxCheckSq = 0.03 * 0.03;
  for (let i = 0; i < vCount; i++) {
    const qx = pos[i * 3]!;
    const qy = pos[i * 3 + 1]!;
    const qz = pos[i * 3 + 2]!;
    const { index: best, distSq } = findNearestMannequinVertex(qx, qy, qz, mannequin);
    if (best < 0 || distSq > maxCheckSq) continue;
    const nx = mannequin.restNormals[best * 3]!;
    const ny = mannequin.restNormals[best * 3 + 1]!;
    const nz = mannequin.restNormals[best * 3 + 2]!;
    const nlen = Math.hypot(nx, ny, nz);
    if (nlen < 1e-6) continue;
    const ux = nx / nlen;
    const uy = ny / nlen;
    const uz = nz / nlen;
    const signed =
      (qx - mannequin.restPos[best * 3]!) * ux +
      (qy - mannequin.restPos[best * 3 + 1]!) * uy +
      (qz - mannequin.restPos[best * 3 + 2]!) * uz;
    if (signed < clearance) {
      const push = clearance - signed;
      pos[i * 3] = qx + ux * push;
      pos[i * 3 + 1] = qy + uy * push;
      pos[i * 3 + 2] = qz + uz * push;
    }
  }
}

/**
 * Verifies every triangle's outward geometric normal against the vector from the nearest
 * mannequin surface point, flipping any inverted triangle indices so inverted winding is 0%.
 */
function fixOutwardWinding(
  pos: Float32Array,
  indices: Uint32Array,
  mannequin: MannequinRef,
): number {
  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const fn = new THREE.Vector3();
  let flipped = 0;

  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t]!;
    const b = indices[t + 1]!;
    const c = indices[t + 2]!;
    v0.set(pos[a * 3]!, pos[a * 3 + 1]!, pos[a * 3 + 2]!);
    v1.set(pos[b * 3]!, pos[b * 3 + 1]!, pos[b * 3 + 2]!);
    v2.set(pos[c * 3]!, pos[c * 3 + 1]!, pos[c * 3 + 2]!);
    e1.subVectors(v1, v0);
    e2.subVectors(v2, v0);
    fn.crossVectors(e1, e2);
    if (fn.lengthSq() < 1e-18) continue;

    const cx = (v0.x + v1.x + v2.x) / 3;
    const cy = (v0.y + v1.y + v2.y) / 3;
    const cz = (v0.z + v1.z + v2.z) / 3;
    const { index: best } = findNearestMannequinVertex(cx, cy, cz, mannequin);
    if (best < 0) continue;

    const ox = cx - mannequin.restPos[best * 3]!;
    const oy = cy - mannequin.restPos[best * 3 + 1]!;
    const oz = cz - mannequin.restPos[best * 3 + 2]!;
    const oLenSq = ox * ox + oy * oy + oz * oz;

    const dot =
      oLenSq > 1e-8
        ? fn.x * ox + fn.y * oy + fn.z * oz
        : fn.x * mannequin.restNormals[best * 3]! +
          fn.y * mannequin.restNormals[best * 3 + 1]! +
          fn.z * mannequin.restNormals[best * 3 + 2]!;

    if (dot < 0) {
      indices[t + 1] = c;
      indices[t + 2] = b;
      flipped++;
    }
  }
  return flipped;
}

/** Builds vertex adjacency from triangle indices + spatially welded coincident vertices (< 0.5 mm). */
function buildVertexAdjacency(pos: Float32Array, indices: Uint32Array): number[][] {
  const n = pos.length / 3;
  const sets: Set<number>[] = Array.from({ length: n }, () => new Set<number>());

  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t]!;
    const b = indices[t + 1]!;
    const c = indices[t + 2]!;
    sets[a]!.add(b).add(c);
    sets[b]!.add(a).add(c);
    sets[c]!.add(a).add(b);
  }

  // Link coincident seam vertices within 0.5 mm so UV/shell borders smooth identically
  const weldGrid = buildGrid(pos, n, 0.002);
  const cs = weldGrid.cellSize;
  const epsSq = 0.0005 * 0.0005;
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3]!;
    const y = pos[i * 3 + 1]!;
    const z = pos[i * 3 + 2]!;
    const cx = Math.floor(x / cs);
    const cy = Math.floor(y / cs);
    const cz = Math.floor(z / cs);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const bucket = weldGrid.cells.get(gridKey(cx + dx, cy + dy, cz + dz));
          if (!bucket) continue;
          for (const j of bucket) {
            if (j === i) continue;
            const ddx = pos[j * 3]! - x;
            const ddy = pos[j * 3 + 1]! - y;
            const ddz = pos[j * 3 + 2]! - z;
            if (ddx * ddx + ddy * ddy + ddz * ddz <= epsSq) {
              sets[i]!.add(j);
            }
          }
        }
      }
    }
  }

  return sets.map((s) => Array.from(s));
}

interface JointGroups {
  jointCount: number;
  head: number;
  neck: number;
  pelvis: number;
  spine1: number;
  spine2: number;
  spine3: number;
  thighL: number;
  thighR: number;
  calfL: number;
  calfR: number;
  leftArmBones: Set<number>;
  rightArmBones: Set<number>;
  allArmBones: Set<number>;
  leftLegBones: Set<number>;
  rightLegBones: Set<number>;
  allLegBones: Set<number>;
  footBones: Set<number>;
  torsoBones: Set<number>;
  allowedTop: Uint8Array;
  allowedBottom: Uint8Array;
  allowedSkirt: Uint8Array;
}

function buildJointGroups(mannequin: MannequinRef): JointGroups {
  const { jointNames, jointIndexByName } = mannequin;
  const n = jointNames.length;
  const idx = (name: string) => {
    const i = jointIndexByName.get(name);
    if (i === undefined) throw new Error(`Mannequin missing joint "${name}"`);
    return i;
  };

  const leftArmBones = new Set<number>();
  const rightArmBones = new Set<number>();
  const leftLegBones = new Set<number>();
  const rightLegBones = new Set<number>();
  const footBones = new Set<number>();
  const torsoBones = new Set<number>();

  for (let i = 0; i < n; i++) {
    const name = jointNames[i]!;
    if (
      name === 'Root' ||
      name === 'pelvis' ||
      name.startsWith('spine_')
    ) {
      torsoBones.add(i);
    } else if (
      name === 'upperarm_l' ||
      name === 'lowerarm_l' ||
      name === 'hand_l' ||
      name.endsWith('_l') &&
        (name.startsWith('index_') ||
          name.startsWith('middle_') ||
          name.startsWith('ring_') ||
          name.startsWith('pinky_') ||
          name.startsWith('thumb_'))
    ) {
      leftArmBones.add(i);
    } else if (
      name === 'upperarm_r' ||
      name === 'lowerarm_r' ||
      name === 'hand_r' ||
      name.endsWith('_r') &&
        (name.startsWith('index_') ||
          name.startsWith('middle_') ||
          name.startsWith('ring_') ||
          name.startsWith('pinky_') ||
          name.startsWith('thumb_'))
    ) {
      rightArmBones.add(i);
    } else if (name === 'thigh_l' || name === 'calf_l' || name === 'foot_l' || name === 'ball_l') {
      leftLegBones.add(i);
      if (name === 'foot_l' || name === 'ball_l') footBones.add(i);
    } else if (name === 'thigh_r' || name === 'calf_r' || name === 'foot_r' || name === 'ball_r') {
      rightLegBones.add(i);
      if (name === 'foot_r' || name === 'ball_r') footBones.add(i);
    }
  }

  const allArmBones = new Set<number>([...leftArmBones, ...rightArmBones]);
  const allLegBones = new Set<number>([...leftLegBones, ...rightLegBones]);

  const head = idx('head');
  const neck = idx('neck_01');
  const pelvis = idx('pelvis');
  const spine1 = idx('spine_01');
  const spine2 = idx('spine_02');
  const spine3 = idx('spine_03');
  const clavicleL = idx('clavicle_l');
  const clavicleR = idx('clavicle_r');
  const thighL = idx('thigh_l');
  const thighR = idx('thigh_r');
  const calfL = idx('calf_l');
  const calfR = idx('calf_r');

  // Tops: EXCLUDE head, thigh_*, calf_*, foot_*, ball_*
  const allowedTop = new Uint8Array(n).fill(1);
  allowedTop[head] = 0;
  for (const j of allLegBones) allowedTop[j] = 0;

  // Bottoms: EXCLUDE foot_*, ball_*, upperarm_*, lowerarm_*, hand_*, fingers, head, neck_01, clavicle_*
  const allowedBottom = new Uint8Array(n);
  allowedBottom[pelvis] = 1;
  allowedBottom[spine1] = 1;
  allowedBottom[spine2] = 1;
  allowedBottom[thighL] = 1;
  allowedBottom[thighR] = 1;
  allowedBottom[calfL] = 1;
  allowedBottom[calfR] = 1;

  // Skirt: same allowed bones as bottoms (pelvis + spine_01 + thigh_l/r + gentle calf_l/r, zero feet/arms/head)
  const allowedSkirt = new Uint8Array(allowedBottom);
  allowedTop[clavicleL] = 1;
  allowedTop[clavicleR] = 1;

  return {
    jointCount: n,
    head,
    neck,
    pelvis,
    spine1,
    spine2,
    spine3,
    thighL,
    thighR,
    calfL,
    calfR,
    leftArmBones,
    rightArmBones,
    allArmBones,
    leftLegBones,
    rightLegBones,
    allLegBones,
    footBones,
    torsoBones,
    allowedTop,
    allowedBottom,
    allowedSkirt,
  };
}

/**
 * Finds k nearest mannequin vertices matching an optional donor predicate.
 */
function findKNearestDonors(
  qx: number,
  qy: number,
  qz: number,
  k: number,
  mannequin: MannequinRef,
  predicate?: (mi: number) => boolean,
): { index: number; distSq: number }[] {
  const { grid, restPos, vertexCount } = mannequin;
  const cs = grid.cellSize;
  const cx = Math.floor(qx / cs);
  const cy = Math.floor(qy / cs);
  const cz = Math.floor(qz / cs);

  const candidates: { index: number; distSq: number }[] = [];
  for (let radius = 0; radius <= 14; radius++) {
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dz = -radius; dz <= radius; dz++) {
          if (radius > 0 && Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== radius) continue;
          const arr = grid.cells.get(gridKey(cx + dx, cy + dy, cz + dz));
          if (!arr) continue;
          for (const j of arr) {
            if (predicate && !predicate(j)) continue;
            const ddx = restPos[j * 3]! - qx;
            const ddy = restPos[j * 3 + 1]! - qy;
            const ddz = restPos[j * 3 + 2]! - qz;
            candidates.push({ index: j, distSq: ddx * ddx + ddy * ddy + ddz * ddz });
          }
        }
      }
    }
    if (candidates.length >= k) {
      candidates.sort((a, b) => a.distSq - b.distSq);
      const kthDistSq = candidates[k - 1]!.distSq;
      if (kthDistSq <= radius * cs * (radius * cs)) break;
    }
  }

  if (candidates.length < k) {
    candidates.length = 0;
    for (let j = 0; j < vertexCount; j++) {
      if (predicate && !predicate(j)) continue;
      const ddx = restPos[j * 3]! - qx;
      const ddy = restPos[j * 3 + 1]! - qy;
      const ddz = restPos[j * 3 + 2]! - qz;
      candidates.push({ index: j, distSq: ddx * ddx + ddy * ddy + ddz * ddz });
    }
    candidates.sort((a, b) => a.distSq - b.distSq);
  } else {
    candidates.sort((a, b) => a.distSq - b.distSq);
  }

  if (candidates.length > k) candidates.length = k;
  return candidates;
}

/**
 * Transfers region-locked skin weights for tops, bottoms, and skirts, runs 3 passes of
 * mesh-adjacency Laplacian weight smoothing (strictly preserving L/R leg & region isolation),
 * then truncates to top-4 weights and renormalizes cleanly to sum 1.0.
 */
function transferRegionLockedWeights(
  pos: Float32Array,
  indices: Uint32Array,
  mannequin: MannequinRef,
  groups: JointGroups,
  role: 'top' | 'bottom' | 'skirt',
  jointsOut: Uint8Array,
  weightsOut: Float32Array,
): void {
  const vCount = pos.length / 3;
  const J = groups.jointCount;
  // Dense per-vertex weight matrix (vCount × J) for exact Laplacian smoothing before top-4 truncation
  let dense = new Float32Array(vCount * J);
  let nextDense = new Float32Array(vCount * J);
  const clavicleL = mannequin.jointIndexByName.get('clavicle_l')!;
  const clavicleR = mannequin.jointIndexByName.get('clavicle_r')!;

  // Per-vertex region tag used to preserve strict isolation during Laplacian smoothing:
  //   bottom: 1 = left leg (x > 0.004), -1 = right leg (x < -0.004), 0 = centerline
  //   top:    1 = left sleeve, -1 = right sleeve, 2 = core torso, 0 = shoulder/upper transition
  const regionTag = new Int8Array(vCount);

  const maskVertexWeights = (buf: Float32Array, i: number, x: number, y: number): void => {
    const base = i * J;
    if (role === 'top') {
      for (let j = 0; j < J; j++) {
        if (!groups.allowedTop[j]) buf[base + j] = 0;
      }
      if (x > 0.04) {
        for (const j of groups.rightArmBones) buf[base + j] = 0;
        buf[base + clavicleR] = 0;
      } else if (x < -0.04) {
        for (const j of groups.leftArmBones) buf[base + j] = 0;
        buf[base + clavicleL] = 0;
      }
      if (regionTag[i] === 1 || regionTag[i] === -1) {
        // Sleeve vertex: strictly arm bones on its own side (no ribcage bleed)
        for (const j of groups.torsoBones) buf[base + j] = 0;
        buf[base + groups.neck] = 0;
      } else if (regionTag[i] === 2) {
        // Core lower/mid torso: strictly torso bones (no arm bleed)
        for (const j of groups.allArmBones) buf[base + j] = 0;
      }
    } else if (role === 'bottom') {
      for (let j = 0; j < J; j++) {
        if (!groups.allowedBottom[j]) buf[base + j] = 0;
      }
      // Strict L/R leg separation across entire garment (0% L+R cross-blending!)
      if (x > 0.004) {
        buf[base + groups.thighR] = 0;
        buf[base + groups.calfR] = 0;
      } else if (x < -0.004) {
        buf[base + groups.thighL] = 0;
        buf[base + groups.calfL] = 0;
      } else {
        // Exact centerline seam: pelvis / spine only (never both thigh_l and thigh_r)
        if (y >= 0.72) {
          buf[base + groups.thighL] = 0;
          buf[base + groups.thighR] = 0;
          buf[base + groups.calfL] = 0;
          buf[base + groups.calfR] = 0;
        } else if (x >= 0) {
          buf[base + groups.thighR] = 0;
          buf[base + groups.calfR] = 0;
        } else {
          buf[base + groups.thighL] = 0;
          buf[base + groups.calfL] = 0;
        }
      }
    } else {
      // Skirt
      for (let j = 0; j < J; j++) {
        if (!groups.allowedSkirt[j]) buf[base + j] = 0;
      }
    }
  };

  const normalizeRow = (buf: Float32Array, i: number, fallbackJoint: number): void => {
    const base = i * J;
    let sum = 0;
    for (let j = 0; j < J; j++) sum += buf[base + j]!;
    if (sum > 1e-6) {
      const inv = 1 / sum;
      for (let j = 0; j < J; j++) buf[base + j]! *= inv;
    } else {
      buf[base + fallbackJoint] = 1;
    }
  };

  // Step 1: Initial region-locked weight assignment
  for (let i = 0; i < vCount; i++) {
    const qx = pos[i * 3]!;
    const qy = pos[i * 3 + 1]!;
    const qz = pos[i * 3 + 2]!;
    const base = i * J;

    if (role === 'skirt') {
      // Smooth anatomical drape weighting for skirt: pelvis + gentle thigh_l/thigh_r blend,
      // zero foot/ball/calf ankle snagging so sitting & striding drape cleanly!
      const tWaist = smoothstep(0.92, 0.72, qy); // 0 at waist -> 1 below hips
      const wSpine1 = (1 - tWaist) * 0.25 * smoothstep(0.86, 0.96, qy);
      const sideMag = Math.min(1, Math.abs(qx) / 0.06);
      const tLower = smoothstep(0.76, 0.45, qy);
      const thighTotal = tWaist * (0.45 + 0.22 * tLower);
      const wPelvis = Math.max(0.25, 1 - wSpine1 - thighTotal);

      let wThighL = 0;
      let wThighR = 0;
      if (qx >= 0) {
        const split = 0.5 + 0.5 * sideMag;
        wThighL = thighTotal * split;
        wThighR = thighTotal * (1 - split);
      } else {
        const split = 0.5 + 0.5 * sideMag;
        wThighR = thighTotal * split;
        wThighL = thighTotal * (1 - split);
      }
      // Subtle calf influence only on the outer sides well below the knee for natural walk stride
      const tKnee = smoothstep(0.50, 0.25, qy) * smoothstep(0.06, 0.16, Math.abs(qx));
      const wCalfL = qx > 0 ? 0.15 * tKnee : 0;
      const wCalfR = qx < 0 ? 0.15 * tKnee : 0;

      dense[base + groups.pelvis] = wPelvis;
      dense[base + groups.spine1] = wSpine1;
      dense[base + groups.thighL] = wThighL;
      dense[base + groups.thighR] = wThighR;
      dense[base + groups.calfL] = wCalfL;
      dense[base + groups.calfR] = wCalfR;
      maskVertexWeights(dense, i, qx, qy);
      normalizeRow(dense, i, groups.pelvis);
      continue;
    }

    let donorPredicate: ((mi: number) => boolean) | undefined;
    let fallbackJoint = groups.pelvis;

    if (role === 'top') {
      fallbackJoint = qy > 1.1 ? groups.spine3 : groups.spine1;
      const isLeftSleeve = qx > 0.20 && qy > 0.92;
      const isRightSleeve = qx < -0.20 && qy > 0.92;
      const isCoreTorso = Math.abs(qx) < 0.135 || (Math.abs(qx) < 0.155 && qy < 1.24);

      if (isLeftSleeve) {
        regionTag[i] = 1;
        fallbackJoint = mannequin.jointIndexByName.get('upperarm_l')!;
        donorPredicate = (mi) => groups.leftArmBones.has(mannequin.dominantJoint[mi]!);
      } else if (isRightSleeve) {
        regionTag[i] = -1;
        fallbackJoint = mannequin.jointIndexByName.get('upperarm_r')!;
        donorPredicate = (mi) => groups.rightArmBones.has(mannequin.dominantJoint[mi]!);
      } else if (isCoreTorso) {
        regionTag[i] = 2;
        donorPredicate = (mi) => {
          const dj = mannequin.dominantJoint[mi]!;
          return groups.torsoBones.has(dj) || dj === groups.neck || dj === clavicleL || dj === clavicleR;
        };
      } else {
        regionTag[i] = 0;
        donorPredicate = (mi) => {
          const dj = mannequin.dominantJoint[mi]!;
          if (!groups.allowedTop[dj]) return false;
          if (qx > 0.04 && (groups.rightArmBones.has(dj) || dj === clavicleR)) return false;
          if (qx < -0.04 && (groups.leftArmBones.has(dj) || dj === clavicleL)) return false;
          return true;
        };
      }
    } else if (role === 'bottom') {
      fallbackJoint = groups.pelvis;
      if (qx > 0.004) regionTag[i] = 1;
      else if (qx < -0.004) regionTag[i] = -1;
      else regionTag[i] = 0;

      if (qy < 0.78) {
        if (qx > 0.004) {
          fallbackJoint = qy < 0.45 ? groups.calfL : groups.thighL;
          donorPredicate = (mi) =>
            mannequin.restPos[mi * 3]! >= 0 && groups.allowedBottom[mannequin.dominantJoint[mi]!] === 1;
        } else if (qx < -0.004) {
          fallbackJoint = qy < 0.45 ? groups.calfR : groups.thighR;
          donorPredicate = (mi) =>
            mannequin.restPos[mi * 3]! <= 0 && groups.allowedBottom[mannequin.dominantJoint[mi]!] === 1;
        } else {
          donorPredicate = (mi) => groups.allowedBottom[mannequin.dominantJoint[mi]!] === 1;
        }
      } else {
        donorPredicate = (mi) => {
          const dj = mannequin.dominantJoint[mi]!;
          if (!groups.allowedBottom[dj]) return false;
          if (qx > 0.004 && (dj === groups.thighR || dj === groups.calfR)) return false;
          if (qx < -0.004 && (dj === groups.thighL || dj === groups.calfL)) return false;
          return true;
        };
      }
    }

    const nn = findKNearestDonors(qx, qy, qz, 4, mannequin, donorPredicate);
    let invSum = 0;
    const invW = new Array<number>(nn.length);
    for (let k = 0; k < nn.length; k++) {
      const d2 = nn[k]!.distSq;
      const w = d2 <= 1e-12 ? 1e6 : 1 / Math.sqrt(d2);
      invW[k] = w;
      invSum += w;
    }
    if (invSum <= 0) invSum = 1;

    for (let k = 0; k < nn.length; k++) {
      const nw = invW[k]! / invSum;
      const mi = nn[k]!.index;
      for (let c = 0; c < 4; c++) {
        const j = mannequin.restJoints[mi * 4 + c]!;
        dense[base + j]! += nw * mannequin.restWeights[mi * 4 + c]!;
      }
    }

    maskVertexWeights(dense, i, qx, qy);
    normalizeRow(dense, i, fallbackJoint);
  }

  // Step 2: 3 passes of mesh-adjacency Laplacian weight smoothing (preserving L/R & region isolation)
  const adj = buildVertexAdjacency(pos, indices);
  const SMOOTH_PASSES = 3;
  const ALPHA = 0.45;

  for (let pass = 0; pass < SMOOTH_PASSES; pass++) {
    nextDense.set(dense);
    for (let i = 0; i < vCount; i++) {
      const neighbors = adj[i]!;
      if (neighbors.length === 0) continue;
      const qx = pos[i * 3]!;
      const qy = pos[i * 3 + 1]!;
      const tag = regionTag[i]!;
      const base = i * J;

      let count = 0;
      // Accumulate eligible neighbor weights into nextDense row
      for (let j = 0; j < J; j++) nextDense[base + j] = 0;

      for (const nb of neighbors) {
        if (role === 'bottom') {
          // Never smooth across the L/R leg boundary!
          const nbTag = regionTag[nb]!;
          if (tag !== 0 && nbTag !== 0 && tag !== nbTag) continue;
          if (tag === 0 && qy < 0.78 && nbTag !== 0) continue;
        } else if (role === 'top') {
          // Keep core torso and sleeves from bleeding across each other during smoothing
          const nbTag = regionTag[nb]!;
          if ((tag === 1 || tag === -1) && nbTag === 2) continue;
          if (tag === 2 && (nbTag === 1 || nbTag === -1)) continue;
        }
        const nbBase = nb * J;
        for (let j = 0; j < J; j++) {
          nextDense[base + j]! += dense[nbBase + j]!;
        }
        count++;
      }

      if (count === 0) {
        for (let j = 0; j < J; j++) nextDense[base + j] = dense[base + j]!;
        continue;
      }

      const invC = 1 / count;
      for (let j = 0; j < J; j++) {
        nextDense[base + j] = (1 - ALPHA) * dense[base + j]! + ALPHA * (nextDense[base + j]! * invC);
      }

      maskVertexWeights(nextDense, i, qx, qy);
      normalizeRow(nextDense, i, groups.pelvis);
    }

    const swap = dense;
    dense = nextDense;
    nextDense = swap;
  }

  // Step 3: Truncate to top-4 weights per vertex and renormalize cleanly to 1.0
  const top: { j: number; w: number }[] = [];
  for (let i = 0; i < vCount; i++) {
    const base = i * J;
    top.length = 0;
    for (let j = 0; j < J; j++) {
      const w = dense[base + j]!;
      if (w > 1e-4) top.push({ j, w });
    }
    top.sort((a, b) => b.w - a.w);
    if (top.length > 4) top.length = 4;
    if (top.length === 0) top.push({ j: groups.pelvis, w: 1 });

    let total = 0;
    for (const t of top) total += t.w;
    for (let c = 0; c < 4; c++) {
      const t = top[c];
      if (t) {
        jointsOut[i * 4 + c] = t.j;
        weightsOut[i * 4 + c] = t.w / total;
      } else {
        jointsOut[i * 4 + c] = 0;
        weightsOut[i * 4 + c] = 0;
      }
    }
  }
}

/** 100% head weighting for hats and short/medium hairstyles. */
function assignHeadOnlyWeights(
  vertexCount: number,
  mannequin: MannequinRef,
  jointsOut: Uint8Array,
  weightsOut: Float32Array,
): void {
  const headIdx = mannequin.jointIndexByName.get('head');
  if (headIdx === undefined) throw new Error('Mannequin missing "head" joint');
  for (let i = 0; i < vertexCount; i++) {
    jointsOut[i * 4] = headIdx;
    weightsOut[i * 4] = 1;
  }
}

/**
 * Long hair weighting (`long-clean`, `long-messy`, `ponytail-long`):
 * - Strictly 100% `head` for y >= 1.38 m
 * - Gentle `neck_01` / `spine_03` tail falloff ONLY for y < 1.38 m so long hair drapes cleanly
 *   over the upper back without clipping through the chest or pulling with the arms.
 */
function assignLongHairWeights(
  pos: Float32Array,
  vertexCount: number,
  mannequin: MannequinRef,
  jointsOut: Uint8Array,
  weightsOut: Float32Array,
): void {
  const headIdx = mannequin.jointIndexByName.get('head')!;
  const neckIdx = mannequin.jointIndexByName.get('neck_01')!;
  const spine3Idx = mannequin.jointIndexByName.get('spine_03')!;

  for (let i = 0; i < vertexCount; i++) {
    const y = pos[i * 3 + 1]!;
    if (y >= 1.38) {
      jointsOut[i * 4] = headIdx;
      weightsOut[i * 4] = 1;
      continue;
    }
    const tNeck = smoothstep(1.38, 1.18, y);
    const tSpine = smoothstep(1.28, 0.96, y);

    const wSpine3 = 0.35 * tSpine;
    const wNeck = 0.25 * tNeck * (1 - 0.3 * tSpine);
    const wHead = Math.max(0.35, 1 - wNeck - wSpine3);

    const sum = wHead + wNeck + wSpine3;
    jointsOut[i * 4] = headIdx;
    jointsOut[i * 4 + 1] = neckIdx;
    jointsOut[i * 4 + 2] = spine3Idx;
    jointsOut[i * 4 + 3] = 0;
    weightsOut[i * 4] = wHead / sum;
    weightsOut[i * 4 + 1] = wNeck / sum;
    weightsOut[i * 4 + 2] = wSpine3 / sum;
    weightsOut[i * 4 + 3] = 0;
  }
}

/** Area-weighted smooth vertex normals (fold ridges preserved by geometry). */
function computeSmoothNormals(pos: Float32Array, indices: Uint32Array): Float32Array {
  const count = pos.length / 3;
  const normals = new Float32Array(count * 3);
  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const fn = new THREE.Vector3();
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t]!;
    const b = indices[t + 1]!;
    const c = indices[t + 2]!;
    v0.set(pos[a * 3]!, pos[a * 3 + 1]!, pos[a * 3 + 2]!);
    v1.set(pos[b * 3]!, pos[b * 3 + 1]!, pos[b * 3 + 2]!);
    v2.set(pos[c * 3]!, pos[c * 3 + 1]!, pos[c * 3 + 2]!);
    e1.subVectors(v1, v0);
    e2.subVectors(v2, v0);
    fn.crossVectors(e1, e2);
    for (const vi of [a, b, c]) {
      normals[vi * 3]! += fn.x;
      normals[vi * 3 + 1]! += fn.y;
      normals[vi * 3 + 2]! += fn.z;
    }
  }
  for (let i = 0; i < count; i++) {
    const x = normals[i * 3]!;
    const y = normals[i * 3 + 1]!;
    const z = normals[i * 3 + 2]!;
    const len = Math.hypot(x, y, z);
    if (len > 1e-9) {
      normals[i * 3] = x / len;
      normals[i * 3 + 1] = y / len;
      normals[i * 3 + 2] = z / len;
    } else {
      normals[i * 3 + 1] = 1;
    }
  }
  return normals;
}

// ---------------------------------------------------------------------------
// Per-asset builder
// ---------------------------------------------------------------------------

interface BuiltItem {
  id: string;
  category: 'clothing' | 'hair';
  label: string;
  path: string;
  vertices: number;
  triangles: number;
  bytes: number;
  bbox: { min: number[]; max: number[] };
  jointCount: number;
  simplified: boolean;
  source: string;
  author: string;
  sourceUrl: string;
  license: string;
  pack: string;
}

async function buildAsset(
  io: NodeIO,
  spec: WardrobeSpec,
  mannequin: MannequinRef,
  groups: JointGroups,
  hmBase: Float32Array,
  align: Alignment,
): Promise<BuiltItem> {
  const mhcloPath = resolve(sourceDir, spec.mhcloRel);
  if (!existsSync(mhcloPath)) throw new Error(`Missing MHCLO: ${mhcloPath}`);
  let mesh = loadMhcloFittedMesh(mhcloPath, hmBase);

  // Transform from canonical hm08 decimetres to mannequin's exact metric bind space
  const rawVertCount = mesh.positions.length / 3;
  const transformed = new Float32Array(rawVertCount * 3);
  for (let i = 0; i < rawVertCount; i++) {
    transformed[i * 3] = mesh.positions[i * 3]! * align.scale + align.offsetX;
    transformed[i * 3 + 1] = mesh.positions[i * 3 + 1]! * align.scale + align.offsetY;
    transformed[i * 3 + 2] = mesh.positions[i * 3 + 2]! * align.scale + align.offsetZ;
  }
  mesh = { positions: transformed, indices: mesh.indices };

  if (spec.minComponentY !== undefined) {
    mesh = filterComponentsByMinY(mesh.positions, mesh.indices, spec.minComponentY);
  }

  // Simplify BEFORE clearance, winding verification & skin weight transfer!
  let simplified = false;
  if (mesh.indices.length / 3 > MAX_TRIANGLES) {
    mesh = await simplifyGeometry(mesh, MAX_TRIANGLES, spec.category === 'clothing');
    simplified = true;
  }

  const pos = mesh.positions;
  const indices = mesh.indices;
  const vertexCount = pos.length / 3;

  // Enforce generous outward clearance + outward triangle winding on clothing garments;
  // also give the hat a light 2 mm scalp clearance so the crown never clips the head.
  if (spec.applyClothingClearance) {
    applyClothingClearance(pos, mannequin, spec.skinRole);
    fixOutwardWinding(pos, indices, mannequin);
  } else if (spec.skinRole === 'hat') {
    applyLightScalpClearance(pos, mannequin, 0.0025);
  }

  // Region-locked skin weights + 3-pass Laplacian smoothing
  const joints = new Uint8Array(vertexCount * 4);
  const weights = new Float32Array(vertexCount * 4);
  if (spec.skinRole === 'hat' || spec.skinRole === 'hair-short') {
    assignHeadOnlyWeights(vertexCount, mannequin, joints, weights);
  } else if (spec.skinRole === 'hair-long') {
    assignLongHairWeights(pos, vertexCount, mannequin, joints, weights);
  } else {
    transferRegionLockedWeights(pos, indices, mannequin, groups, spec.skinRole, joints, weights);
  }

  // Reuse mannequin.glb as the base document so the 53-joint skeleton + skin match 1:1
  const doc = await io.read(LEGACY_MANNEQUIN);
  doc.disposeExtension('EXT_meshopt_compression');
  doc.disposeExtension('KHR_mesh_quantization');
  const root = doc.getRoot();
  const skin = root.listSkins()[0]!;

  for (const node of [...root.listNodes()]) {
    if (node.getMesh()) {
      node.getMesh()!.dispose();
      node.getParentNode()?.removeChild(node);
      node.dispose();
    }
  }

  const normals = computeSmoothNormals(pos, indices);

  const material = doc
    .createMaterial('clay')
    .setMetallicFactor(0)
    .setRoughnessFactor(0.72)
    .setDoubleSided(true)
    .setBaseColorFactor([...CLAY_COLOR]);
  const prim = doc.createPrimitive().setMode(Primitive.Mode.TRIANGLES).setMaterial(material);
  prim.setAttribute(
    'POSITION',
    doc.createAccessor('positions').setType('VEC3').setArray(pos as Float32Array<ArrayBuffer>),
  );
  prim.setAttribute(
    'NORMAL',
    doc.createAccessor('normals').setType('VEC3').setArray(normals as Float32Array<ArrayBuffer>),
  );
  prim.setAttribute(
    'JOINTS_0',
    doc.createAccessor('joints').setType('VEC4').setArray(joints as Uint8Array<ArrayBuffer>),
  );
  prim.setAttribute(
    'WEIGHTS_0',
    doc.createAccessor('weights').setType('VEC4').setArray(weights as Float32Array<ArrayBuffer>),
  );
  const indexArray =
    vertexCount <= 65535
      ? Uint16Array.from(indices)
      : (indices as Uint32Array<ArrayBuffer>);
  prim.setIndices(doc.createAccessor('indices').setArray(indexArray));

  const meshNode = doc
    .createNode(`wardrobe_${spec.id}`)
    .setMesh(doc.createMesh('wardrobe').addPrimitive(prim))
    .setExtras({ wardrobe: { id: spec.id, category: spec.category }, jointNames: mannequin.jointNames });

  const jointList = skin.listJoints();
  const ibmData = new Float32Array(jointList.length * 16);
  for (let j = 0; j < jointList.length; j++) {
    ibmData.set(mannequin.joints[j]!.world.clone().invert().toArray(), j * 16);
  }
  const oldIbm = skin.getInverseBindMatrices();
  skin.setInverseBindMatrices(doc.createAccessor('inverseBindMatrices').setType('MAT4').setArray(ibmData));
  oldIbm?.dispose();
  meshNode.setSkin(skin);

  root.getDefaultScene()?.addChild(meshNode);

  // Prune orphaned mannequin accessors/materials, optimize vertex cache order,
  // and apply lossless EXT_meshopt_compression (NO KHR_mesh_quantization!)
  await doc.transform(
    prune({ keepLeaves: true }),
    reorder({ encoder: MeshoptEncoder, target: 'size' }),
  );
  doc
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });

  let finalTriangles = 0;
  let finalVerts = 0;
  for (const m of doc.getRoot().listMeshes()) {
    for (const p of m.listPrimitives()) {
      const idx = p.getIndices();
      finalTriangles += (idx ? idx.getCount() : p.getAttribute('POSITION')!.getCount()) / 3;
      finalVerts += p.getAttribute('POSITION')!.getCount();
    }
  }

  const outGlb = resolve(modelsDir, spec.category === 'clothing' ? 'clothing' : 'hair', `${spec.id}.glb`);
  mkdirSync(dirname(outGlb), { recursive: true });
  await io.write(outGlb, doc);

  const bbox = computeBbox(doc);

  return {
    id: spec.id,
    category: spec.category,
    label: spec.label,
    path: `models/${spec.category}/${spec.id}.glb`,
    vertices: finalVerts,
    triangles: finalTriangles,
    bytes: statSync(outGlb).size,
    bbox,
    jointCount: jointList.length,
    simplified,
    source: spec.source,
    author: spec.author,
    sourceUrl: spec.sourceUrl,
    license: 'CC0 1.0 Universal',
    pack: spec.pack,
  };
}

function computeBbox(doc: Document): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const v = [0, 0, 0];
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION')!;
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, v);
        for (let k = 0; k < 3; k++) {
          min[k] = Math.min(min[k]!, v[k]!);
          max[k] = Math.max(max[k]!, v[k]!);
        }
      }
    }
  }
  return {
    min: min.map((n) => Number(n.toFixed(4))),
    max: max.map((n) => Number(n.toFixed(4))),
  };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  if (!existsSync(sourceDir)) throw new Error(`Source directory does not exist: ${sourceDir}`);
  const hmBasePath = resolve(sourceDir, 'hm08_base.obj');
  if (!existsSync(hmBasePath)) throw new Error(`Missing hm08_base.obj at ${hmBasePath}`);

  mkdirSync(modelsDir, { recursive: true });
  await MeshoptDecoder.ready;
  await MeshoptEncoder.ready;
  await MeshoptSimplifier.ready;
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      'meshopt.decoder': MeshoptDecoder,
      'meshopt.encoder': MeshoptEncoder,
    });

  const mannequin = await loadMannequin(io);
  const groups = buildJointGroups(mannequin);
  const hmBase = parseObj(hmBasePath).positions;
  const align = computeAlignment(mannequin, hmBase);

  console.log(
    `Mannequin: ${mannequin.vertexCount} verts, ${mannequin.jointNames.length} joints | Alignment: scale=${align.scale.toFixed(6)}, offsetY=${align.offsetY.toFixed(6)}, offsetZ=${align.offsetZ.toFixed(6)}`,
  );

  const items: BuiltItem[] = [];
  let totalBytes = 0;
  for (const spec of WARDROBE) {
    const item = await buildAsset(io, spec, mannequin, groups, hmBase, align);
    items.push(item);
    totalBytes += item.bytes;
    console.log(
      `  ${item.path.padEnd(32)} ${String(item.triangles).padStart(5)} tris  ${(item.bytes / 1024).toFixed(1).padStart(6)} KB  Y=[${item.bbox.min[1]!.toFixed(3)}, ${item.bbox.max[1]!.toFixed(3)}]${item.simplified ? ' (simplified)' : ''}`,
    );
  }

  const manifest = {
    version: 1,
    bindPose: {
      scale: Number(align.scale.toFixed(6)),
      offsetX: align.offsetX,
      offsetY: Number(align.offsetY.toFixed(6)),
      offsetZ: Number(align.offsetZ.toFixed(6)),
    },
    skeleton: {
      jointCount: mannequin.jointNames.length,
      jointNames: mannequin.jointNames,
    },
    totalBytes,
    items,
  };

  const manifestPath = resolve(modelsDir, 'wardrobe.manifest.json');
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(`Built ${items.length} wardrobe GLBs (${(totalBytes / 1024).toFixed(1)} KB total) -> ${manifestPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
