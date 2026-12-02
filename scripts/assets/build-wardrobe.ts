/**
 * Builds the 15 CC0 1.0 MakeHuman Community wardrobe GLB assets
 * (7 clothing + hat, 8 hairstyles) into public/models/clothing/ and public/models/hair/.
 *
 * Run: node scripts/assets/build-wardrobe.ts
 * Requires: extracted MakeHuman asset packs + hm08_base.obj in
 *   C:\Users\Nathan\AppData\Local\Temp\opencode\wardrobe-src\
 *   (or pass SOURCE_DIR=<path>).
 *
 * No Blender is used. The converter:
 *   1. Parses each MakeHuman .mhclo + .obj and evaluates the exact .mhclo barycentric
 *      vertex mapping against hm08_base.obj so assets sculpted on different character
 *      macros (tall male, petite female, etc.) all refit to the canonical hm08 neutral mesh.
 *   2. Applies the exact affine transform mapping hm08_base.obj onto public/models/mannequin.glb's
 *      bind pose (feet at y = 0, crown at y = 1.6594, head/chest Z aligned to < 1 mm).
 *   3. Optionally strips lower-body connected components (e.g. pants from a suit pack)
 *      when building standalone tops like the tailored jacket.
 *   4. Nudges clothing vertices to +3 mm skin clearance along the mannequin's outward surface normal.
 *   5. Transfers skin weights:
 *      - Clothing: k = 4 nearest mannequin rest vertices (inverse-distance weighted, top-4).
 *      - Hat: 100% head joint.
 *      - Hair: 100% head above neck, smoothly blending neck_01 / spine_03 / spine_02 on long tips
 *        so long hair drapes naturally when tilting the head without snagging on arms.
 *   6. Builds a skinned GLB whose 53-joint skeleton (names, order, bind pose) is copied
 *      from mannequin.glb, with extras.jointNames stored for direct runtime Skeleton binding.
 *   7. Simplifies any garment over the 8,000-triangle budget, then meshopt-compresses + quantizes.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, Node, NodeIO, Primitive } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { simplify } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import * as THREE from 'three';

const here = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(here, '../..');
const modelsDir = resolve(rootDir, 'public/models');
const sourceDir =
  process.env.SOURCE_DIR ?? 'C:\\Users\\Nathan\\AppData\\Local\\Temp\\opencode\\wardrobe-src';

const MAX_TRIANGLES = 8000;
const SKIN_CLEARANCE = 0.003; // 3 mm outward clothing clearance
const CLAY_COLOR: [number, number, number, number] = [0.78, 0.76, 0.73, 1.0];

// ---------------------------------------------------------------------------
// Asset table (every bundled garment, hat and hairstyle + its CC0 provenance)
// ---------------------------------------------------------------------------

interface WardrobeSpec {
  id: string;
  category: 'clothing' | 'hair';
  label: string;
  mhcloRel: string;
  source: string;
  author: string;
  sourceUrl: string;
  pack: string;
  /** outward skin clearance in metres (0 for hair/hat, which may hug the scalp) */
  clearance: number;
  /** skinning mode */
  skinMode: 'transfer' | 'hat' | 'hair';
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
    clearance: SKIN_CLEARANCE,
    skinMode: 'transfer',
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
    clearance: SKIN_CLEARANCE,
    skinMode: 'transfer',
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
    clearance: SKIN_CLEARANCE,
    skinMode: 'transfer',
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
    clearance: SKIN_CLEARANCE,
    skinMode: 'transfer',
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
    clearance: SKIN_CLEARANCE,
    skinMode: 'transfer',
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
    clearance: SKIN_CLEARANCE,
    skinMode: 'transfer',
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
    clearance: 0,
    skinMode: 'hat',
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
    clearance: 0,
    skinMode: 'hair',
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
    clearance: 0,
    skinMode: 'hair',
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
    clearance: 0,
    skinMode: 'hair',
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
    clearance: 0,
    skinMode: 'hair',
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
    clearance: 0,
    skinMode: 'hair',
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
    clearance: 0,
    skinMode: 'hair',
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
    clearance: 0,
    skinMode: 'hair',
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
    clearance: 0,
    skinMode: 'hair',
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

// ---------------------------------------------------------------------------
// Mannequin reference (rest pose surface + skeleton), loaded once
// ---------------------------------------------------------------------------

interface MannequinRef {
  joints: { name: string; node: Node; world: THREE.Matrix4 }[];
  jointNames: string[];
  jointIndexByName: Map<string, number>;
  restPos: Float32Array; // xyz per vertex (metres)
  restNormals: Float32Array; // xyz per vertex (outward, from triangle mesh)
  restJoints: Uint8Array; // 4 joint indices per vertex (skin order)
  restWeights: Float32Array; // 4 weights per vertex
  vertexCount: number;
}

