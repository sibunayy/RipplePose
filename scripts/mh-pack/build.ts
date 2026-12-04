/*
 * Build the RipplePose MakeHuman data packs from the pinned MPFB 2.0.18 zip.
 * Usage: node scripts/mh-pack/build.ts <work-dir> <out-dir>
 *
 * Reads MakeHuman's own data files (CC0) — base mesh, targets, rig, skin weights — and writes
 * compact binaries the browser engine can load lazily. Nothing is simplified, clamped or guessed:
 * every vertex (helpers and joint cubes included) and every target delta is kept. The only lossy
 * step is quantising each target's deltas to 16 bits relative to that target's own largest delta
 * (worst error is reported in the manifest and checked by the validator).
 *
 * Part of RipplePose, GPL-3.0-or-later (see LICENSE). No MPFB code is ported here: MPFB's
 * *data files* are converted; the format knowledge comes from reading the files.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, unzipSync } from 'fflate';
import { fetchSource, gzipDeterministic, loadSources, sha256, writeFileEnsured } from './lib.ts';

const work = process.argv[2] ? resolve(process.argv[2]) : '';
const out = process.argv[3] ? resolve(process.argv[3]) : '';
if (!work || !out) {
  console.error('usage: node scripts/mh-pack/build.ts <work-dir> <out-dir>');
  process.exit(2);
}
const here = dirname(fileURLToPath(import.meta.url));

export const VERTEX_COUNT = 19158;
export const BODY_VERTEX_COUNT = 13380; // body = vertices 0..13379, helpers 13380..19157
const FACE_COUNT = 18486;

const source = loadSources(here).find((s) => s.id === 'mpfb')!;
const zipPath = await fetchSource(source, work);

const WANTED = /^data\/(3dobjs\/base\.obj|mesh_metadata\/(basemesh_vertex_groups\.json|hm08\.mirror)|rigs\/standard\/(rig|weights)\.game_engine\.json|targets\/(macrodetails\/macro\.json|target\.json|.*\.target\.gz))$/;
const files = unzipSync(new Uint8Array(readFileSync(zipPath)), { filter: (f) => WANTED.test(f.name) });
const need = (name: string): Uint8Array => {
  const f = files[name];
  if (!f) throw new Error(`missing in MPFB zip: ${name}`);
  return f;
};
const text = (name: string): string => new TextDecoder().decode(need(name));

const manifestFiles: { path: string; bytes: number; sha256: string }[] = [];
function emit(rel: string, data: Uint8Array | string): void {
  const buf = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  writeFileEnsured(join(out, rel), buf);
  manifestFiles.push({ path: rel, bytes: buf.byteLength, sha256: sha256(buf) });
}

// ---------------------------------------------------------------- base mesh
interface FaceGroup { name: string; start: number; count: number }
function buildBase(): void {
  const verts: number[] = [];
  const uvs: number[] = [];
  const faceVerts: number[] = [];
  const faceUvs: number[] = [];
  const faceGroups: FaceGroup[] = [];
  for (const line of text('data/3dobjs/base.obj').split('\n')) {
    if (line.startsWith('v ')) {
      const p = line.trim().split(/\s+/);
      verts.push(Number(p[1]), Number(p[2]), Number(p[3]));
    } else if (line.startsWith('vt ')) {
      const p = line.trim().split(/\s+/);
      uvs.push(Number(p[1]), Number(p[2]));
    } else if (line.startsWith('g ') || line.startsWith('o ')) {
      faceGroups.push({ name: line.slice(2).trim(), start: faceVerts.length / 4, count: 0 });
    } else if (line.startsWith('f ')) {
      const p = line.trim().split(/\s+/).slice(1);
      if (p.length !== 4) throw new Error('base.obj: expected quads only');
      for (const c of p) {
        const [v, t] = c.split('/');
        faceVerts.push(Number(v) - 1);
        faceUvs.push(Number(t) - 1);
      }
      faceGroups[faceGroups.length - 1].count++;
    }
  }
  if (verts.length !== VERTEX_COUNT * 3) throw new Error(`base.obj vertex count ${verts.length / 3}`);
  if (faceVerts.length !== FACE_COUNT * 4) throw new Error(`base.obj face count ${faceVerts.length / 4}`);

  // Mirror table: "index mirrorIndex side" (side l/r/m).
  const mirror = new Uint16Array(VERTEX_COUNT);
  const side = new Uint8Array(VERTEX_COUNT);
  const seen = new Uint8Array(VERTEX_COUNT);
  for (const line of text('data/mesh_metadata/hm08.mirror').split('\n')) {
    const p = line.trim().split(/\s+/);
    if (p.length < 3) continue;
    const i = Number(p[0]);
    mirror[i] = Number(p[1]);
    side[i] = p[2] === 'l' ? 1 : p[2] === 'r' ? 2 : 0;
    seen[i] = 1;
  }
  if (seen.some((s) => s === 0)) throw new Error('hm08.mirror does not cover every vertex');

  const uvCount = uvs.length / 2;
  const headerBytes = 20;
  const total =
    headerBytes +
    verts.length * 4 +
    uvs.length * 4 +
    faceVerts.length * 2 +
    faceUvs.length * 2 +
    mirror.byteLength +
    side.byteLength;
  const buf = new ArrayBuffer(total + ((4 - (total % 4)) % 4));
  const dv = new DataView(buf);
  new Uint8Array(buf, 0, 4).set(new TextEncoder().encode('MHB1'));
  dv.setUint32(4, VERTEX_COUNT, true);
  dv.setUint32(8, FACE_COUNT, true);
  dv.setUint32(12, uvCount, true);
  dv.setUint32(16, BODY_VERTEX_COUNT, true);
  let o = headerBytes;
  new Float32Array(buf, o, verts.length).set(verts);
  o += verts.length * 4;
  new Float32Array(buf, o, uvs.length).set(uvs);
  o += uvs.length * 4;
  new Uint16Array(buf, o, faceVerts.length).set(faceVerts);
  o += faceVerts.length * 2;
  new Uint16Array(buf, o, faceUvs.length).set(faceUvs);
  o += faceUvs.length * 2;
  new Uint16Array(buf, o, VERTEX_COUNT).set(mirror);
  o += mirror.byteLength;
  new Uint8Array(buf, o, VERTEX_COUNT).set(side);
  emit('base.bin', new Uint8Array(buf));

  const groups = JSON.parse(text('data/mesh_metadata/basemesh_vertex_groups.json')) as Record<string, number[][]>;
  const names = Object.keys(groups).sort();
  const meta = {
    layout:
      'base.bin: "MHB1", u32 vertexCount, u32 faceCount, u32 uvCount, u32 bodyVertexCount, then f32 verts (x,y,z, MakeHuman space: Y up, decimetres), f32 uvs (u,v), u16 faceVerts (4 per face), u16 faceUvs (4 per face), u16 mirror[vertex], u8 side[vertex] (0 mid, 1 left, 2 right)',
    vertexCount: VERTEX_COUNT,
    faceCount: FACE_COUNT,
    bodyVertexCount: BODY_VERTEX_COUNT,
    faceGroups,
    // vertex groups as inclusive [start, end] index ranges, exactly as MPFB stores them
    vertexGroups: Object.fromEntries(names.map((n) => [n, groups[n]])),
  };
  emit('base.meta.json', JSON.stringify(meta) + '\n');
}

// ---------------------------------------------------------------- targets
let maxQuantErrorDm = 0;
let targetCount = 0;
/** One target file (`index dx dy dz` lines, `#` comments) -> targets/<rel>.bin.gz. */
function emitTarget(label: string, raw: string, rel: string): void {
  const idx: number[] = [];
  const d: number[] = [];
  for (const line of raw.split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#') || t.startsWith('"')) continue;
    const p = t.split(/\s+/);
    idx.push(Number(p[0]));
    d.push(Number(p[1]), Number(p[2]), Number(p[3]));
  }
  let max = 0;
  for (const v of d) max = Math.max(max, Math.abs(v));
  const scale = max > 0 ? Math.fround(max / 32767) : 1;
  const n = idx.length;
  const size = 12 + n * 2 + n * 6;
  const buf = new ArrayBuffer(size);
  const dv = new DataView(buf);
  new Uint8Array(buf, 0, 4).set(new TextEncoder().encode('MHT1'));
  dv.setUint32(4, n, true);
  dv.setFloat32(8, scale, true);
  const u16 = new Uint16Array(buf, 12, n);
  const i16 = new Int16Array(buf, 12 + n * 2, n * 3);
  for (let i = 0; i < n; i++) {
    if (idx[i] >= VERTEX_COUNT) throw new Error(`${label}: vertex index ${idx[i]} out of range`);
    u16[i] = idx[i];
  }
  for (let i = 0; i < d.length; i++) {
    const q = Math.round(d[i] / scale);
    i16[i] = q;
    maxQuantErrorDm = Math.max(maxQuantErrorDm, Math.abs(q * scale - d[i]));
  }
  emit(`targets/${rel}.bin.gz`, gzipDeterministic(new Uint8Array(buf)));
  targetCount++;
}

