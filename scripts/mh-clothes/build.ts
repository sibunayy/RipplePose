/*
 * Builds RipplePose's wardrobe from MakeHuman's CC0 asset packs:
 *
 *   node scripts/mh-clothes/fetch.ts <work-dir>                       # pinned packs -> <work-dir>/assets
 *   node scripts/mh-clothes/build.ts <work-dir>/assets <mh-pack-dir> public/models/wardrobe
 *
 * For each item of wardrobe.json it reads the .mhclo and its .obj and writes <id>.bin.gz:
 * the fitting data MPFB uses (`fit_clothes_to_human`), the body vertices the item hides
 * (`update_delete_group` + `_conservative_mask`), its triangles and its bone weights
 * (`interpolate_weights`, top 4 per vertex renormalised for rendering, like the body).
 * The app fits each item to the live body at runtime (src/makehuman/proxy.ts).
 *
 * Licence gate: an item is used only if its pack's own json says CC0 and the .mhclo's licence
 * line (if any) says CC0 too. Output is byte-identical between runs.
 * Part of RipplePose, GPL-3.0-or-later (see LICENSE).
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { parseMhclo, parseObj } from '../../src/makehuman/mhclo.ts';
import { deleteVertices, fitProxy, interpolateWeights, proxyFitFromMhclo } from '../../src/makehuman/proxy.ts';
import { gzipDeterministic, sha256, writeFileEnsured } from '../mh-pack/lib.ts';

const here = dirname(fileURLToPath(import.meta.url));
const [assetsArg, packArg, outArg] = process.argv.slice(2);
if (!assetsArg || !packArg || !outArg) {
  console.error('usage: node scripts/mh-clothes/build.ts <assets-dir> <mh-pack-dir> <out-dir>');
  process.exit(2);
}
const assets = resolve(assetsArg);
const packDir = resolve(packArg);
const outDir = resolve(outArg);

interface Item {
  id: string;
  slot: string;
  label: string;
  pack: string;
  mhclo: string;
  /** drop connected parts lying wholly below this height (metres, neutral body): the suit's trousers */
  dropBelowY?: number;
}
const wardrobe = JSON.parse(readFileSync(join(here, 'wardrobe.json'), 'utf8')) as {
  packs: Record<string, { url: string; sha256: string; label: string }>;
  items: Item[];
};

// ---- base mesh (hm08) and the game_engine weights from the MakeHuman pack
const baseRaw = readFileSync(join(packDir, existsSync(join(packDir, 'base.bin')) ? 'base.bin' : 'base.bin.gz'));
const baseBuf = baseRaw[0] === 0x1f ? gunzipSync(baseRaw) : baseRaw;
const bdv = new DataView(baseBuf.buffer, baseBuf.byteOffset, baseBuf.byteLength);
const vertexCount = bdv.getUint32(4, true);
const faceCount = bdv.getUint32(8, true);
const uvCount = bdv.getUint32(12, true);
const bodyVertexCount = bdv.getUint32(16, true);
const baseVerts = new Float32Array(baseBuf.buffer.slice(baseBuf.byteOffset + 20, baseBuf.byteOffset + 20 + vertexCount * 12));
const faceOff = 20 + vertexCount * 12 + uvCount * 8;
const faceVerts = new Uint16Array(baseBuf.buffer.slice(baseBuf.byteOffset + faceOff, baseBuf.byteOffset + faceOff + faceCount * 8));

const wRaw = readFileSync(join(packDir, existsSync(join(packDir, 'weights.game_engine.bin')) ? 'weights.game_engine.bin' : 'weights.game_engine.bin.gz'));
const wBuf = wRaw[0] === 0x1f ? gunzipSync(wRaw) : wRaw;
const wab = wBuf.buffer.slice(wBuf.byteOffset, wBuf.byteOffset + wBuf.byteLength);
const wdv = new DataView(wab);
const headerLen = wdv.getUint32(4, true);
const wHeader = JSON.parse(new TextDecoder().decode(new Uint8Array(wab, 8, headerLen))) as { bones: string[]; counts: number[] };
let wo = 8 + headerLen + ((4 - (headerLen % 4)) % 4);
const bodyWeights = wHeader.counts.map((n) => {
  const verts = new Uint16Array(wab, wo, n);
  wo += n * 2 + ((4 - ((n * 2) % 4)) % 4);
  const weights = new Float32Array(wab, wo, n);
  wo += n * 4;
  return { verts, weights };
});

// neutral-ish rest body for the dropBelowY filter only: base mesh in metres, feet on the ground
let lowest = Infinity;
for (let i = 0; i < bodyVertexCount; i++) lowest = Math.min(lowest, baseVerts[i * 3 + 1]!);
const restBody = baseVerts.map((v, i) => (i % 3 === 1 ? (v - lowest) * 0.1 : v * 0.1));

