/*
 * Download, verify (sha256) and unpack the MakeHuman asset packs the wardrobe is built from.
 * Usage: node scripts/mh-clothes/fetch.ts <work-dir>   (outside the repo) -> <work-dir>/assets/<pack>/
 * Part of RipplePose, GPL-3.0-or-later (see LICENSE).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import { ensureDir, fetchSource } from '../mh-pack/lib.ts';

if (!process.argv[2]) {
  console.error('usage: node scripts/mh-clothes/fetch.ts <work-dir>');
  process.exit(2);
}
const work = resolve(process.argv[2]);
const here = dirname(fileURLToPath(import.meta.url));
const { packs } = JSON.parse(readFileSync(join(here, 'wardrobe.json'), 'utf8')) as {
  packs: Record<string, { url: string; sha256: string; label: string; licence?: string }>;
};
for (const [id, p] of Object.entries(packs)) {
  const zip = await fetchSource({ id, phase: 4, file: `${id}.zip`, url: p.url, sha256: p.sha256, licence: p.licence ?? 'CC0' }, work);
  const dest = join(work, 'assets', id);
  const marker = join(dest, '.sha256');
  if (existsSync(marker) && readFileSync(marker, 'utf8') === p.sha256) {
    console.log(`ok ${id} ${dest}`);
    continue;
  }
  const files = unzipSync(new Uint8Array(readFileSync(zip)));
  for (const [name, data] of Object.entries(files)) {
    if (name.endsWith('/')) continue;
    const out = normalize(join(dest, name));
    if (!out.startsWith(dest + '/')) throw new Error(`${id}: unsafe path ${name}`);
    ensureDir(dirname(out));
    writeFileSync(out, data);
  }
  writeFileSync(marker, p.sha256);
  console.log(`ok ${id} ${dest} (${Object.keys(files).length} files)`);
}
