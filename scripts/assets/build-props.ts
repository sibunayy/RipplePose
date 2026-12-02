/**
 * Builds the 14 CC0 1.0 3D prop GLB assets into public/models/props/*.glb
 * and generates public/models/props.manifest.json.
 *
 * Run: node scripts/assets/build-props.ts
 * Requires: downloaded source GLBs in C:\Users\Nathan\AppData\Local\Temp\opencode\props-src\
 *   (or pass SOURCE_DIR=<path>).
 *
 * Pipeline per prop:
 *   1. Reads raw CC0 1.0 GLB (stripping any external texture URIs safely).
 *   2. Flattens all node transforms into world space, preserving crisp normals.
 *   3. Optionally filters disconnected components (e.g. patio table from Kenney parasol).
 *   4. Applies canonical orientation, human-scale sizing (mannequin = 1.66 m), and
 *      ergonomic pivot placement:
 *        - Held props ('grip'): grip/handle center at (0, 0, 0)
 *        - Furniture ('floor'): centered X/Z = 0, resting cleanly on y = 0
 *   5. Maps source materials / geometry regions onto cohesive matte studio clay
 *      sub-materials (roughness 0.72, metalness 0.0, neutral tones around #d8d5cf).
 *   6. Deduplicates vertices per sub-material, simplifies if ever above 3,000 tris,
 *      and compresses via meshopt + KHR_mesh_quantization.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO, Primitive } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { simplify } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import * as THREE from 'three';

type Vec3 = [number, number, number];
type ClayTone = 'clay_light' | 'clay_mid' | 'clay_dark' | 'clay_deep';
type PivotKind = 'grip' | 'floor';

interface RawTri {
  p0: THREE.Vector3;
  p1: THREE.Vector3;
  p2: THREE.Vector3;
  n0: THREE.Vector3;
  n1: THREE.Vector3;
  n2: THREE.Vector3;
  matName: string;
}

interface PropBuildSpec {
  id: string;
  sourceFile: string;
  sourceName: string;
  sourceUrl: string;
  author: string;
  licence: 'CC0 1.0 Universal';
  pivotKind: PivotKind;
  /** Optional doubleSided override (true for thin open canopy like umbrella). */
  doubleSided?: boolean;
  /** Optional triangle filter in raw flattened space (before rotate/scale/pivot). */
  filterTri?: (tri: RawTri) => boolean;
  /** Rotation in degrees (XYZ Euler) to put the prop in canonical orientation. */
  rotDeg: Vec3;
  /**
   * Computes uniform or per-axis scale from the rotated raw bounding box size.
   * Return either a single uniform scale or [sx, sy, sz].
   */
  computeScale: (rotatedSize: THREE.Vector3) => number | Vec3;
  /**
   * For 'grip' props: returns the point in rotated+scaled space that should move to (0, 0, 0).
   * For 'floor' props: automatically centers X/Z and places minY at 0.
   */
  computePivot?: (scaledBox: THREE.Box3) => Vec3;
  /** Maps a triangle (in final normalized space + original material name) to a studio clay tone. */
  pickTone: (matName: string, centroid: THREE.Vector3, finalBox: THREE.Box3) => ClayTone;
}

interface PropManifestEntry {
  id: string;
  file: string;
  triangles: number;
  bytes: number;
  bbox: {
    min: Vec3;
    max: Vec3;
    size: Vec3;
  };
  pivotKind: PivotKind;
  sourceName: string;
  sourceUrl: string;
  author: string;
  licence: 'CC0 1.0 Universal';
}

const MAX_TRIANGLES = 3000;
const ROUGHNESS = 0.72;
const METALLIC = 0.0;

/**
 * Neutral studio-clay tones around sRGB #d8d5cf (stored as linear RGB per glTF 2.0 spec).
 * Subtle tonal contrast preserves blade/hilt, book cover/pages, phone chassis/screen,
 * chair seat/legs, and bench slats/frame while tinting cleanly with all 5 clay swatches.
 */
const CLAY_PALETTE: Record<ClayTone, [number, number, number, number]> = {
  clay_light: [0.7913, 0.7682, 0.7231, 1.0], // sRGB #e6e3dd
  clay_mid: [0.6867, 0.6654, 0.624, 1.0], // sRGB #d8d5cf
  clay_dark: [0.491, 0.4678, 0.4233, 1.0], // sRGB #bab6ae
  clay_deep: [0.305, 0.2831, 0.2542, 1.0], // sRGB #96918a
};

