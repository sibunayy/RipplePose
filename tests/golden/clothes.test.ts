/*
 * Phase 4 golden tests: RipplePose's wardrobe (public/models/wardrobe, built from the .mhclo files
 * by scripts/mh-clothes) fitted by proxy.ts must match MPFB 2.0.18's own fit
 * (HumanService.add_mhclo_asset) on 10 bodies within 0.5 mm, hide the same body vertices, and get
 * the same bone weights. Fixtures: `GOLDEN_CLOTHES=<assets> make_golden.py`. Needs MH_PACK_DIR.
 * Part of RipplePose, GPL-3.0-or-later.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { calculateTargetStack, type MacroInfo } from '../../src/makehuman/macro';
import { parseBase, parseTarget, targetPath } from '../../src/makehuman/pack';
import { TargetEngine } from '../../src/makehuman/targets';
import { parseGarment, type Garment } from '../../src/makehuman/garment';
import { fitProxy, interpolateWeights } from '../../src/makehuman/proxy';
import { parseWeights } from '../../src/makehuman/mesh';
import { FIXTURE_DIR, TOLERANCE, packDir } from './lib';

interface ClothesMeta {
  bodies: { name: string; macro: Record<string, unknown>; file: string }[];
  items: { id: string; vertices: number; deleteVerts: number[]; weights: [string, number][][] }[];
}

const dir = packDir();
const WARDROBE = join(FIXTURE_DIR, '..', '..', '..', 'public', 'models', 'wardrobe');
const meta = JSON.parse(gunzipSync(readFileSync(join(FIXTURE_DIR, 'clothes', 'clothes.json.gz'))).toString('utf8')) as ClothesMeta;

function garment(id: string): Garment {
  const b = gunzipSync(readFileSync(join(WARDROBE, `${id}.bin.gz`)));
  return parseGarment(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}

describe('wardrobe files', () => {
  it('cover the items MPFB fitted, with the same vertex counts', () => {
    const manifest = JSON.parse(readFileSync(join(WARDROBE, 'wardrobe.json'), 'utf8')) as { items: { id: string; golden?: boolean }[] };
    expect(manifest.items.filter((i) => i.golden !== false).map((i) => i.id)).toEqual(meta.items.map((i) => i.id));
    // textured items add UV-seam copies after the obj's own vertices; those are not MPFB's
    for (const it of meta.items) expect(garment(it.id).header.baseVertexCount ?? garment(it.id).vertexCount, it.id).toBe(it.vertices);
  });

  it('hide the same body vertices as MPFB (update_delete_group + _conservative_mask)', () => {
    for (const it of meta.items) expect(Array.from(garment(it.id).deleteVerts), it.id).toEqual(it.deleteVerts);
  });
});

describe.skipIf(!dir)('wardrobe fits like MPFB (needs MH_PACK_DIR)', () => {
  it('every item on 10 bodies within 0.5 mm', async () => {
    const raw = readFileSync(join(dir!, 'base.bin'));
    const engine = new TargetEngine(parseBase(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), async (name) => {
      const b = gunzipSync(readFileSync(join(dir!, targetPath(name))));
      return parseTarget(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    });
    const items = meta.items.map((it) => garment(it.id));
    let worst = 0;
    let worstAt = '';
    for (const body of meta.bodies) {
      await engine.apply(calculateTargetStack(body.macro as unknown as MacroInfo));
      const pos = engine.positions();
      const expected = new Float32Array(gunzipSync(readFileSync(join(FIXTURE_DIR, 'clothes', body.file))).buffer.slice(0));
      let o = 0;
      for (const g of items) {
        const fitted = fitProxy(g, pos);
        let w = 0;
        let at = 0;
        const own = g.header.baseVertexCount ?? g.vertexCount;
        for (let i = 0; i < own; i++) {
          const d = Math.hypot(fitted[i * 3]! - expected[o + i * 3]!, fitted[i * 3 + 1]! - expected[o + i * 3 + 1]!, fitted[i * 3 + 2]! - expected[o + i * 3 + 2]!) * 1000;
          if (d > w) [w, at] = [d, i];
        }
        o += own * 3;
        const label = `${body.name} / ${g.header.id}: vertex ${at} off by ${w.toFixed(4)} mm`;
        if (w > worst) [worst, worstAt] = [w, label];
        expect(w, label).toBeLessThanOrEqual(TOLERANCE.garmentMm);
      }
      expect(o).toBe(expected.length);
    }
    if (process.env.GOLDEN_REPORT) console.log(`GOLDEN clothes worst ${worst.toFixed(4)} mm (${worstAt})`);
  }, 60_000);

  it('bone weights equal MPFB interpolate_weights', () => {
    const wr = readFileSync(join(dir!, 'weights.game_engine.bin'));
    const bw = parseWeights(wr.buffer.slice(wr.byteOffset, wr.byteOffset + wr.byteLength));
    let worst = 0;
    for (const it of meta.items) {
      const g = garment(it.id);
      const ours = interpolateWeights(g, bw.bones, bw.lists, 19158);
      it.weights.forEach((list, i) => {
        const mine = new Map([...ours[i]!].map(([b, w]) => [bw.bones[b]!, w]));
        expect([...mine.keys()].sort(), `${it.id} vertex ${i}`).toEqual(list.map(([n]) => n).sort());
        for (const [name, w] of list) worst = Math.max(worst, Math.abs(mine.get(name)! - w));
      });
    }
    expect(worst).toBeLessThan(1e-5);
    if (process.env.GOLDEN_REPORT) console.log(`GOLDEN clothes weights worst ${worst.toExponential(2)}`);
  });
});
