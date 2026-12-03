/*
 * Golden-test helpers: load the fixtures MPFB itself produced (scripts/mh-golden/make_golden.py)
 * and compare engine output against them. Part of RipplePose, GPL-3.0-or-later.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

export const FIXTURE_DIR = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
export const VERTEX_COUNT = 19158;
export const BODY_VERTEX_COUNT = 13380;

/** Tolerances from the brief (Part 7), in millimetres / degrees. */
export const TOLERANCE = { vertexMm: 0.1, jointMm: 0.5, rollDeg: 0.5, garmentMm: 0.5, poseDeg: 0.5 };

export interface GoldenCase {
  name: string;
  macro: Record<string, unknown> & { race: Record<string, number> };
  targetStack: [string, number][];
  /** Phase 3 detail sliders, set through MPFB's Model panel: [section, category, side, value] */
  details?: [string, string, 'unsided' | 'left' | 'right', number][];
  lowestBodyY: number;
  file: string;
  sha256: string;
  bytes: number;
}
export interface GoldenManifest {
  mpfbVersion: string;
  mpfbSha256: string;
  bpyVersion: string;
  frame: string;
  vertexCount: number;
  boneOrder: string[];
  bonesFloatsPerBone: number;
  cases: GoldenCase[];
}

export function readManifest(): GoldenManifest {
  return JSON.parse(readFileSync(join(FIXTURE_DIR, 'manifest.json'), 'utf8')) as GoldenManifest;
}

export function readFixtureBytes(c: GoldenCase): Buffer {
  return readFileSync(join(FIXTURE_DIR, c.file));
}

export interface Fixture {
  /** x,y,z per vertex: metres, Y up, feet on the ground. */
  vertices: Float32Array;
  /** per bone (manifest order): head(3) tail(3) roll(1) matrix_local(16) */
  bones: Float32Array;
}

export function loadFixture(c: GoldenCase, boneCount: number): Fixture {
  const raw = gunzipSync(readFixtureBytes(c));
  const floats = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  return {
    vertices: floats.subarray(0, VERTEX_COUNT * 3),
    bones: floats.subarray(VERTEX_COUNT * 3, VERTEX_COUNT * 3 + boneCount * 23),
  };
}

/**
 * The fixture with its lowest body vertex moved to y = 0 (the engine's rule). MPFB grounds a new
 * human once, for its macro body (humanservice.py 1562-1564); its Model panel leaves detail changes
 * where they land, and its file-loading path re-grounds with `abs(lowest)` (1136-1138), which lifts a
 * figure whose details raised its feet. Macro-only fixtures are already grounded (shift ~0).
 */
export function loadGroundedFixture(c: GoldenCase, boneCount: number): Fixture {
  const fx = loadFixture(c, boneCount);
  const dy = c.lowestBodyY;
  const vertices = Float32Array.from(fx.vertices);
  for (let i = 1; i < vertices.length; i += 3) vertices[i] -= dy;
  const bones = Float32Array.from(fx.bones);
  for (let b = 0; b < boneCount; b++) {
    const o = b * 23;
    bones[o + 1] -= dy; // head y
    bones[o + 4] -= dy; // tail y
    bones[o + 7 + 7] -= dy; // matrix row 1, column 3 (translation y)
  }
  return { vertices, bones };
}

export interface WorstVertex {
  index: number;
  errorMm: number;
  actual: [number, number, number];
  expected: [number, number, number];
}