function buildTargets(): void {
  const names = Object.keys(files)
    .filter((n) => n.endsWith('.target.gz'))
    .sort();
  for (const name of names) {
    emitTarget(name, new TextDecoder().decode(gunzipSync(files[name])), name.slice('data/targets/'.length).replace(/\.target\.gz$/, ''));
  }
  emit('macro.json', need('data/targets/macrodetails/macro.json'));
  emit('target.json', need('data/targets/target.json'));
}

// ---------------------------------------------------------------- rig + weights
function buildRig(): void {
  emit('rig.game_engine.json', need('data/rigs/standard/rig.game_engine.json'));
  const w = JSON.parse(text('data/rigs/standard/weights.game_engine.json')).weights as Record<string, [number, number][]>;
  const bones = Object.keys(w).sort();
  const header = new TextEncoder().encode(JSON.stringify({ bones, counts: bones.map((b) => w[b].length) }));
  const headerPad = (4 - (header.length % 4)) % 4;
  let total = 8 + header.length + headerPad;
  for (const b of bones) total += w[b].length * 2 + ((4 - ((w[b].length * 2) % 4)) % 4) + w[b].length * 4;
  const buf = new ArrayBuffer(total);
  const dv = new DataView(buf);
  new Uint8Array(buf, 0, 4).set(new TextEncoder().encode('MHW1'));
  dv.setUint32(4, header.length, true);
  new Uint8Array(buf, 8, header.length).set(header);
  let o = 8 + header.length + headerPad;
  for (const b of bones) {
    const list = w[b];
    const verts = new Uint16Array(buf, o, list.length);
    list.forEach((e, i) => (verts[i] = e[0]));
    o += list.length * 2 + ((4 - ((list.length * 2) % 4)) % 4);
    const wts = new Float32Array(buf, o, list.length);
    list.forEach((e, i) => (wts[i] = e[1]));
    o += list.length * 4;
  }
  emit('weights.game_engine.bin', new Uint8Array(buf));
}