const TONE_ORDER: readonly ClayTone[] = ['clay_light', 'clay_mid', 'clay_dark', 'clay_deep'];

const here = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(here, '../..');
const modelsDir = resolve(rootDir, 'public/models');
const propsOutDir = resolve(modelsDir, 'props');
const sourceDir =
  process.env.SOURCE_DIR ?? 'C:\\Users\\Nathan\\AppData\\Local\\Temp\\opencode\\props-src';

const round4 = (n: number): number => {
  const v = Math.abs(n) < 1e-6 ? 0 : Number(n.toFixed(4));
  return Object.is(v, -0) ? 0 : v;
};

// ============================================================================
// 14 Prop Specifications (Verified CC0 1.0 Universal — Kenney & Quaternius)
// ============================================================================

const PROPS: readonly PropBuildSpec[] = [
  // ── Weapons (5) ────────────────────────────────────────────────────────────
  {
    id: 'sword',
    sourceFile: 'quaternius/sword1_quaternius.glb',
    sourceName: 'Sword (Quaternius)',
    sourceUrl: 'https://poly.pizza/m/9lLmH8Et4K',
    author: 'Quaternius',
    licence: 'CC0 1.0 Universal',
    pivotKind: 'grip',
    rotDeg: [0, 0, 0],
    computeScale: (sz) => 0.95 / sz.y,
    // Raw sword Y spans [-0.383, 1.919] (len 2.302); leather grip sits at raw Y [-0.25, +0.23] -> center ~0.162 up from pommel
    computePivot: (box) => [
      (box.min.x + box.max.x) * 0.5,
      box.min.y + (box.max.y - box.min.y) * 0.162,
      (box.min.z + box.max.z) * 0.5,
    ],
    pickTone: (mat) => {
      if (mat === 'LightSteel') return 'clay_light';
      if (mat === 'Steel' || mat === 'LightWood') return 'clay_mid';
      if (mat === 'DarkSteel') return 'clay_dark';
      return 'clay_deep'; // DarkWood wrap
    },
  },
  {
    id: 'shield',
    sourceFile: 'quaternius/shield1_quaternius.glb',
    sourceName: 'Shield (Quaternius)',
    sourceUrl: 'https://poly.pizza/m/srN1KGAO7f',
    author: 'Quaternius',
    licence: 'CC0 1.0 Universal',
    pivotKind: 'grip',
    rotDeg: [0, 0, 0],
    computeScale: (sz) => 0.58 / sz.y,
    // Rear leather forearm straps sit near Z = minZ + 0.18 * depth; face points +Z
    computePivot: (box) => [
      (box.min.x + box.max.x) * 0.5,
      (box.min.y + box.max.y) * 0.5 + 0.02,
      box.min.z + (box.max.z - box.min.z) * 0.16,
    ],
    pickTone: (mat) => {
      if (mat === 'LightSteel') return 'clay_light';
      if (mat === 'LightWood' || mat === 'Steel') return 'clay_mid';
      return 'clay_dark'; // DarkWood rear / forearm straps
    },
  },
  {
    id: 'staff',
    sourceFile: 'quaternius/staff_quaternius.glb',
    sourceName: 'Staff (Quaternius)',
    sourceUrl: 'https://poly.pizza/m/PnGRvO4Lwd',
    author: 'Quaternius',
    licence: 'CC0 1.0 Universal',
    pivotKind: 'grip',
    rotDeg: [0, 0, 0],
    computeScale: (sz) => 1.65 / sz.y,
    // Straight shaft passes near Z = -0.015 in raw space (center of shaft at mid-height ~42% up from bottom)
    computePivot: (box) => [
      (box.min.x + box.max.x) * 0.5,
      box.min.y + (box.max.y - box.min.y) * 0.42,
      (box.min.z + box.max.z) * 0.5,
    ],
    pickTone: (_mat, c, box) => {
      // Subtle contrast: darker hand-grip section near origin, lighter sculpted crook at top
      if (c.y > box.max.y - 0.32) return 'clay_light';
      if (Math.abs(c.y) < 0.12) return 'clay_dark';
      return 'clay_mid';
    },
  },
  {
    id: 'bow',
    sourceFile: 'quaternius/bow_quaternius.glb',
    sourceName: 'Wooden Bow (Quaternius)',
    sourceUrl: 'https://poly.pizza/m/QnpqjLSKFU',
    author: 'Quaternius',
    licence: 'CC0 1.0 Universal',
    pivotKind: 'grip',
    // Raw bow: belly faces -X, string at +X, limbs along ±Y. Rotate +90° Y so belly faces +Z and string is at -Z.
    rotDeg: [0, 90, 0],
    computeScale: (sz) => 1.15 / sz.y,
    // Handle grip sits near the forward bow curve (~74% of Z from string to belly front)
    computePivot: (box) => [
      (box.min.x + box.max.x) * 0.5,
      (box.min.y + box.max.y) * 0.5,
      box.min.z + (box.max.z - box.min.z) * 0.73,
    ],
    pickTone: (mat) => {
      if (mat === 'White') return 'clay_light'; // bowstring
      if (mat === 'LightWood') return 'clay_mid'; // wrapped handle grip
      return 'clay_dark'; // DarkWood limbs
    },
  },
  {
    id: 'pistol',
    sourceFile: 'kenney/weapon__pistol.glb',
    sourceName: 'Weapon Pack — pistol.glb (Kenney)',
    sourceUrl: 'https://github.com/shorepine/kenney/blob/main/3d/weapon/pistol.glb',
    author: 'Kenney',
    licence: 'CC0 1.0 Universal',
    pivotKind: 'grip',
    // Raw pistol: barrel already points +Z, top +Y, grip at rear -Z
    rotDeg: [0, 0, 0],
    computeScale: (sz) => 0.24 / sz.z,
    // Grip handle sits at rear (~19% from back in Z, ~32% up from bottom in Y)
    computePivot: (box) => [
      (box.min.x + box.max.x) * 0.5,
      box.min.y + (box.max.y - box.min.y) * 0.32,
      box.min.z + (box.max.z - box.min.z) * 0.19,
    ],
    pickTone: (mat) => {
      if (mat === 'grey') return 'clay_mid';
      if (mat === 'greyDark') return 'clay_dark';
      return 'clay_deep'; // dark grip / trigger / muzzle bore
    },
  },

  // ── Hold / Everyday (5) ────────────────────────────────────────────────────
  {
    id: 'cup',
    sourceFile: 'kenney/food__cup.glb',
    sourceName: 'Food Kit — cup.glb (Kenney)',
    sourceUrl: 'https://github.com/shorepine/kenney/blob/main/3d/food/cup.glb',
    author: 'Kenney',
    licence: 'CC0 1.0 Universal',
    pivotKind: 'grip',
    // Raw cup: opening +Y, handle sticks out toward -Z. Rotate -90° Y so handle sits at +X.
    rotDeg: [0, -90, 0],
    computeScale: (sz) => 0.11 / sz.y,
    // Center on cylinder body (radius = sz.z / 2 from -X edge), mid-height
    computePivot: (box) => [
      box.min.x + (box.max.z - box.min.z) * 0.5,
      (box.min.y + box.max.y) * 0.5,
      (box.min.z + box.max.z) * 0.5,
    ],
    pickTone: (_mat, c, box) => {
      // Subtle contrast: handle at +X is slightly darker, top rim/interior lighter
      const bodyRadius = (box.max.z - box.min.z) * 0.5;
      if (c.x > bodyRadius * 0.85) return 'clay_dark';
      if (c.y > box.max.y - 0.015) return 'clay_light';
      return 'clay_mid';
    },
  },
  {
    id: 'phone',
    sourceFile: 'quaternius/phone_quaternius.glb',
    sourceName: 'Phone (Quaternius)',
    sourceUrl: 'https://poly.pizza/m/k2kgBepoMU',
    author: 'Quaternius',
    licence: 'CC0 1.0 Universal',
    pivotKind: 'grip',
    // Raw phone: tall along Y, screen faces +Z
    rotDeg: [0, 0, 0],
    computeScale: (sz) => 0.15 / sz.y,
    computePivot: (box) => [
      (box.min.x + box.max.x) * 0.5,
      (box.min.y + box.max.y) * 0.5,
      (box.min.z + box.max.z) * 0.5,
    ],
    pickTone: (mat) => {
      if (mat === 'White') return 'clay_light'; // chassis
      if (mat === 'Grey') return 'clay_mid'; // bezel / buttons / camera
      return 'clay_deep'; // screen
    },
  },
  {
    id: 'book',
    sourceFile: 'quaternius/book2_quaternius.glb',
    sourceName: 'Book (Quaternius)',
    sourceUrl: 'https://poly.pizza/m/LC0w7VI75u',
    author: 'Quaternius',
    licence: 'CC0 1.0 Universal',
    pivotKind: 'grip',
    // Raw book: spine at -Z, pages at +Z, covers at ±X. Rotate +90° Y so spine runs along -X, covers face ±Z.
    rotDeg: [0, 90, 0],
    computeScale: (sz) => 0.22 / sz.y,
    computePivot: (box) => [
      (box.min.x + box.max.x) * 0.5,
      (box.min.y + box.max.y) * 0.5,
      (box.min.z + box.max.z) * 0.5,
    ],
    pickTone: (mat) => {
      if (mat === 'Beige') return 'clay_light'; // page block
      if (mat === 'Golden') return 'clay_mid'; // embossed cover trim
      return 'clay_dark'; // DarkRed hardcover
    },
  },
  {
    id: 'bag',
    sourceFile: 'quaternius/bag_quaternius.glb',
    sourceName: 'Bag (Quaternius)',
    sourceUrl: 'https://poly.pizza/m/Wq1JPPqHZS',
    author: 'Quaternius',
    licence: 'CC0 1.0 Universal',
    pivotKind: 'grip',
    // Raw satchel: buckle/flap faces +Z. Scale to ~0.38m tall, place top grip at (0, 0, 0) hanging down -Y.
    rotDeg: [0, 0, 0],
    computeScale: (sz) => 0.38 / sz.y,
    computePivot: (box) => [
      (box.min.x + box.max.x) * 0.5,
      box.max.y - 0.015,
      (box.min.z + box.max.z) * 0.5,
    ],
    pickTone: (mat) => {
      if (mat === 'Gold') return 'clay_light'; // buckle clasp
      if (mat === 'Brown') return 'clay_mid'; // main satchel body
      return 'clay_dark'; // DarkBrown strap
    },
  },
  {
    id: 'umbrella',
    sourceFile: 'kenney/city-commercial__detail-parasol-b.glb',
    sourceName: 'City Kit - Commercial — detail-parasol-b.glb (Kenney)',
    sourceUrl: 'https://github.com/shorepine/kenney/blob/main/3d/city-commercial/detail-parasol-b.glb',
    author: 'Kenney',
    licence: 'CC0 1.0 Universal',
    pivotKind: 'grip',
    doubleSided: true,
    // Strip the patio tabletop (Y=[0.10, 0.12]) and base disc (Y=[0.00, 0.02]) components; keep canopy + shaft
    filterTri: (t) => {
      const maxY = Math.max(t.p0.y, t.p1.y, t.p2.y);
      const maxR = Math.max(
        Math.hypot(t.p0.x, t.p0.z),
        Math.hypot(t.p1.x, t.p1.z),
        Math.hypot(t.p2.x, t.p2.z),
      );
      return !(maxY < 0.15 && maxR > 0.03);
    },
    rotDeg: [0, 0, 0],
    computeScale: (sz) => 0.85 / sz.y,
    // Grip sits ~9 cm up from the bottom of the handle so canopy rises cleanly above along +Y
    computePivot: (box) => [
      (box.min.x + box.max.x) * 0.5,
      box.min.y + 0.09,
      (box.min.z + box.max.z) * 0.5,
    ],
    pickTone: (_mat, c, box) => {
      // Shaft darker; alternating canopy ribs light/mid for crisp studio readability
      const canopyBaseY = box.max.y - (box.max.y - box.min.y) * 0.37;
      if (c.y < canopyBaseY) return 'clay_dark';
      const angle = Math.atan2(c.z, c.x);
      const wedge = Math.floor(((angle + Math.PI) / (2 * Math.PI)) * 6) % 2;
      return wedge === 0 ? 'clay_light' : 'clay_mid';
    },
  },

  // ── Furniture (4 — resting on y = 0, centered X/Z = 0) ─────────────────────
  {
    id: 'chair',
    sourceFile: 'kenney/furniture__chairCushion.glb',
    sourceName: 'Furniture Kit — chairCushion.glb (Kenney)',
    sourceUrl: 'https://github.com/shorepine/kenney/blob/main/3d/furniture/chairCushion.glb',
    author: 'Kenney',
    licence: 'CC0 1.0 Universal',
    pivotKind: 'floor',
    // Raw chair: backrest at -Z, faces +Z
    rotDeg: [0, 0, 0],
    // 0.88 m tall, ~0.43 m wide/deep, seat ~0.45 m
    computeScale: (sz) => [0.43 / sz.x, 0.88 / sz.y, 0.43 / sz.z],
    pickTone: (mat) => (mat === 'carpet' ? 'clay_light' : 'clay_mid'),
  },
  {
    id: 'table',
    sourceFile: 'kenney/furniture__table.glb',
    sourceName: 'Furniture Kit — table.glb (Kenney)',
    sourceUrl: 'https://github.com/shorepine/kenney/blob/main/3d/furniture/table.glb',
    author: 'Kenney',
    licence: 'CC0 1.0 Universal',
    pivotKind: 'floor',
    rotDeg: [0, 0, 0],
    // 1.12 m wide x 0.76 m tall x 0.68 m deep
    computeScale: (sz) => [1.12 / sz.x, 0.76 / sz.y, 0.68 / sz.z],
    pickTone: (_mat, c, box) => (c.y > box.max.y - 0.12 ? 'clay_light' : 'clay_mid'),
  },
  {
    id: 'stool',
    sourceFile: 'kenney/furniture__stoolBar.glb',
    sourceName: 'Furniture Kit — stoolBar.glb (Kenney)',
    sourceUrl: 'https://github.com/shorepine/kenney/blob/main/3d/furniture/stoolBar.glb',
    author: 'Kenney',
    licence: 'CC0 1.0 Universal',
    pivotKind: 'floor',
    rotDeg: [0, 0, 0],
    // Uniform scale to 0.48 m tall (~0.29 m seat diameter)
    computeScale: (sz) => [0.33 / sz.x, 0.48 / sz.y, 0.30 / sz.z],
    pickTone: (mat) => (mat === 'carpet' ? 'clay_light' : 'clay_mid'),
  },
  {
    id: 'bench',
    sourceFile: 'kenney/holiday__bench.glb',
    sourceName: 'Holiday Kit — bench.glb (Kenney)',
    sourceUrl: 'https://github.com/shorepine/kenney/blob/main/3d/holiday/bench.glb',
    author: 'Kenney',
    licence: 'CC0 1.0 Universal',
    pivotKind: 'floor',
    // Raw bench: backrest at -Z, faces +Z
    rotDeg: [0, 0, 0],
    // Uniform scale to 0.80 m tall (~1.23 m wide, ~0.69 m deep)
    computeScale: (sz) => 0.8 / sz.y,
    pickTone: (_mat, c, box) => {
      // Side legs / frame supports sit near ±X ends and low Y; wooden slats span the width
      const nearEnd = Math.abs(c.x) > (box.max.x - box.min.x) * 0.34;
      if (c.y < 0.32 || (nearEnd && c.y < 0.44)) return 'clay_dark';
      return 'clay_mid';
    },
  },
];

