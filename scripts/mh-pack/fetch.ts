/*
 * Download + verify the pinned inputs. Usage: node scripts/mh-pack/fetch.ts <work-dir> [maxPhase=1]
 * <work-dir> must be outside the repo. Part of RipplePose, GPL-3.0-or-later.
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchSource, loadSources } from './lib.ts';

const work = resolve(process.argv[2] ?? '');
if (!process.argv[2]) {
  console.error('usage: node scripts/mh-pack/fetch.ts <work-dir> [maxPhase]');
  process.exit(2);
}
const maxPhase = Number(process.argv[3] ?? 1);
const here = dirname(fileURLToPath(import.meta.url));
for (const s of loadSources(here).filter((x) => x.phase <= maxPhase)) {
  const path = await fetchSource(s, work);
  console.log(`ok ${s.id} ${path}`);
}