function licenceOk(item: Item, text: string): void {
  const packJson = join(assets, item.pack, 'packs');
  const files = existsSync(packJson) ? readdirSync(packJson).filter((f) => f.endsWith('.json')) : [];
  const key = item.mhclo.split('/').slice(-2, -1)[0]!;
  let packLicence: string | undefined;
  for (const f of files) {
    const j = JSON.parse(readFileSync(join(packJson, f), 'utf8')) as Record<string, { license?: string }>;
    if (j[key]) packLicence = j[key]!.license;
  }
  if (packLicence !== undefined && packLicence !== 'CC0') throw new Error(`${item.id}: pack says ${packLicence}`);
  if (packLicence === undefined && item.pack !== 'makehuman_system_assets') throw new Error(`${item.id}: not listed in its pack json`);
  const line = text.split('\n').find((l) => /^#\s*licen[cs]e/i.test(l));
  if (line && !/cc[-_ ]?0/i.test(line)) throw new Error(`${item.id}: file says "${line.trim()}"`);
}

const align = (n: number) => (4 - (n % 4)) % 4;

const manifest: { version: 1; items: Record<string, unknown>[] } = { version: 1, items: [] };
for (const item of wardrobe.items) {
  const path = join(assets, item.pack, item.mhclo);
  const text = readFileSync(path, 'utf8').replace(/\r/g, '');
  licenceOk(item, text);
  const m = parseMhclo(text);
  if (!m.objFile) throw new Error(`${item.id}: no obj_file`);
  const obj = parseObj(readFileSync(join(dirname(path), m.objFile), 'utf8').replace(/\r/g, ''));
  const n = obj.vertices.length / 3;
  if (m.verts.length !== n) throw new Error(`${item.id}: ${m.verts.length} fitting rows for ${n} vertices`);
  const scale = m.xScale && m.yScale && m.zScale ? [m.xScale, m.yScale, m.zScale] : null;
  const fit = proxyFitFromMhclo(m.verts, scale);
  for (const r of fit.refs) if (r >= vertexCount) throw new Error(`${item.id}: refers to body vertex ${r}`);

  // triangles (polygons fanned like the body's quads: (a, b, c) + (a, c, d))
  let polys = obj.polygons;
  if (item.dropBelowY !== undefined) {
    const rest = fitProxy(fit, restBody);
    const parent = Array.from({ length: n }, (_, i) => i);
    const find = (a: number): number => (parent[a] === a ? a : (parent[a] = find(parent[a]!)));
    for (const p of polys) for (let k = 1; k < p.length; k++) parent[find(p[k]!)] = find(p[0]!);
    const top = new Map<number, number>();
    for (let i = 0; i < n; i++) top.set(find(i), Math.max(top.get(find(i)) ?? -Infinity, rest[i * 3 + 1]!));
    polys = polys.filter((p) => top.get(find(p[0]!))! >= item.dropBelowY!);
  }
  const tris: number[] = [];
  for (const p of polys) for (let k = 1; k + 1 < p.length; k++) tris.push(p[0]!, p[k]!, p[k + 1]!);

  const deleted = m.delete ? deleteVertices(m.delverts, faceVerts, vertexCount) : [];

  // bone weights: MPFB's interpolation, then the 4 largest renormalised (as the body, mesh.ts)
  const inter = interpolateWeights(fit, wHeader.bones, bodyWeights, vertexCount);
  const used = new Set<number>();
  const top4 = inter.map((mp) => {
    const best = [...mp].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 4);
    for (const [b] of best) used.add(b);
    return best;
  });
  const boneIds = [...used].sort((a, b) => a - b);
  const local = new Map(boneIds.map((b, i) => [b, i]));
  const skinIdx = new Uint8Array(n * 4);
  const skinW = new Float32Array(n * 4);
  top4.forEach((best, i) => {
    const sum = best.reduce((s, [, w]) => s + w, 0);
    best.forEach(([b, w], k) => {
      skinIdx[i * 4 + k] = local.get(b)!;
      skinW[i * 4 + k] = sum > 0 ? w / sum : 0;
    });
  });

  const header = {
    id: item.id,
    slot: item.slot,
    label: item.label,
    vertexCount: n,
    triangleCount: tris.length / 3,
    deleteCount: deleted.length,
    scale,
    zDepth: m.zDepth,
    bones: boneIds.map((b) => wHeader.bones[b]),
    source: `${wardrobe.packs[item.pack]!.label}: ${item.mhclo.split('/').slice(-1)[0]}`,
  };
  const hb = new TextEncoder().encode(JSON.stringify(header));
  const parts: Uint8Array[] = [];
  const push = (a: ArrayBufferView) => {
    parts.push(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
    if (align(a.byteLength)) parts.push(new Uint8Array(align(a.byteLength)));
  };
  const head = new Uint8Array(8);
  head.set(new TextEncoder().encode('MHG1'));
  new DataView(head.buffer).setUint32(4, hb.length, true);
  parts.push(head);
  push(hb);
  push(Uint16Array.from(fit.refs));
  push(fit.weights);
  push(fit.offsets);
  push(Uint16Array.from(tris));
  push(Uint16Array.from(deleted));
  push(skinIdx);
  push(skinW);
  const total = parts.reduce((s, p) => s + p.length, 0);
  const raw = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    raw.set(p, o);
    o += p.length;
  }
  const gz = gzipDeterministic(raw);
  writeFileEnsured(join(outDir, `${item.id}.bin.gz`), gz);
  manifest.items.push({ id: item.id, slot: item.slot, label: item.label, file: `${item.id}.bin.gz`, bytes: gz.length, sha256: sha256(gz), vertices: n, triangles: tris.length / 3 });
  console.log(item.id, n, 'verts', tris.length / 3, 'tris', deleted.length, 'hidden', gz.length, 'bytes');
}
writeFileEnsured(join(outDir, 'wardrobe.json'), JSON.stringify(manifest, null, 1) + '\n');