// ============================================================================
// GLB Reader (Safe against external Kenney colormap.png URIs)
// ============================================================================

async function readSourceDoc(io: NodeIO, filePath: string): Promise<Document> {
  const buf = readFileSync(filePath);
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as Record<string, unknown>;
  const binOff = 20 + jsonLen;
  let bin: Uint8Array<ArrayBuffer> | null = null;
  if (binOff + 8 <= buf.length) {
    const binLen = buf.readUInt32LE(binOff);
    bin = new Uint8Array(binLen);
    bin.set(buf.subarray(binOff + 8, binOff + 8 + binLen));
  }
  // Always strip textures/images/animations/cameras/lights at ingest time so external URIs never break
  delete json.images;
  delete json.textures;
  delete json.samplers;
  delete json.animations;
  delete json.cameras;
  if (Array.isArray(json.materials)) {
    for (const m of json.materials as Array<Record<string, unknown>>) {
      const pbr = m.pbrMetallicRoughness as Record<string, unknown> | undefined;
      if (pbr) {
        delete pbr.baseColorTexture;
        delete pbr.metallicRoughnessTexture;
      }
      delete m.normalTexture;
      delete m.occlusionTexture;
      delete m.emissiveTexture;
    }
  }
  const resources: Record<string, Uint8Array<ArrayBuffer>> = bin ? { '@glb.bin': bin } : {};
  return io.readJSON({
    json: json as unknown as Parameters<NodeIO['readJSON']>[0]['json'],
    resources,
  });
}

