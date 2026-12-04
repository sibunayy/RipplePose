/*
 * Validate a built MakeHuman pack. Usage: node scripts/mh-pack/validate.ts <pack-dir>
 * Checks file hashes, counts, index ranges and structural invariants. Part of RipplePose,
 * GPL-3.0-or-later. Runs directly under Node >= 22 (type stripping): no TS-only runtime features.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';

const dir = resolve(process.argv[2] ?? '');
if (!process.argv[2]) {
  console.error('usage: node scripts/mh-pack/validate.ts <pack-dir>');
  process.exit(2);
}
const errors: string[] = [];
const check = (ok: boolean, msg: string): void => {
  if (!ok) errors.push(msg);
};
const read = (rel: string): Buffer => readFileSync(join(dir, rel));

const manifest = JSON.parse(read('manifest.json').toString('utf8'));
check(manifest.schema === 1, 'manifest schema must be 1');
check(
  manifest.source?.sha256 === 'c075b3e9b94b8e5556a5f03f4653602d02ea306de08126e8f55ed6dee28a2dad',
  'manifest must record the pinned MPFB 2.0.18 sha256',
);

// 1. every listed file exists with the recorded size and hash
for (const f of manifest.files as { path: string; bytes: number; sha256: string }[]) {
  const b = read(f.path);
  check(b.byteLength === f.bytes, `${f.path}: size ${b.byteLength} != ${f.bytes}`);
  check(createHash('sha256').update(b).digest('hex') === f.sha256, `${f.path}: sha256 mismatch`);
}

// 2. base mesh
const VERTS = 19158;
const FACES = 18486;
const base = read('base.bin');
check(base.toString('latin1', 0, 4) === 'MHB1', 'base.bin magic');
const bdv = new DataView(base.buffer, base.byteOffset, base.byteLength);
check(bdv.getUint32(4, true) === VERTS, 'base.bin vertex count');
check(bdv.getUint32(8, true) === FACES, 'base.bin face count');
const uvCount = bdv.getUint32(12, true);
check(bdv.getUint32(16, true) === 13380, 'base.bin body vertex count');
let o = 20;
const pos = new Float32Array(base.buffer.slice(base.byteOffset + o, base.byteOffset + o + VERTS * 12));
o += VERTS * 12 + uvCount * 8;
const fv = new Uint16Array(base.buffer.slice(base.byteOffset + o, base.byteOffset + o + FACES * 8));
o += FACES * 8 + FACES * 8;
const mirror = new Uint16Array(base.buffer.slice(base.byteOffset + o, base.byteOffset + o + VERTS * 2));
check(pos.every(Number.isFinite), 'base vertices must be finite');
check(fv.every((v) => v < VERTS), 'base face vertex index out of range');
let minY = Infinity;
let maxY = -Infinity;
for (let i = 0; i < VERTS; i++) {
  minY = Math.min(minY, pos[i * 3 + 1]);
  maxY = Math.max(maxY, pos[i * 3 + 1]);
}
check(maxY - minY > 15 && maxY - minY < 30, `base mesh height ${maxY - minY} dm looks wrong (expect about 19)`);
let involution = true;
for (let i = 0; i < VERTS; i++) if (mirror[mirror[i]] !== i) involution = false;
check(involution, 'mirror table must map each vertex back to itself');

const meta = JSON.parse(read('base.meta.json').toString('utf8'));
const groups = Object.keys(meta.vertexGroups);
check(groups.length === 144, `expected 144 vertex groups, got ${groups.length}`);
check(groups.filter((g) => g.startsWith('joint-')).length === 125, 'expected 125 joint-* groups');
for (const g of groups)
  for (const [a, b] of meta.vertexGroups[g] as number[][]) check(a >= 0 && b < VERTS && a <= b, `group ${g}: bad range ${a}-${b}`);
const bodyFaces = meta.faceGroups.find((g: { name: string }) => g.name === 'body');
check(!!bodyFaces, 'face group "body" missing');
if (bodyFaces) {
  for (let f = bodyFaces.start; f < bodyFaces.start + bodyFaces.count; f++)
    for (let k = 0; k < 4; k++) check(fv[f * 4 + k] < 13380, `body face ${f} uses a helper vertex`);
}

// 3. targets: counts per family, index ranges
const targetFiles = (manifest.files as { path: string }[]).filter((f) => f.path.startsWith('targets/'));
const count = (prefix: string, re = /./): number => targetFiles.filter((f) => f.path.startsWith(prefix) && re.test(f.path)).length;
check(targetFiles.length === 1258 + 52, `expected 1258 MPFB targets + 52 face units, got ${targetFiles.length}`);
check(count('targets/faceunits/') === 52, 'face units (Faceunits 01) must be 52');
check(count('targets/macrodetails/height/') === 144, 'macro height targets must be 144');
check(count('targets/macrodetails/proportions/') === 108, 'macro proportions targets must be 108');
check(count('targets/breast/') === 228, 'breast folder must hold 228 targets');
check(count('targets/breast/', /\/female-/) === 216, 'breast macro targets (female-*) must be 216 (3^5 minus 27 average-cup+firmness)');
check(count('targets/macrodetails/', /^targets\/macrodetails\/[^/]+\.bin\.gz$/) === 96, 'macro core targets must be 96');
check(count('targets/', /\/measure-/) === 40, 'measure targets must be 40');
check(count('targets/expression/units/') === 102, 'expression unit targets must be 102 (34 x 3 races)');
let maxCount = 0;
for (const f of targetFiles) {
  const b = gunzipSync(read(f.path));
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  check(b.toString('latin1', 0, 4) === 'MHT1', `${f.path}: magic`);
  const n = dv.getUint32(4, true);
  const scale = dv.getFloat32(8, true);
  check(Number.isFinite(scale) && scale > 0, `${f.path}: scale`);
  check(b.byteLength === 12 + n * 8, `${f.path}: length ${b.byteLength} != ${12 + n * 8}`);
  maxCount = Math.max(maxCount, n);
  for (let i = 0; i < n; i++) if (dv.getUint16(12 + i * 2, true) >= VERTS) { errors.push(`${f.path}: vertex index out of range`); break; }
}

// 4. rig + weights
const rig = JSON.parse(read('rig.game_engine.json').toString('utf8'));
const boneNames = Object.keys(rig).sort();
check(boneNames.length === 53, `expected 53 bones, got ${boneNames.length}`);
const w = read('weights.game_engine.bin');
check(w.toString('latin1', 0, 4) === 'MHW1', 'weights magic');
const wdv = new DataView(w.buffer, w.byteOffset, w.byteLength);
const header = JSON.parse(w.toString('utf8', 8, 8 + wdv.getUint32(4, true)));
check(JSON.stringify(header.bones) === JSON.stringify(boneNames), 'weights bones must equal the rig bones');
let wo = 8 + wdv.getUint32(4, true);
wo += (4 - (wo % 4)) % 4;
const sums = new Float32Array(VERTS);
for (const c of header.counts as number[]) {
  const verts = new Uint16Array(w.buffer.slice(w.byteOffset + wo, w.byteOffset + wo + c * 2));
  wo += c * 2 + ((4 - ((c * 2) % 4)) % 4);
  const wts = new Float32Array(w.buffer.slice(w.byteOffset + wo, w.byteOffset + wo + c * 4));
  wo += c * 4;
  verts.forEach((v, i) => {
    check(v < VERTS, 'weight vertex out of range');
    sums[v] += wts[i];
  });
}
check(wo === w.byteLength, 'weights file has trailing bytes');
let off = 0;
for (let i = 0; i < VERTS; i++) if (Math.abs(sums[i] - 1) > 1e-3) off++;
check(off === 0, `${off} vertices whose skin weights do not sum to 1`);

if (errors.length) {
  console.error(`mh-pack INVALID (${errors.length} problems):\n  ` + errors.slice(0, 30).join('\n  '));
  process.exit(1);
}
console.log(`mh-pack OK: ${manifest.files.length} files, ${targetFiles.length} targets (largest ${maxCount} deltas), ${groups.length} groups, ${boneNames.length} bones`);
