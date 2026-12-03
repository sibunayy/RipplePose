/*
 * Golden tests for the Phase 2 engine: sliders -> macro.ts stack -> targets.ts mesh, against MPFB.
 * Needs a built pack (MH_PACK_DIR). Part of RipplePose, GPL-3.0-or-later.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { calculateTargetStack, type MacroInfo, type TargetStack } from '../../src/makehuman/macro';
import { detailTargetStack, type TargetCatalogue } from '../../src/makehuman/modifiers';
import { parseBase, parseTarget, targetPath } from '../../src/makehuman/pack';
import { TargetEngine } from '../../src/makehuman/targets';
import { RigFitter } from '../../src/makehuman/joints';
import { TOLERANCE, describeWorst, loadGroundedFixture as loadFixture, packDir, readManifest, worstVertexError, type GoldenCase } from './lib';

const manifest = readManifest();
const dir = packDir();

/** Macro stack + the detail sliders' targets (modifiers.ts), like EngineCore.stackFor. */
function stackOf(c: GoldenCase): TargetStack {
  const stack = calculateTargetStack(c.macro as unknown as MacroInfo);
  if (!c.details?.length) return stack;
  const cat = JSON.parse(readFileSync(join(dir!, 'target.json'), 'utf8')) as TargetCatalogue;
  return stack.concat(detailTargetStack(cat, c.details.map(([section, category, side, value]) => ({ section, category, side, value }))));
}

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
    await engine.apply(stackOf(c));
    const fx = loadFixture(c, manifest.boneOrder.length);
    const worst = worstVertexError(engine.positions(), fx.vertices);
    if (process.env.GOLDEN_REPORT) console.log(`GOLDEN ${c.name} vertex ${worst.errorMm.toFixed(4)} mm`);
    expect(worst.errorMm, describeWorst(c.name, worst)).toBeLessThanOrEqual(TOLERANCE.vertexMm);
  });

  it('incremental updates through every case land on the same body as a fresh build', async () => {
    const engine = makeEngine({ rebuildEvery: 1000, cacheBytes: 1 }); // tiny cache: evicts constantly
    for (const c of manifest.cases) await engine.apply(stackOf(c));
    const last = manifest.cases[manifest.cases.length - 1]!;
    const fx = loadFixture(last, manifest.boneOrder.length);
    const worst = worstVertexError(engine.positions(), fx.vertices);
    expect(worst.errorMm, describeWorst('incremental', worst)).toBeLessThanOrEqual(TOLERANCE.vertexMm);
  });
});

describe.skipIf(!dir)('joints.ts fits the game_engine rig like MPFB (needs MH_PACK_DIR)', () => {
  it.each(manifest.cases.map((c) => [c.name, c] as const))('%s: joints within 0.5 mm, rolls within 0.5°', async (_n, c) => {
    const rig = JSON.parse(readFileSync(join(dir!, 'rig.game_engine.json'), 'utf8'));
    const meta = JSON.parse(readFileSync(join(dir!, 'base.meta.json'), 'utf8'));
    const fitter = new RigFitter(rig, meta.vertexGroups);
    const engine = makeEngine();
    await engine.apply(stackOf(c));
    const bones = new Map(fitter.fit(engine.positions()).map((b) => [b.name, b]));
    const fx = loadFixture(c, manifest.boneOrder.length);
    let worstMm = 0;
    let worstDeg = 0;
    let worstAt = '';
    manifest.boneOrder.forEach((name, i) => {
      const f = fx.bones.subarray(i * 23, i * 23 + 23);
      const b = bones.get(name)!;
      const mm = Math.max(
        Math.hypot(b.head[0] - f[0]!, b.head[1] - f[1]!, b.head[2] - f[2]!),
        Math.hypot(b.tail[0] - f[3]!, b.tail[1] - f[4]!, b.tail[2] - f[5]!),
      ) * 1000;
      // angle between the two rest rotations: acos((trace(A^T B) - 1) / 2)
      let tr = 0;
      for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) tr += b.matrix[r * 4 + k]! * f[7 + r * 4 + k]!;
      const deg = (Math.acos(Math.min(1, Math.max(-1, (tr - 1) / 2))) * 180) / Math.PI;
      const rollDeg = (Math.abs(b.roll - f[6]!) * 180) / Math.PI;
      if (mm > worstMm) worstMm = mm;
      if (Math.max(deg, rollDeg) > worstDeg) {
        worstDeg = Math.max(deg, rollDeg);
        worstAt = name;
      }
    });
    if (process.env.GOLDEN_REPORT) console.log(`GOLDEN ${c.name} joint ${worstMm.toFixed(4)} mm, rotation ${worstDeg.toFixed(4)} deg (${worstAt})`);
    expect(worstMm).toBeLessThanOrEqual(TOLERANCE.jointMm);
    expect(worstDeg, `worst bone ${worstAt}`).toBeLessThanOrEqual(TOLERANCE.rollDeg);
  });
});