// ============================================================================
// Geometry Flattening & Normalization
// ============================================================================

function extractFlattenedTris(doc: Document): RawTri[] {
  const tris: RawTri[] = [];
  const tmpP = [0, 0, 0];
  const tmpN = [0, 0, 0];

  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const wm = new THREE.Matrix4().fromArray(node.getWorldMatrix() as unknown as number[]);
    const nm = new THREE.Matrix3().getNormalMatrix(wm);
    const flipWinding = wm.determinant() < 0;

    for (const prim of mesh.listPrimitives()) {
      if (prim.getMode() !== Primitive.Mode.TRIANGLES) continue;
      const posAttr = prim.getAttribute('POSITION');
      if (!posAttr) continue;
      const normAttr = prim.getAttribute('NORMAL');
      const idxAttr = prim.getIndices();
      const matName = prim.getMaterial()?.getName() ?? 'default';

      const readPos = (vi: number): THREE.Vector3 => {
        posAttr.getElement(vi, tmpP);
        return new THREE.Vector3(tmpP[0]!, tmpP[1]!, tmpP[2]!).applyMatrix4(wm);
      };
      const readNorm = (vi: number): THREE.Vector3 | null => {
        if (!normAttr) return null;
        normAttr.getElement(vi, tmpN);
        const n = new THREE.Vector3(tmpN[0]!, tmpN[1]!, tmpN[2]!).applyMatrix3(nm);
        const len = n.length();
        return Number.isFinite(len) && len > 1e-6 ? n.divideScalar(len) : null;
      };

      const count = idxAttr ? idxAttr.getCount() : posAttr.getCount();
      for (let i = 0; i + 2 < count; i += 3) {
        const i0 = idxAttr ? idxAttr.getScalar(i) : i;
        const i1 = idxAttr ? idxAttr.getScalar(flipWinding ? i + 2 : i + 1) : flipWinding ? i + 2 : i + 1;
        const i2 = idxAttr ? idxAttr.getScalar(flipWinding ? i + 1 : i + 2) : flipWinding ? i + 1 : i + 2;

        const p0 = readPos(i0);
        const p1 = readPos(i1);
        const p2 = readPos(i2);
        const e1 = p1.clone().sub(p0);
        const e2 = p2.clone().sub(p0);
        const faceN = e1.cross(e2);
        if (faceN.lengthSq() < 1e-14) continue; // skip degenerate sliver
        faceN.normalize();

        const n0 = readNorm(i0) ?? faceN.clone();
        const n1 = readNorm(i1) ?? faceN.clone();
        const n2 = readNorm(i2) ?? faceN.clone();

        tris.push({ p0, p1, p2, n0, n1, n2, matName });
      }
    }
  }
  return tris;
}

