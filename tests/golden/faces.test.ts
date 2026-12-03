/*
 * Phase 6 golden test: expressions. MPFB's own FaceService.set_expression with the Faceunits 01
 * targets (fixtures: `GOLDEN_FACES=<faceunits01.zip> make_golden.py`, tests/golden/fixtures/faces)
 * against the RipplePose engine for the same body and expression, at 5 settings: the 4 presets on
 * the neutral body and a half smile on another body. Every one of the 19,158 vertices within
 * `TOLERANCE.vertexMm` (0.1 mm). The expression must also leave the skeleton alone (MPFB adds it
 * as shape keys after the rig is fitted). Needs MH_PACK_DIR.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { EngineCore } from '../../src/makehuman/engineCore';
import { EXPRESSION_PRESETS, aggregateExpressions, expressionFor, type ExpressionPreset } from '../../src/makehuman/face';
import type { MacroInfo } from '../../src/makehuman/macro';
import { MH_PACK_DIR, makeCore } from '../helpers/mhEngine';
import { FIXTURE_DIR, TOLERANCE } from './lib';

interface FaceCase {
  name: string;
  macro: MacroInfo;
  preset: ExpressionPreset;
  amount: number;
  expression: Record<string, number>;
  file: string;
}
const DIR = join(FIXTURE_DIR, 'faces');
const meta = JSON.parse(readFileSync(join(DIR, 'faces.json'), 'utf8')) as { cases: FaceCase[] };

describe('expressions (face.ts)', () => {
  it('sums and clamps like aggregate_expression_stack', () => {
    expect(aggregateExpressions([{ expression: { jawOpen: 0.7, notAUnit: 1 }, weight: 1 }, { expression: { jawOpen: 0.6, mouthClose: -1 }, weight: 1 }])).toEqual({ jawOpen: 1 });
    expect(aggregateExpressions([{ expression: { jawOpen: 0.5 }, weight: 0.5 }])).toEqual({ jawOpen: 0.25 });
    expect(expressionFor('neutral', 1)).toEqual({});
    expect(expressionFor('smile', 0)).toEqual({});
  });

  it('the fixtures were made from the presets the app ships', () => {
    expect(meta.cases).toHaveLength(5);
    for (const c of meta.cases) {
      expect(EXPRESSION_PRESETS[c.preset], c.name).toBeDefined();
      const ours = expressionFor(c.preset, c.amount);
      expect(Object.keys(ours).sort(), c.name).toEqual(Object.keys(c.expression).sort());
      for (const [k, v] of Object.entries(c.expression)) expect(ours[k as keyof typeof ours], `${c.name} ${k}`).toBeCloseTo(v, 6);
    }
  });
});

describe.skipIf(!MH_PACK_DIR)('expressions match MPFB (needs MH_PACK_DIR)', () => {
  let core: EngineCore;
  it.each(meta.cases.map((c) => [c.name, c] as const))('%s: every vertex within 0.1 mm of MPFB', async (_n, c) => {
    core ??= makeCore(MH_PACK_DIR!);
    const raw = gunzipSync(readFileSync(join(DIR, c.file)));
    const want = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
    const plain = await core.compute({ macro: c.macro, details: [] });
    const r = await core.compute({ macro: c.macro, details: [], expression: expressionFor(c.preset, c.amount) });
    let worst = 0;
    let worstAt = -1;
    let moved = 0;
    for (let i = 0; i < want.length; i += 3) {
      const d = Math.hypot(r.mhPositions[i]! - want[i]!, r.mhPositions[i + 1]! - want[i + 1]!, r.mhPositions[i + 2]! - want[i + 2]!) * 1000;
      if (d > worst) [worst, worstAt] = [d, i / 3];
      moved = Math.max(moved, Math.hypot(r.mhPositions[i]! - plain.mhPositions[i]!, r.mhPositions[i + 1]! - plain.mhPositions[i + 1]!, r.mhPositions[i + 2]! - plain.mhPositions[i + 2]!) * 1000);
    }
    if (process.env.GOLDEN_REPORT) console.log(`GOLDEN face ${c.name}: worst ${worst.toFixed(4)} mm (vertex ${worstAt}); the expression moves the face up to ${moved.toFixed(1)} mm`);
    expect(moved).toBeGreaterThan(2); // the expression really changes the face
    expect(worst, `vertex ${worstAt}`).toBeLessThanOrEqual(TOLERANCE.vertexMm);
    // the skeleton is the body's, untouched by the face
    expect(Array.from(r.heads)).toEqual(Array.from(plain.heads));
    expect(Array.from(r.matrices)).toEqual(Array.from(plain.matrices));
  });

  it('a face in use preloads every preset face unit (switching expression never waits)', async () => {
    const c = makeCore(MH_PACK_DIR!);
    const macro = meta.cases[0]!.macro;
    await c.compute({ macro, details: [] });
    const before = c.stats().cachedTargets;
    c.prefetchNeighbours({ macro, details: [] });
    await new Promise((r) => setTimeout(r, 200));
    const noFace = c.stats().cachedTargets;
    c.prefetchNeighbours({ macro, details: [], expression: expressionFor('smile', 1) });
    await expect.poll(() => c.stats().cachedTargets).toBeGreaterThanOrEqual(noFace + 24 - Object.keys(expressionFor('smile', 1)).length);
    expect(noFace).toBeGreaterThanOrEqual(before);
  });
});