/** Largest vertex error in millimetres (inputs in metres). */
export function worstVertexError(actual: ArrayLike<number>, expected: ArrayLike<number>): WorstVertex {
  if (actual.length !== expected.length) throw new Error(`length ${actual.length} != ${expected.length}`);
  let worst: WorstVertex = { index: -1, errorMm: 0, actual: [0, 0, 0], expected: [0, 0, 0] };
  for (let i = 0; i < actual.length / 3; i++) {
    const dx = actual[i * 3] - expected[i * 3];
    const dy = actual[i * 3 + 1] - expected[i * 3 + 1];
    const dz = actual[i * 3 + 2] - expected[i * 3 + 2];
    const mm = Math.hypot(dx, dy, dz) * 1000;
    if (mm > worst.errorMm || worst.index < 0) {
      worst = {
        index: i,
        errorMm: mm,
        actual: [actual[i * 3], actual[i * 3 + 1], actual[i * 3 + 2]],
        expected: [expected[i * 3], expected[i * 3 + 1], expected[i * 3 + 2]],
      };
    }
  }
  return worst;
}

export function describeWorst(label: string, w: WorstVertex): string {
  const f = (v: number[]) => `(${v.map((n) => n.toFixed(5)).join(', ')})`;
  return `${label}: worst vertex ${w.index} off by ${w.errorMm.toFixed(4)} mm, got ${f(w.actual)} expected ${f(w.expected)}`;
}

// ------------------------------------------------------------ pack access (needs MH_PACK_DIR)
export function packDir(): string | undefined {
  return process.env.MH_PACK_DIR || undefined;
}

export interface PackBase {
  /** MakeHuman space, decimetres, x,y,z per vertex */
  vertices: Float32Array;
}
export function loadBase(dir: string): PackBase {
  const b = readFileSync(join(dir, 'base.bin'));
  if (b.toString('latin1', 0, 4) !== 'MHB1') throw new Error('bad base.bin');
  const n = b.readUInt32LE(4);
  return { vertices: new Float32Array(b.buffer.slice(b.byteOffset + 20, b.byteOffset + 20 + n * 12)) };
}

export interface PackTarget {
  index: Uint16Array;
  /** dx,dy,dz per entry, dimension: decimetres */
  delta: Float32Array;
}
export function loadTarget(dir: string, name: string): PackTarget {
  const b = gunzipSync(readFileSync(join(dir, 'targets', name + '.bin.gz')));
  if (b.toString('latin1', 0, 4) !== 'MHT1') throw new Error(`bad target ${name}`);
  const n = b.readUInt32LE(4);
  const scale = b.readFloatLE(8);
  const index = new Uint16Array(b.buffer.slice(b.byteOffset + 12, b.byteOffset + 12 + n * 2));
  const q = new Int16Array(b.buffer.slice(b.byteOffset + 12 + n * 2, b.byteOffset + 12 + n * 8));
  const delta = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) delta[i] = q[i] * scale;
  return { index, delta };
}

/**
 * Base mesh + sum of weight x delta over MPFB's own target stack, converted to metres and lifted so
 * the lowest body vertex is on the ground. This is only the pack round-trip (format, scale, feet rule,
 * quantisation); working out the stack from slider values is macro.ts's job (Phase 2).
 */
export function reconstructFromStack(dir: string, stack: [string, number][]): Float32Array {
  const base = loadBase(dir).vertices;
  const pos = Float64Array.from(base);
  for (const [name, weight] of stack) {
    const t = loadTarget(dir, name);
    for (let i = 0; i < t.index.length; i++) {
      const v = t.index[i] * 3;
      pos[v] += t.delta[i * 3] * weight;
      pos[v + 1] += t.delta[i * 3 + 1] * weight;
      pos[v + 2] += t.delta[i * 3 + 2] * weight;
    }
  }
  let minY = Infinity;
  for (let i = 0; i < BODY_VERTEX_COUNT; i++) minY = Math.min(minY, pos[i * 3 + 1]);
  const out = new Float32Array(pos.length);
  for (let i = 0; i < VERTEX_COUNT; i++) {
    out[i * 3] = pos[i * 3] * 0.1;
    out[i * 3 + 1] = (pos[i * 3 + 1] - minY) * 0.1;
    out[i * 3 + 2] = pos[i * 3 + 2] * 0.1;
  }
  return out;
}