function transformTris(tris: RawTri[], mat: THREE.Matrix4): void {
  const nm = new THREE.Matrix3().getNormalMatrix(mat);
  for (const t of tris) {
    t.p0.applyMatrix4(mat);
    t.p1.applyMatrix4(mat);
    t.p2.applyMatrix4(mat);
    t.n0.applyMatrix3(nm).normalize();
    t.n1.applyMatrix3(nm).normalize();
    t.n2.applyMatrix3(nm).normalize();
  }
}

function computeBox(tris: readonly RawTri[]): THREE.Box3 {
  const box = new THREE.Box3();
  for (const t of tris) {
    box.expandByPoint(t.p0);
    box.expandByPoint(t.p1);
    box.expandByPoint(t.p2);
  }
  return box;
}

function buildNormalizedDoc(spec: PropBuildSpec, tris: readonly RawTri[], finalBox: THREE.Box3): Document {
  const outDoc = new Document();
  const buffer = outDoc.createBuffer();
  const scene = outDoc.createScene('Scene');
  const mesh = outDoc.createMesh(spec.id);
  const node = outDoc.createNode(spec.id).setMesh(mesh);
  scene.addChild(node);

  // Bucket triangles by studio clay tone
  const buckets = new Map<ClayTone, RawTri[]>();
  const centroid = new THREE.Vector3();
  for (const t of tris) {
    centroid
      .set(t.p0.x + t.p1.x + t.p2.x, t.p0.y + t.p1.y + t.p2.y, t.p0.z + t.p1.z + t.p2.z)
      .multiplyScalar(1 / 3);
    const tone = spec.pickTone(t.matName, centroid, finalBox);
    let arr = buckets.get(tone);
    if (!arr) {
      arr = [];
      buckets.set(tone, arr);
    }
    arr.push(t);
  }

  for (const tone of TONE_ORDER) {
    const toneTris = buckets.get(tone);
    if (!toneTris || toneTris.length === 0) continue;

    const mat = outDoc
      .createMaterial(tone)
      .setBaseColorFactor(CLAY_PALETTE[tone])
      .setRoughnessFactor(ROUGHNESS)
      .setMetallicFactor(METALLIC)
      .setDoubleSided(Boolean(spec.doubleSided));

    // Deduplicate identical (pos, normal) vertices while preserving crisp hard edges
    const vertMap = new Map<string, number>();
    const positions: number[] = [];
    const normals: number[] = [];
    const indices: number[] = [];

    const addVert = (p: THREE.Vector3, n: THREE.Vector3): number => {
      const key = `${Math.round(p.x * 1e5)},${Math.round(p.y * 1e5)},${Math.round(p.z * 1e5)}|${Math.round(n.x * 1e3)},${Math.round(n.y * 1e3)},${Math.round(n.z * 1e3)}`;
      const existing = vertMap.get(key);
      if (existing !== undefined) return existing;
      const idx = positions.length / 3;
      positions.push(p.x, p.y, p.z);
      normals.push(n.x, n.y, n.z);
      vertMap.set(key, idx);
      return idx;
    };

    for (const t of toneTris) {
      indices.push(addVert(t.p0, t.n0), addVert(t.p1, t.n1), addVert(t.p2, t.n2));
    }

    const indexArray =
      positions.length / 3 <= 65535 ? new Uint16Array(indices) : new Uint32Array(indices);
    const prim = outDoc
      .createPrimitive()
      .setMode(Primitive.Mode.TRIANGLES)
      .setMaterial(mat)
      .setAttribute('POSITION', outDoc.createAccessor().setType('VEC3').setArray(new Float32Array(positions)).setBuffer(buffer))
      .setAttribute('NORMAL', outDoc.createAccessor().setType('VEC3').setArray(new Float32Array(normals)).setBuffer(buffer))
      .setIndices(outDoc.createAccessor().setType('SCALAR').setArray(indexArray).setBuffer(buffer));
    mesh.addPrimitive(prim);
  }

  return outDoc;
}