// ---------------------------------------------------------------- face units (Phase 6)
// The 52 ARKit face units of "Faceunits 01" (FaceService loads them by name, faceservice.py
// 504-543); every one must be listed as CC0 by the pack.
const faceSource = loadSources(here).find((s) => s.id === 'faceunits01')!;
async function buildFaceUnits(): Promise<void> {
  const zip = unzipSync(new Uint8Array(readFileSync(await fetchSource(faceSource, work))));
  const listing = JSON.parse(new TextDecoder().decode(zip['packs/faceunits01.json'])) as Record<string, { license: string }>;
  const names = Object.keys(zip).filter((n) => /^targets\/faceunits\/[A-Za-z]+\.target$/.test(n)).sort();
  if (names.length !== 52) throw new Error(`faceunits01: expected 52 face units, got ${names.length}`);
  for (const name of names) {
    const unit = name.slice('targets/faceunits/'.length, -'.target'.length);
    if (listing[unit]?.license !== 'CC0') throw new Error(`faceunits01: ${unit} is not listed as CC0`);
    emitTarget(name, new TextDecoder().decode(zip[name]), `faceunits/${unit}`);
  }
}

buildBase();
buildTargets();
await buildFaceUnits();
buildRig();

manifestFiles.sort((a, b) => (a.path < b.path ? -1 : 1));
const manifest = {
  schema: 1,
  generator: 'scripts/mh-pack/build.ts',
  source: { id: source.id, file: source.file, sha256: source.sha256 },
  faceUnits: { id: faceSource.id, file: faceSource.file, sha256: faceSource.sha256 },
  counts: { vertices: VERTEX_COUNT, faces: FACE_COUNT, targets: targetCount, files: manifestFiles.length },
  quantisation: { bits: 16, maxAbsErrorDecimetres: Number(maxQuantErrorDm.toPrecision(6)) },
  files: manifestFiles,
};
writeFileEnsured(join(out, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
console.log(
  `mh-pack: ${manifestFiles.length} files, ${targetCount} targets, max quantisation error ${(maxQuantErrorDm * 100).toFixed(4)} mm`,
);