async function loadMannequin(io: NodeIO): Promise<MannequinRef> {
  const doc = await io.read(resolve(modelsDir, 'mannequin.glb'));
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
        for (let k = 0; k < 4; k++) {
          const w = ww[k]!;
          if (!w) continue;
          tmp.copy(pv).applyMatrix4(boneMats[jj[k]!]!);
          acc.addScaledVector(tmp, w);
        }
        pts.push(acc.x, acc.y, acc.z);
        jarr.push(Math.round(jj[0]!), Math.round(jj[1]!), Math.round(jj[2]!), Math.round(jj[3]!));
        warr.push(ww[0]!, ww[1]!, ww[2]!, ww[3]!);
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
  return {
    joints: jointsInfo,
    jointNames,
    jointIndexByName,
    restPos,
    restNormals,
    restJoints: new Uint8Array(jarr),
    restWeights: new Float32Array(warr),
    vertexCount,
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
// Clearance + skin weight transfer
// ---------------------------------------------------------------------------

/** Pushes clothing vertices to at least `clearance` outside the mannequin surface along its outward normal. */
function applyClearance(pos: Float32Array, mannequin: MannequinRef, clearance: number): void {
  const grid = buildGrid(mannequin.restPos, mannequin.vertexCount, 0.01);
  const cs = grid.cellSize;
  for (let i = 0; i < pos.length / 3; i++) {
    const qx = pos[i * 3]!;
    const qy = pos[i * 3 + 1]!;
    const qz = pos[i * 3 + 2]!;
    const cx = Math.floor(qx / cs);
    const cy = Math.floor(qy / cs);
    const cz = Math.floor(qz / cs);
    let best = -1;
    let bestD = Infinity;
    let radius = 1;
    while (radius <= 16 && best < 0) {
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dy = -radius; dy <= radius; dy++) {
          for (let dz = -radius; dz <= radius; dz++) {
            if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== radius) continue;
            const arr = grid.cells.get(gridKey(cx + dx, cy + dy, cz + dz));
            if (!arr) continue;
            for (const j of arr) {
              const ddx = mannequin.restPos[j * 3]! - qx;
              const ddy = mannequin.restPos[j * 3 + 1]! - qy;
              const ddz = mannequin.restPos[j * 3 + 2]! - qz;
              const d = ddx * ddx + ddy * ddy + ddz * ddz;
              if (d < bestD) {
                bestD = d;
                best = j;
              }
            }
          }
        }
      }
      radius++;
    }
    if (best < 0) continue;
    // Only nudge vertices within 2.5 cm of the skin (leave loose hems/drapes/skirts untouched!)
    if (bestD > 0.025 * 0.025) continue;
    const nx = mannequin.restNormals[best * 3]!;
    const ny = mannequin.restNormals[best * 3 + 1]!;
    const nz = mannequin.restNormals[best * 3 + 2]!;
    const nlen = Math.hypot(nx, ny, nz);
    if (nlen < 1e-6) continue;
    const bx = mannequin.restPos[best * 3]!;
    const by = mannequin.restPos[best * 3 + 1]!;
    const bz = mannequin.restPos[best * 3 + 2]!;
    const signed = ((qx - bx) * nx + (qy - by) * ny + (qz - bz) * nz) / nlen;
    if (signed < clearance && signed > -0.025) {
      const push = clearance - signed;
      pos[i * 3] = qx + (nx / nlen) * push;
      pos[i * 3 + 1] = qy + (ny / nlen) * push;
      pos[i * 3 + 2] = qz + (nz / nlen) * push;
    }
  }
}

