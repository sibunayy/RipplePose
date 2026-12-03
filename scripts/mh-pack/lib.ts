/*
 * RipplePose MakeHuman pack pipeline: shared helpers.
 * Part of RipplePose, GPL-3.0-or-later (see LICENSE). No MPFB code is ported here.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gzipSync } from 'node:zlib';

export interface Source {
  id: string;
  phase: number;
  file: string;
  url: string;
  sha256: string;
  licence: string;
}

export function loadSources(here: string): Source[] {
  return JSON.parse(readFileSync(join(here, 'sources.json'), 'utf8')).sources as Source[];
}

export function sha256(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

export function ensureDir(path: string): void {
  mkdirSync(path, { recursive: true });
}

export function writeFileEnsured(path: string, data: Uint8Array | string): void {
  ensureDir(dirname(path));
  writeFileSync(path, data);
}

/** Deterministic gzip: fixed level, and the header's OS byte pinned so Windows/Linux agree. */
export function gzipDeterministic(data: Uint8Array): Buffer {
  const out = gzipSync(data, { level: 9 });
  out[4] = out[5] = out[6] = out[7] = 0; // mtime
  out[9] = 3; // OS = Unix
  return out;
}

/** Download `source` into `<work>/download` (once) and verify its checksum. Returns the path. */
export async function fetchSource(source: Source, workDir: string): Promise<string> {
  const dir = join(workDir, 'download');
  ensureDir(dir);
  const path = join(dir, source.file);
  if (!existsSync(path) || sha256(readFileSync(path)) !== source.sha256) {
    process.stderr.write(`downloading ${source.id} …\n`);
    let lastError: unknown;
    for (let attempt = 1; attempt <= 4; attempt++) {
      try {
        const res = await fetch(source.url, { redirect: 'follow' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = new Uint8Array(await res.arrayBuffer());
        const got = sha256(buf);
        if (got !== source.sha256) throw new Error(`sha256 mismatch for ${source.id}: got ${got}`);
        const tmp = `${path}.part`;
        writeFileSync(tmp, buf);
        renameSync(tmp, path);
        lastError = undefined;
        break;
      } catch (err) {
        lastError = err;
        await new Promise((r) => setTimeout(r, 1000 * attempt));
      }
    }
    if (lastError) throw lastError;
  }
  const got = sha256(readFileSync(path));
  if (got !== source.sha256) throw new Error(`sha256 mismatch for ${source.id}: ${got}`);
  return path;
}
