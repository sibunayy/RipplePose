/*
 * Phase 3 golden sweep: every MakeHuman detail slider on its own, at -1 and +1 (simple sliders at
 * +1; 0 is the neutral body), against MPFB 2.0.18 (fixtures/sweep, made by
 * `GOLDEN_SWEEP=1 make_golden.py`). Each case stores only the vertices MPFB moved.
 * MPFB does not re-ground after a detail change; RipplePose stands the figure on the floor, so
 * MPFB's body is shifted by its lowest body vertex before comparing (same shape, same tolerance).
 * Needs a built pack (MH_PACK_DIR). Part of RipplePose, GPL-3.0-or-later.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { calculateTargetStack, type MacroInfo } from '../../src/makehuman/macro';
import { detailTargetStack, type Side, type TargetCatalogue } from '../../src/makehuman/modifiers';
import { parseBase, parseTarget, targetPath } from '../../src/makehuman/pack';
import { TargetEngine } from '../../src/makehuman/targets';
import { FIXTURE_DIR, TOLERANCE, VERTEX_COUNT, describeWorst, loadFixture, packDir, readManifest, worstVertexError } from './lib';

interface SweepCase {
  section: string;
  name: string;
  side: Side;
  value: number;
  count: number;
  lowestBodyY: number;
}

const dir = packDir();
const meta = JSON.parse(readFileSync(join(FIXTURE_DIR, 'sweep', 'sweep.json'), 'utf8')) as { cases: SweepCase[] };

describe('golden sweep fixtures', () => {
  it('cover every detail slider side at its MPFB ends', () => {
    const keys = new Set(meta.cases.map((c) => `${c.section}/${c.name}:${c.side}`));
    expect(meta.cases.length).toBe(592);
    expect(keys.size).toBeGreaterThanOrEqual(234);
    for (const c of meta.cases) expect(c.count, `${c.section}/${c.name}`).toBeGreaterThan(0);
  });
});

describe.skipIf(!dir)('every detail slider matches MPFB at its ends (needs MH_PACK_DIR)', () => {
  it('592 single-slider bodies within 0.1 mm', async () => {
    const manifest = readManifest();
    const neutralCase = manifest.cases.find((c) => c.name === 'neutral')!;
    const neutral = loadFixture(neutralCase, manifest.boneOrder.length).vertices;
    const blob = gunzipSync(readFileSync(join(FIXTURE_DIR, 'sweep', 'sweep.bin.gz')));
    const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
    const cat = JSON.parse(readFileSync(join(dir!, 'target.json'), 'utf8')) as TargetCatalogue;
    const raw = readFileSync(join(dir!, 'base.bin'));
    const engine = new TargetEngine(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), async (name) => {
      const b = gunzipSync(readFileSync(join(dir!, targetPath(name))));
      return parseTarget(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    });
    const macro = calculateTargetStack(neutralCase.macro as unknown as MacroInfo);
    const expected = new Float32Array(VERTEX_COUNT * 3);
    let offset = 0;
    let worstAll = 0;
    let worstName = '';
    for (const c of meta.cases) {
      expected.set(neutral);
      for (let k = 0; k < c.count; k++, offset += 16) {
        const i = view.getUint32(offset, true);
        expected[i * 3] = view.getFloat32(offset + 4, true);
        expected[i * 3 + 1] = view.getFloat32(offset + 8, true);
        expected[i * 3 + 2] = view.getFloat32(offset + 12, true);
      }
      for (let i = 1; i < expected.length; i += 3) expected[i]! -= c.lowestBodyY;
      await engine.apply(macro.concat(detailTargetStack(cat, [{ section: c.section, category: c.name, side: c.side, value: c.value }])));
      const worst = worstVertexError(engine.positions(), expected);
      const label = `${c.section}/${c.name}:${c.side} = ${c.value}`;
      if (worst.errorMm > worstAll) [worstAll, worstName] = [worst.errorMm, label];
      expect(worst.errorMm, describeWorst(label, worst)).toBeLessThanOrEqual(TOLERANCE.vertexMm);
    }
    expect(offset).toBe(blob.byteLength);
    if (process.env.GOLDEN_REPORT) console.log(`GOLDEN sweep worst ${worstAll.toFixed(4)} mm (${worstName})`);
  }, 120_000);
});