/** Transfers skin weights from the mannequin's 4 nearest rest vertices (inverse-distance). */
function transferSkinWeights(
  pos: Float32Array,
  vertexCount: number,
  mannequin: MannequinRef,
  jointsOut: Uint8Array,
  weightsOut: Float32Array,
): void {
  const grid = buildGrid(mannequin.restPos, mannequin.vertexCount, 0.01);
  const cs = grid.cellSize;
  const acc = new Float64Array(mannequin.jointNames.length);
  const nn: { index: number; dist: number }[] = [];
  for (let i = 0; i < vertexCount; i++) {
    const qx = pos[i * 3]!;
    const qy = pos[i * 3 + 1]!;
    const qz = pos[i * 3 + 2]!;
    const cx = Math.floor(qx / cs);
    const cy = Math.floor(qy / cs);
    const cz = Math.floor(qz / cs);
    nn.length = 0;
    let radius = 1;
    while (radius <= 24 && nn.length < 4) {
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dy = -radius; dy <= radius; dy++) {
          for (let dz = -radius; dz <= radius; dz++) {
            if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== radius) continue;
            const arr = grid.cells.get(gridKey(cx + dx, cy + dy, cz + dz));
            if (!arr) continue;
            for (const j of arr) {
              const ddx = mannequin.restPos[j * 3]! - qx;
              const ddy = mannequin.restPos[j * 3 + 1]! - qy;
              const ddz = mannequin.restPos[j * 3 + 2]! - qz;
              nn.push({ index: j, dist: ddx * ddx + ddy * ddy + ddz * ddz });
            }
          }
        }
      }
      radius++;
    }
    nn.sort((a, b) => a.dist - b.dist);
    if (nn.length > 4) nn.length = 4;
    if (nn.length === 0) {
      jointsOut[i * 4] = 1;
      weightsOut[i * 4] = 1;
      continue;
    }

    let invSum = 0;
    const w = new Array<number>(nn.length);
    for (let k = 0; k < nn.length; k++) {
      const d = nn[k]!.dist;
      const inv = d <= 1e-12 ? 1e6 : 1 / Math.sqrt(d);
      w[k] = inv;
      invSum += inv;
    }
    if (invSum <= 0) invSum = 1;

    acc.fill(0);
    for (let k = 0; k < nn.length; k++) {
      const nw = w[k]! / invSum;
      const mi = nn[k]!.index;
      for (let c = 0; c < 4; c++) {
        const j = mannequin.restJoints[mi * 4 + c]!;
        acc[j]! += nw * mannequin.restWeights[mi * 4 + c]!;
      }
    }

    const top: { j: number; w: number }[] = [];
    for (let j = 0; j < acc.length; j++) {
      if (acc[j]! > 1e-5) top.push({ j, w: acc[j]! });
    }
    top.sort((a, b) => b.w - a.w);
    if (top.length > 4) top.length = 4;
    if (top.length === 0) top.push({ j: 1, w: 1 });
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

