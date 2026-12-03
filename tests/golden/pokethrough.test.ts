/*
 * Phase 4: how far posing pushes garments into the skin, in 20 library poses × 5 outfits. Each
 * garment is fitted and skinned exactly as in the app (mhWardrobe.fittedGarment); every garment
 * vertex over visible skin is paired (at rest) with its nearest skin vertex, and after posing its
 * distance along that vertex's normal is compared with the rest distance.
 *
 * This is a measurement, printed with GOLDEN_REPORT=1 (see docs/makehuman-port.md §13): the
 * number also counts garment that slides along bending skin, so it is not a pass/fail for visible
 * poke-through. The acceptance check is the rendered pose sheet (tests/e2e/makehuman-wardrobe.spec.ts,
 * WARDROBE_SHOTS). The test fails only if the measurement stops covering the garments or the
 * worst sink grows past BUDGET_MM (today ≈ 81 mm: the legs through the tiered skirt in a slide tackle).
 * Needs MH_PACK_DIR.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import { applyBody } from '../../src/character/applyBody';
import { MANNEQUIN_RIG, createMannequinInstance, toBodyShape } from '../../src/character/mannequinAsset';
import { fittedGarment, type WardrobeSlot } from '../../src/character/mhWardrobe';
import { DEFAULT_BODY } from '../../src/doc/defaults';
import { bodyShapeKey } from '../../src/makehuman/body';
import type { MhEngine } from '../../src/makehuman/client';
import { parseGarment, type Garment } from '../../src/makehuman/garment';
import { BODY_POSES } from '../../src/poses';
import { MH_PACK_DIR, makeNodeEngine } from '../helpers/mhEngine';

const POKE_MM = 5;
const BUDGET_MM = 90;
const OUTFITS: [WardrobeSlot, string][][] = [
  [['top', 'tee'], ['bottom', 'pants'], ['shoes', 'sneakers']],
  [['top', 'sweater'], ['bottom', 'shorts'], ['shoes', 'boots']],
  [['top', 'jacket'], ['bottom', 'skirt'], ['shoes', 'dress-shoes']],
  [['top', 'polo'], ['bottom', 'cargo'], ['shoes', 'flats']],
  [['top', 'tank'], ['bottom', 'tiered-skirt']],
];

/** 20 library poses, spread over the categories (every 3rd of each, up to 20). */
function pickPoses() {
  const byCat = new Map<string, typeof BODY_POSES>();
  for (const p of BODY_POSES) if (!p.handOnly) byCat.set(p.category, [...(byCat.get(p.category) ?? []), p]);
  const out: typeof BODY_POSES = [];
  for (let k = 0; out.length < 20; k++) {
    let added = false;
    for (const list of byCat.values()) {
      const p = list[k * 3];
      if (p && out.length < 20) {
        out.push(p);
        added = true;
      }
    }
    if (!added) break;
  }
  return out;
}

const loadGarment = (id: string): Garment => {
  const b = gunzipSync(readFileSync(`public/models/wardrobe/${id}.bin.gz`));
  return parseGarment(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
};

/** Posed positions (world) of a skinned mesh. */
function posed(mesh: THREE.SkinnedMesh): Float32Array {
  const n = mesh.geometry.getAttribute('position').count;
  const out = new Float32Array(n * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    mesh.getVertexPosition(i, v);
    v.applyMatrix4(mesh.matrixWorld);
    out.set([v.x, v.y, v.z], i * 3);
  }
  return out;
}

/** The nearest visible skin vertex (within 3 cm) of each point, or -1. */
function nearestVisible(points: Float32Array, body: Float32Array, visible: Uint8Array): Int32Array {
  const cell = 0.03;
  const key = (x: number, y: number, z: number) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  const grid = new Map<string, number[]>();
  for (let i = 0; i < visible.length; i++) {
    if (!visible[i]) continue;
    const k = key(body[i * 3]!, body[i * 3 + 1]!, body[i * 3 + 2]!);
    let l = grid.get(k);
    if (!l) grid.set(k, (l = []));
    l.push(i);
  }
  const out = new Int32Array(points.length / 3).fill(-1);
  for (let p = 0; p < out.length; p++) {
    const x = points[p * 3]!, y = points[p * 3 + 1]!, z = points[p * 3 + 2]!;
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell);
    let bd = cell * cell;
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (let c = -1; c <= 1; c++) {
          for (const i of grid.get(`${cx + a},${cy + b},${cz + c}`) ?? []) {
            const d = (body[i * 3]! - x) ** 2 + (body[i * 3 + 1]! - y) ** 2 + (body[i * 3 + 2]! - z) ** 2;
            if (d < bd) {
              bd = d;
              out[p] = i;
            }
          }
        }
  }
  return out;
}

