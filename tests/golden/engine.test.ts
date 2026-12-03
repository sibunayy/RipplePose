/*
 * Golden tests for the Phase 2 engine: sliders -> macro.ts stack -> targets.ts mesh, against MPFB.
 * Needs a built pack (MH_PACK_DIR). Part of RipplePose, GPL-3.0-or-later.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { calculateTargetStack, type MacroInfo } from '../../src/makehuman/macro';
import { parseBase, parseTarget, targetPath } from '../../src/makehuman/pack';
import { TargetEngine } from '../../src/makehuman/targets';
import { TOLERANCE, describeWorst, loadFixture, packDir, readManifest, worstVertexError } from './lib';

const manifest = readManifest();
const dir = packDir();

function makeEngine(opts = {}) {
  const raw = readFileSync(join(dir!, 'base.bin'));
  const base = parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  return new TargetEngine(
    base,
    async (name) => {
      const b = gunzipSync(readFileSync(join(dir!, targetPath(name))));
      return parseTarget(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    },
    opts,
  );
}

describe.skipIf(!dir)('engine (macro.ts + targets.ts) reproduces MPFB (needs MH_PACK_DIR)', () => {
  it.each(manifest.cases.map((c) => [c.name, c] as const))('%s within 0.1 mm', async (_n, c) => {
    const engine = makeEngine();
    await engine.apply(calculateTargetStack(c.macro as unknown as MacroInfo));
    const fx = loadFixture(c, manifest.boneOrder.length);
    const worst = worstVertexError(engine.positions(), fx.vertices);
    expect(worst.errorMm, describeWorst(c.name, worst)).toBeLessThanOrEqual(TOLERANCE.vertexMm);
  });

  it('incremental updates through every case land on the same body as a fresh build', async () => {
    const engine = makeEngine({ rebuildEvery: 1000, cacheBytes: 1 }); // tiny cache: evicts constantly
    for (const c of manifest.cases) await engine.apply(calculateTargetStack(c.macro as unknown as MacroInfo));
    const last = manifest.cases[manifest.cases.length - 1]!;
    const fx = loadFixture(last, manifest.boneOrder.length);
    const worst = worstVertexError(engine.positions(), fx.vertices);
    expect(worst.errorMm, describeWorst('incremental', worst)).toBeLessThanOrEqual(TOLERANCE.vertexMm);
  });
});