/** 100% head weighting for hats. */
function assignHatWeights(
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
 * Hair weighting:
 * - Above y = 1.44 m (scalp/ears): 100% head
 * - y = 1.44 -> 1.24 m (neck/collar): smooth blend of head + neck_01 + soft spine_03
 * - Below y = 1.24 m (long hair draping over upper back): head + neck_01 + spine_03 (+ soft spine_02 below 1.05 m)
 */
function assignHairWeights(
  pos: Float32Array,
  vertexCount: number,
  mannequin: MannequinRef,
  jointsOut: Uint8Array,
  weightsOut: Float32Array,
): void {
  const headIdx = mannequin.jointIndexByName.get('head')!;
  const neckIdx = mannequin.jointIndexByName.get('neck_01')!;
  const spine3Idx = mannequin.jointIndexByName.get('spine_03')!;
  const spine2Idx = mannequin.jointIndexByName.get('spine_02')!;

  const smoothstep = (edge0: number, edge1: number, x: number): number => {
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  };

  for (let i = 0; i < vertexCount; i++) {
    const y = pos[i * 3 + 1]!;
    if (y >= 1.44) {
      jointsOut[i * 4] = headIdx;
      weightsOut[i * 4] = 1;
      continue;
    }
    // t1: 0 at y=1.44 -> 1 at y=1.24; t2: 0 at y=1.24 -> 1 at y=0.95
    const t1 = smoothstep(1.44, 1.24, y);
    const t2 = smoothstep(1.24, 0.95, y);

    const wSpine2 = 0.2 * smoothstep(1.12, 0.92, y);
    const wSpine3 = 0.1 * t1 + 0.3 * t2;
    const wNeck = 0.3 * t1 * (1 - 0.35 * t2);
    const wHead = Math.max(0.2, 1 - wNeck - wSpine3 - wSpine2);

    const sum = wHead + wNeck + wSpine3 + wSpine2;
    jointsOut[i * 4] = headIdx;
    jointsOut[i * 4 + 1] = neckIdx;
    jointsOut[i * 4 + 2] = spine3Idx;
    jointsOut[i * 4 + 3] = spine2Idx;
    weightsOut[i * 4] = wHead / sum;
    weightsOut[i * 4 + 1] = wNeck / sum;
    weightsOut[i * 4 + 2] = wSpine3 / sum;
    weightsOut[i * 4 + 3] = wSpine2 / sum;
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
      normals[vi * 3] += fn.x;
      normals[vi * 3 + 1] += fn.y;
      normals[vi * 3 + 2] += fn.z;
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
  hmBase: Float32Array,
  align: Alignment,
): Promise<BuiltItem> {
  const mhcloPath = resolve(sourceDir, spec.mhcloRel);
  if (!existsSync(mhcloPath)) throw new Error(`Missing MHCLO: ${mhcloPath}`);
  let mesh = loadMhcloFittedMesh(mhcloPath, hmBase);

  // Transform from canonical hm08 decimetres to mannequin metre bind space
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

  const pos = mesh.positions;
  const vertexCount = pos.length / 3;

  if (spec.clearance > 0) applyClearance(pos, mannequin, spec.clearance);

  const joints = new Uint8Array(vertexCount * 4);
  const weights = new Float32Array(vertexCount * 4);
  if (spec.skinMode === 'hat') {
    assignHatWeights(vertexCount, mannequin, joints, weights);
  } else if (spec.skinMode === 'hair') {
    assignHairWeights(pos, vertexCount, mannequin, joints, weights);
  } else {
    transferSkinWeights(pos, vertexCount, mannequin, joints, weights);
  }

  // Reuse mannequin.glb as the base document so the 53-joint skeleton + skin match 1:1
  const doc = await io.read(resolve(modelsDir, 'mannequin.glb'));
  doc.disposeExtension('EXT_meshopt_compression');
  const root = doc.getRoot();
  const skin = root.listSkins()[0]!;

  for (const node of [...root.listNodes()]) {
    if (node.getMesh()) {
      node.getMesh()!.dispose();
      node.getParentNode()?.removeChild(node);
      node.dispose();
    }
  }

  const normals = computeSmoothNormals(pos, mesh.indices);

  const material = doc
    .createMaterial('clay')
    .setMetallicFactor(0)
    .setRoughnessFactor(0.72)
    .setDoubleSided(true)
    .setBaseColorFactor([...CLAY_COLOR]);
  const prim = doc.createPrimitive().setMode(Primitive.Mode.TRIANGLES).setMaterial(material);
  prim.setAttribute('POSITION', doc.createAccessor('positions').setType('VEC3').setArray(pos as Float32Array<ArrayBuffer>));
  prim.setAttribute('NORMAL', doc.createAccessor('normals').setType('VEC3').setArray(normals as Float32Array<ArrayBuffer>));
  prim.setAttribute('JOINTS_0', doc.createAccessor('joints').setType('VEC4').setArray(joints));
  prim.setAttribute('WEIGHTS_0', doc.createAccessor('weights').setType('VEC4').setArray(weights));
  prim.setIndices(doc.createAccessor('indices').setArray(mesh.indices as Uint32Array<ArrayBuffer>));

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

  let triangles = mesh.indices.length / 3;
  let simplified = false;
  if (triangles > MAX_TRIANGLES) {
    await doc.transform(
      simplify({
        ratio: MAX_TRIANGLES / triangles,
        error: 0.02,
        lockBorder: false,
        simplifier: MeshoptSimplifier,
      }),
    );
    simplified = true;
  }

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

  const workTmp = existsSync('C:\\Users\\Nathan\\AppData\\Local\\Temp\\opencode')
    ? 'C:\\Users\\Nathan\\AppData\\Local\\Temp\\opencode'
    : tmpdir();
  const tmpRaw = resolve(workTmp, `ripplepose-wardrobe-${spec.id}-raw.glb`);
  const cliJs = resolve(rootDir, 'node_modules/@gltf-transform/cli/bin/cli.js');
  await io.write(tmpRaw, doc);
  execFileSync(process.execPath, [cliJs, 'meshopt', tmpRaw, outGlb, '--level', 'high'], {
    cwd: rootDir,
    stdio: 'pipe',
  });
  rmSync(tmpRaw, { force: true });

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
  await MeshoptSimplifier.ready;
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

  const mannequin = await loadMannequin(io);
  const hmBase = parseObj(hmBasePath).positions;
  const align = computeAlignment(mannequin, hmBase);

  console.log(
    `Mannequin: ${mannequin.vertexCount} verts, ${mannequin.jointNames.length} joints | Alignment: scale=${align.scale.toFixed(6)}, offsetY=${align.offsetY.toFixed(6)}, offsetZ=${align.offsetZ.toFixed(6)}`,
  );

  const items: BuiltItem[] = [];
  let totalBytes = 0;
  for (const spec of WARDROBE) {
    const item = await buildAsset(io, spec, mannequin, hmBase, align);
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