describe.skipIf(!MH_PACK_DIR)('garments in 20 library poses (needs MH_PACK_DIR)', () => {
  let engine: MhEngine;
  beforeAll(async () => {
    ({ engine } = await makeNodeEngine(MH_PACK_DIR!));
  });

  it(`posing sinks no garment more than ${BUDGET_MM} mm further into the skin than at rest`, () => {
    const poses = pickPoses();
    expect(poses.length).toBe(20);
    const shape = toBodyShape(bodyShapeKey(DEFAULT_BODY), engine.neutral);
    const manifest = { ...MANNEQUIN_RIG, bones: { ...MANNEQUIN_RIG.bones } };
    const renderToMh = engine.topology.renderToMh;
    const report: string[] = [];
    let worstAll = 0;
    let pokedAll = 0;
    for (const outfit of OUTFITS) {
      const inst = createMannequinInstance(engine);
      applyBody(inst.skeleton, inst.bind, manifest, DEFAULT_BODY, {}, undefined, shape);
      inst.root.updateMatrixWorld(true);
      const ctx = { mhPositions: engine.neutral.mhPositions, bind: inst.bind };
      const items = outfit.map(([slot, id]) => fittedGarment(loadGarment(id), slot, id, inst.mesh, '#888', ctx));
      for (const it of items) inst.root.add(it.mesh);
      const hidden = new Set<number>();
      for (const it of items) for (const v of it.garment.deleteVerts) hidden.add(v);
      const visible = new Uint8Array(renderToMh.length);
      // hm08 vertices from 13380 on are the eyes and helpers, not skin
      for (let i = 0; i < visible.length; i++) visible[i] = hidden.has(renderToMh[i]!) || renderToMh[i]! >= 13380 ? 0 : 1;

      const nearest: Int32Array[] = [];
      const measure = () => {
        inst.root.updateMatrixWorld(true);
        inst.skeleton.update();
        const body = posed(inst.mesh);
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(body, 3));
        g.setIndex(new THREE.BufferAttribute(engine.topology.index, 1));
        g.computeVertexNormals();
        const normals = g.getAttribute('normal').array as Float32Array;
        return items.map((it, k) => {
          const pts = posed(it.mesh);
          // the skin vertex each garment vertex sits over is chosen once, at rest
          const near = (nearest[k] ??= nearestVisible(pts, body, visible));
          const out = new Float32Array(near.length).fill(NaN);
          near.forEach((b, i) => {
            if (b < 0) return;
            out[i] = (pts[i * 3]! - body[b * 3]!) * normals[b * 3]! + (pts[i * 3 + 1]! - body[b * 3 + 1]!) * normals[b * 3 + 1]! + (pts[i * 3 + 2]! - body[b * 3 + 2]!) * normals[b * 3 + 2]!;
          });
          return out;
        });
      };
      const rest = measure();
      const measured = rest.reduce((s, d) => s + d.filter((x) => !Number.isNaN(x)).length, 0);
      expect(measured).toBeGreaterThan(300); // garment vertices over visible skin (the rest covers hidden skin)
      for (const pose of poses) {
        applyBody(inst.skeleton, inst.bind, manifest, DEFAULT_BODY, pose.pose, pose.rootOffset, shape);
        const now = measure();
        items.forEach((it, k) => {
          let worst = 0;
          let poked = 0;
          now[k]!.forEach((d, i) => {
            const r = rest[k]![i]!;
            if (Number.isNaN(d) || Number.isNaN(r)) return;
            const sink = r - d; // how much further in than at rest
            if (sink > worst) worst = sink;
            if (sink > POKE_MM / 1000) poked++;
          });
          worstAll = Math.max(worstAll, worst);
          pokedAll += poked;
          if (poked) report.push(`${pose.id} ${it.id}: ${poked} vertices, worst ${(worst * 1000).toFixed(1)} mm`);
        });
      }
      applyBody(inst.skeleton, inst.bind, manifest, DEFAULT_BODY, {}, undefined, shape);
    }
    if (process.env.GOLDEN_REPORT) console.log(`poke-through: worst ${(worstAll * 1000).toFixed(2)} mm, ${pokedAll} vertices\n${report.join('\n')}`);
    expect(worstAll * 1000).toBeLessThan(BUDGET_MM);
  }, 600_000);
});
