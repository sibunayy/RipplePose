/*
 * Install the runtime subset of a built MakeHuman pack into the app's static folder.
 * Usage: node scripts/mh-pack/install.ts <pack-dir> <out-dir>      (out-dir is normally public/mh)
 *
 * Writes what the browser engine loads (src/makehuman/packLoader.ts):
 *   base.bin.gz, weights.game_engine.bin.gz      (gzipped here; the worker inflates them)
 *   base.meta.json, rig.game_engine.json, target.json
 *   targets/**.bin.gz                            (already gzipped by build.ts)
 *   manifest.json   { schema, packId, files: {path: sha256}, precache: [...] }
 * `precache` lists the files the first visit needs: the base files plus the targets of MPFB's
 * default (neutral) body, which the PWA service worker also precaches with the app shell.
 *
 * Deterministic: the same pack always gives byte-identical output.
 * Part of RipplePose, GPL-3.0-or-later (see LICENSE).
 */
import { readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { calculateTargetStack, defaultMacroInfo } from '../../src/makehuman/macro.ts';
import { EXPRESSION_PRESETS, faceUnitTarget, type FaceUnit } from '../../src/makehuman/face.ts';
import { gzipDeterministic, sha256, writeFileEnsured } from './lib.ts';

const [packArg, outArg] = process.argv.slice(2);
if (!packArg || !outArg) {
  console.error('usage: node scripts/mh-pack/install.ts <pack-dir> <out-dir>');
  process.exit(2);
}
const pack = resolve(packArg);
const out = resolve(outArg);
rmSync(out, { recursive: true, force: true });

const files: Record<string, string> = {};
function put(path: string, data: Uint8Array): void {
  writeFileEnsured(join(out, path), data);
  files[path] = sha256(data);
}

put('base.bin.gz', gzipDeterministic(readFileSync(join(pack, 'base.bin'))));
put('weights.game_engine.bin.gz', gzipDeterministic(readFileSync(join(pack, 'weights.game_engine.bin'))));
for (const f of ['base.meta.json', 'rig.game_engine.json', 'target.json']) put(f, readFileSync(join(pack, f)));

function walk(dir: string): string[] {
  return readdirSync(dir)
    .sort()
    .flatMap((n) => {
      const p = join(dir, n);
      return statSync(p).isDirectory() ? walk(p) : [p];
    });
}
for (const p of walk(join(pack, 'targets'))) put(relative(pack, p).split('\\').join('/'), readFileSync(p));

const neutral = calculateTargetStack(defaultMacroInfo()).map(([name]) => `targets/${name}.bin.gz`);
for (const p of neutral) if (!files[p]) throw new Error(`neutral target ${p} missing from the pack`);
// the face units the expression presets use (small), so expressions work offline from the start
const faceUnits = [...new Set(Object.values(EXPRESSION_PRESETS).flatMap((e) => Object.keys(e)))].sort().map((u) => `targets/${faceUnitTarget(u as FaceUnit)}.bin.gz`);
for (const p of faceUnits) if (!files[p]) throw new Error(`face unit ${p} missing from the pack`);
const precache = ['base.bin.gz', 'weights.game_engine.bin.gz', 'base.meta.json', 'rig.game_engine.json', 'target.json', ...neutral, ...faceUnits];

const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)));
const packId = sha256(new TextEncoder().encode(JSON.stringify(sorted)));
writeFileEnsured(join(out, 'manifest.json'), JSON.stringify({ schema: 1, packId, files: sorted, precache }, null, 1) + '\n');

const firstLoad = precache.reduce((s, p) => s + statSync(join(out, p)).size, 0);
console.log(`mh-pack install: ${Object.keys(files).length} files -> ${out}; first load ${(firstLoad / 1024).toFixed(0)} KB (${precache.length} files)`);
