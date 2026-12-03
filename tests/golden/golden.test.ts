/*
 * Golden tests: RipplePose's data and engine against fixtures made by MPFB itself.
 * Part of RipplePose, GPL-3.0-or-later.
 *
 * Phase 1 checks (a) the fixtures are intact and complete, (b) the comparison helper reports the worst
 * vertex correctly, and (c) when MH_PACK_DIR points at a built pack (npm run mh:build), that the packed
 * base mesh + targets reproduce MPFB's morphed body to within 0.1 mm for all 30 cases.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  TOLERANCE,
  VERTEX_COUNT,
  describeWorst,
  loadFixture,
  packDir,
  readFixtureBytes,
  readManifest,
  reconstructFromStack,
  worstVertexError,
} from './lib';

const manifest = readManifest();

describe('golden fixtures', () => {
  it('come from the pinned MPFB 2.0.18', () => {
    expect(manifest.mpfbVersion).toBe('2.0.18');
    expect(manifest.mpfbSha256).toBe('c075b3e9b94b8e5556a5f03f4653602d02ea306de08126e8f55ed6dee28a2dad');
    expect(manifest.vertexCount).toBe(VERTEX_COUNT);
    expect(manifest.boneOrder).toHaveLength(53);
  });

  it('cover 30 body settings and 6 detail-slider settings', () => {
    expect(manifest.cases).toHaveLength(36);
    expect(manifest.cases.filter((c) => c.name.startsWith('d-') && c.details?.length)).toHaveLength(6);
    const names = manifest.cases.map((c) => c.name);
    expect(names).toContain('neutral');
    for (const m of ['gender', 'age', 'muscle', 'weight', 'proportions', 'height', 'cupsize', 'firmness']) {
      expect(names).toContain(`${m}-0`);
      expect(names).toContain(`${m}-1`);
    }
    expect(names.filter((n) => n.startsWith('x-'))).toHaveLength(10);
    expect(names.filter((n) => n.startsWith('random-'))).toHaveLength(3);
  });

  it.each(manifest.cases.map((c) => [c.name, c] as const))('%s is intact and on the ground', (_n, c) => {
    const bytes = readFixtureBytes(c);
    expect(bytes.byteLength).toBe(c.bytes);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(c.sha256);
    const fx = loadFixture(c, manifest.boneOrder.length);
    expect(fx.vertices).toHaveLength(VERTEX_COUNT * 3);
    expect(fx.bones).toHaveLength(53 * 23);
    expect(fx.vertices.every(Number.isFinite)).toBe(true);
    // macro bodies are grounded by MPFB; detail changes are left where they land (see loadGroundedFixture)
    if (!c.details?.length) expect(Math.abs(c.lowestBodyY)).toBeLessThan(1e-5);
    else expect(Math.abs(c.lowestBodyY)).toBeLessThan(0.2); // d-body: longer upper legs sink the feet 10.5 cm
    // the figure stands between about 0.5 m (baby) and 2.5 m (tallest setting)
    let maxY = 0;
    for (let i = 0; i < 13380; i++) maxY = Math.max(maxY, fx.vertices[i * 3 + 1]);
    expect(maxY).toBeGreaterThan(0.5);
    expect(maxY).toBeLessThan(2.5);
  });
});

describe('worstVertexError', () => {
  it('reports the worst vertex with both values', () => {
    const a = new Float32Array([0, 0, 0, 1, 1, 1, 2, 2, 2]);
    const e = new Float32Array([0, 0, 0, 1, 1, 1.0005, 2, 2, 2]);
    const w = worstVertexError(a, e);
    expect(w.index).toBe(1);
    expect(w.errorMm).toBeCloseTo(0.5, 3);
    expect(describeWorst('case', w)).toContain('worst vertex 1');
    expect(w.expected[2]).toBeCloseTo(1.0005, 5);
  });
});

describe.skipIf(!packDir())('packed targets reproduce MPFB (needs MH_PACK_DIR)', () => {
  // detail cases need the modifier stack too: tests/golden/engine.test.ts covers them
  it.each(manifest.cases.filter((c) => !c.details?.length).map((c) => [c.name, c] as const))('%s within 0.1 mm', (_n, c) => {
    const fx = loadFixture(c, manifest.boneOrder.length);
    const got = reconstructFromStack(packDir()!, c.targetStack);
    const worst = worstVertexError(got, fx.vertices);
    expect(worst.errorMm, describeWorst(c.name, worst)).toBeLessThanOrEqual(TOLERANCE.vertexMm);
  });
});