function countDocTriangles(doc: Document): number {
  let tris = 0;
  for (const m of doc.getRoot().listMeshes()) {
    for (const p of m.listPrimitives()) {
      const idx = p.getIndices();
      const pos = p.getAttribute('POSITION');
      if (!pos) continue;
      tris += (idx ? idx.getCount() : pos.getCount()) / 3;
    }
  }
  return Math.round(tris);
}

async function buildOneProp(io: NodeIO, spec: PropBuildSpec): Promise<PropManifestEntry> {
  const srcPath = resolve(sourceDir, spec.sourceFile);
  if (!existsSync(srcPath)) {
    throw new Error(`[${spec.id}] Missing source file: ${srcPath}`);
  }

  const srcDoc = await readSourceDoc(io, srcPath);
  let tris = extractFlattenedTris(srcDoc);
  if (spec.filterTri) {
    tris = tris.filter(spec.filterTri);
  }
  if (tris.length === 0) {
    throw new Error(`[${spec.id}] Zero triangles extracted from ${srcPath}`);
  }

  // 1. Canonical rotation
  const d2r = Math.PI / 180;
  const rotMat = new THREE.Matrix4().makeRotationFromEuler(
    new THREE.Euler(spec.rotDeg[0] * d2r, spec.rotDeg[1] * d2r, spec.rotDeg[2] * d2r, 'XYZ'),
  );
  transformTris(tris, rotMat);

  // 2. Human-scale sizing
  const rotBox = computeBox(tris);
  const rotSize = new THREE.Vector3();
  rotBox.getSize(rotSize);
  const rawScale = spec.computeScale(rotSize);
  const scaleVec: Vec3 =
    typeof rawScale === 'number' ? [rawScale, rawScale, rawScale] : rawScale;
  const scaleMat = new THREE.Matrix4().makeScale(scaleVec[0], scaleVec[1], scaleVec[2]);
  transformTris(tris, scaleMat);

  // 3. Ergonomic pivot / floor alignment
  const scaledBox = computeBox(tris);
  let pivot: Vec3;
  if (spec.pivotKind === 'floor') {
    pivot = [
      (scaledBox.min.x + scaledBox.max.x) * 0.5,
      scaledBox.min.y,
      (scaledBox.min.z + scaledBox.max.z) * 0.5,
    ];
  } else if (spec.computePivot) {
    pivot = spec.computePivot(scaledBox);
  } else {
    pivot = [
      (scaledBox.min.x + scaledBox.max.x) * 0.5,
      (scaledBox.min.y + scaledBox.max.y) * 0.5,
      (scaledBox.min.z + scaledBox.max.z) * 0.5,
    ];
  }
  const shiftMat = new THREE.Matrix4().makeTranslation(-pivot[0], -pivot[1], -pivot[2]);
  transformTris(tris, shiftMat);

  const finalBox = computeBox(tris);
  const outDoc = buildNormalizedDoc(spec, tris, finalBox);

  // Simplify only if ever over budget
  const preTris = countDocTriangles(outDoc);
  if (preTris > MAX_TRIANGLES) {
    await outDoc.transform(
      simplify({
        simplifier: MeshoptSimplifier,
        ratio: (MAX_TRIANGLES * 0.92) / preTris,
        error: 0.01,
      }),
    );
  }

  // Write raw temp GLB and meshopt-compress into public/models/props/<id>.glb
  const workTmp = existsSync('C:\\Users\\Nathan\\AppData\\Local\\Temp\\opencode')
    ? 'C:\\Users\\Nathan\\AppData\\Local\\Temp\\opencode'
    : tmpdir();
  const tmpRaw = resolve(workTmp, `ripplepose-prop-${spec.id}-raw.glb`);
  const outGlb = resolve(propsOutDir, `${spec.id}.glb`);
  const cliJs = resolve(rootDir, 'node_modules/@gltf-transform/cli/bin/cli.js');

  await io.write(tmpRaw, outDoc);
  execFileSync(process.execPath, [cliJs, 'meshopt', tmpRaw, outGlb, '--level', 'high'], {
    cwd: rootDir,
    stdio: 'pipe',
  });
  rmSync(tmpRaw, { force: true });

  // Re-read compressed output to record exact final triangle count & quantized bbox
  const verifyDoc = await io.read(outGlb);
  const triangles = countDocTriangles(verifyDoc);
  const bytes = statSync(outGlb).size;

  const qBox = new THREE.Box3();
  const v = new THREE.Vector3();
  const tmp = [0, 0, 0];
  for (const n of verifyDoc.getRoot().listNodes()) {
    const m = n.getMesh();
    if (!m) continue;
    const wm = new THREE.Matrix4().fromArray(n.getWorldMatrix() as unknown as number[]);
    for (const p of m.listPrimitives()) {
      const pos = p.getAttribute('POSITION');
      if (!pos) continue;
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, tmp);
        v.set(tmp[0]!, tmp[1]!, tmp[2]!).applyMatrix4(wm);
        qBox.expandByPoint(v);
      }
    }
  }
  const qSize = new THREE.Vector3();
  qBox.getSize(qSize);

  return {
    id: spec.id,
    file: `models/props/${spec.id}.glb`,
    triangles,
    bytes,
    bbox: {
      min: [round4(qBox.min.x), round4(qBox.min.y), round4(qBox.min.z)],
      max: [round4(qBox.max.x), round4(qBox.max.y), round4(qBox.max.z)],
      size: [round4(qSize.x), round4(qSize.y), round4(qSize.z)],
    },
    pivotKind: spec.pivotKind,
    sourceName: spec.sourceName,
    sourceUrl: spec.sourceUrl,
    author: spec.author,
    licence: spec.licence,
  };
}

async function main(): Promise<void> {
  if (!existsSync(sourceDir)) {
    throw new Error(`Source directory does not exist: ${sourceDir}`);
  }
  mkdirSync(propsOutDir, { recursive: true });
  await Promise.all([MeshoptDecoder.ready, MeshoptSimplifier.ready]);

  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

  const entries: PropManifestEntry[] = [];
  let totalBytes = 0;

  for (const spec of PROPS) {
    const entry = await buildOneProp(io, spec);
    entries.push(entry);
    totalBytes += entry.bytes;
    console.log(
      `  ${entry.id.padEnd(10)} ${(entry.bytes / 1024).toFixed(1).padStart(5)} KB  ${String(entry.triangles).padStart(4)} tris  ${entry.pivotKind.padEnd(5)}  size=(${entry.bbox.size.map((n) => n.toFixed(3)).join(', ')})  minY=${entry.bbox.min[1].toFixed(3)}`,
    );
  }

  const manifest = {
    version: 1,
    totalBytes,
    props: entries,
  };
  const manifestPath = resolve(modelsDir, 'props.manifest.json');
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(
    `\nBuilt ${entries.length} props (${(totalBytes / 1024).toFixed(1)} KB total) -> ${manifestPath}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
