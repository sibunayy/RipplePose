/*
 * Phase 5 golden test: the 41 MakeHuman poses in the library (src/poses/catalog/makehuman.json,
 * built by scripts/mh-poses) put RipplePose's skeleton where MPFB puts its own default-rig skeleton
 * for the same BVH (fixtures: `GOLDEN_POSES=<packs> make_golden.py`, MPFB's
 * AnimationService.import_bvh_file_as_pose on the neutral human).
 *
 * For every game_engine bone the reference is the segment MPFB's posed default bones carry
 * (its head joint on the bone at that joint, its tail joint on the bone holding it).
 *
 * Exact (golden tolerances, `TOLERANCE.poseDeg` 0.5° and `TOLERANCE.jointMm` 0.5 mm):
 *   - the stored library poses, applied in the app, rebuild the converted skeleton;
 *   - every bone with a single chain of bones below it points exactly where MPFB points it.
 * Measured, with a budget (the two rigs are built differently, so no tolerance can apply): MPFB's
 * 163-bone default rig has hip bones, an upper-spine bone and metacarpals our 53-bone rig lacks.
 * The four bones several bones hang from (pelvis, upper chest, hands) are turned to fit all their
 * children's joints at once, so they point up to ~12° from MPFB's segment, and joints sit up to
 * ~33 mm from MPFB's (fingers, after the missing metacarpals). The side-by-side renders in
 * docs/images/makehuman-phase5 are the visual check. Needs MH_PACK_DIR.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { applyBody } from '../../src/character/applyBody';
import { MANNEQUIN_RIG, createMannequinInstance, toBodyShape } from '../../src/character/mannequinAsset';
import { DEFAULT_BODY } from '../../src/doc/defaults';
import type { Quat, Vec3 } from '../../src/doc/types';
import { bodyShapeKey } from '../../src/makehuman/body';
import type { MhEngine } from '../../src/makehuman/client';
import { findChains, retarget, type DefaultBonePose, type RigBone } from '../../src/makehuman/poseRetarget';
import type { HumanBone } from '../../src/rig/humanBones';
import { MH_PACK_DIR, makeNodeEngine } from '../helpers/mhEngine';
import { FIXTURE_DIR, TOLERANCE } from './lib';

interface Meta {
  boneOrder: string[];
  parents: Record<string, string | null>;
  rest: Record<string, { head: [number, number, number]; tail: [number, number, number]; matrix: number[] }>;
  poses: { id: string; lowestY: number; bones: { file: string }; mesh?: { file: string } }[];
}
interface LibraryPose {
  id: string;
  pose: Partial<Record<HumanBone, Quat>>;
  rootOffset: Vec3;
  source: { bvh: string };
}

const DIR = join(FIXTURE_DIR, 'poses');
const FIT_BUDGET_DEG = 15;
const JOINT_BUDGET_MM = 40;
const MESH_P95_BUDGET_MM = 30;
const meta = JSON.parse(readFileSync(join(DIR, 'poses.json'), 'utf8')) as Meta;
const library = JSON.parse(readFileSync(join(FIXTURE_DIR, '..', '..', '..', 'src', 'poses', 'catalog', 'makehuman.json'), 'utf8')) as LibraryPose[];

function defaultPose(id: string): DefaultBonePose[] {
  const p = meta.poses.find((x) => x.id === id)!;
  const raw = gunzipSync(readFileSync(join(DIR, p.bones.file)));
  const f = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  return meta.boneOrder.map((name, i) => ({
    name,
    parent: meta.parents[name] ?? null,
    head: meta.rest[name]!.head,
    tail: meta.rest[name]!.tail,
    rest: f.subarray(i * 38 + 22, i * 38 + 38), // after the import: it replaces the rolls
    posed: f.subarray(i * 38 + 6, i * 38 + 22),
  }));
}

describe('MakeHuman pose library', () => {
  it('has all 41 CC0 poses, each with a fixture from MPFB', () => {
    expect(library).toHaveLength(41);
    for (const p of library) expect(meta.poses.some((x) => x.id === p.source.bvh), p.id).toBe(true);
    expect(new Set(library.map((p) => p.id)).size).toBe(41);
  });
});

describe.skipIf(!MH_PACK_DIR)('MakeHuman poses match MPFB (needs MH_PACK_DIR)', () => {
  let engine: MhEngine;
  beforeAll(async () => {
    ({ engine } = await makeNodeEngine(MH_PACK_DIR!));
  });

  it('all 41 poses put every bone where the conversion puts it, and point it where MPFB does', () => {
    const inst = createMannequinInstance(engine);
    const manifest = { ...MANNEQUIN_RIG, bones: { ...MANNEQUIN_RIG.bones } };
    const shape = toBodyShape(bodyShapeKey(DEFAULT_BODY), engine.neutral);
    const t = engine.topology;
    const n = engine.neutral;
    const all: RigBone[] = t.boneOrder.map((name, i) => ({
      name,
      parent: t.parents[i] || null,
      head: Array.from(n.heads.subarray(i * 3, i * 3 + 3)) as [number, number, number],
      tail: Array.from(n.tails.subarray(i * 3, i * 3 + 3)) as [number, number, number],
    }));
    const ge: RigBone[] = []; // parents first, as retarget() needs
    const place = (b: RigBone) => {
      if (ge.includes(b)) return;
      if (b.parent) place(all.find((x) => x.name === b.parent)!);
      ge.push(b);
    };
    all.forEach(place);
    const byName = new Map(ge.map((g) => [g.name, g]));
    const chains = findChains(ge, meta.boneOrder.map((name) => ({ name, parent: meta.parents[name] ?? null, head: meta.rest[name]!.head, tail: meta.rest[name]!.tail })));
    // the bones' own rest frames in the app's skeleton (what the library rotations are relative to)
    applyBody(inst.skeleton, inst.bind, manifest, DEFAULT_BODY, {}, undefined, shape);
    inst.root.updateMatrixWorld(true);
    const bones = new Map(inst.skeleton.bones.map((b) => [b.name, b]));
    const restWorld = new Map(ge.map((g) => [g.name, bones.get(g.name)!.getWorldQuaternion(new THREE.Quaternion())]));
    const v = (a: readonly number[]) => new THREE.Vector3(a[0], a[1], a[2]);

    const worst = { exactDeg: 0, exactMm: 0, mpfbDeg: 0, fitDeg: 0, mpfbMm: 0 };
    const at: Record<keyof typeof worst, string> = { exactDeg: '', exactMm: '', mpfbDeg: '', fitDeg: '', mpfbMm: '' };
    const note = (k: keyof typeof worst, x: number, where: string) => {
      if (x > worst[k]) [worst[k], at[k]] = [x, where];
    };
    let fitted = new Set<string>();
    for (const lp of library) {
      const id = lp.source.bvh;
      const lowestY = meta.poses.find((x) => x.id === id)!.lowestY;
      const res = retarget(ge, restWorld, defaultPose(id), chains);
      fitted = res.fitted;
      applyBody(inst.skeleton, inst.bind, manifest, DEFAULT_BODY, lp.pose, lp.rootOffset, shape);
      inst.root.updateMatrixWorld(true);
      const floor = new THREE.Vector3(0, -lowestY, 0);
      // where the conversion puts each joint: the hips offset, then each bone turned by its chosen rotation
      const expected = new Map<string, THREE.Vector3>();
      for (const g of ge) {
        if (!res.targets.has(g.name)) continue;
        const p = g.parent ? byName.get(g.parent)! : undefined;
        if (!p || !res.targets.has(p.name)) {
          expected.set(g.name, v(g.head).add(v(lp.rootOffset)));
          continue;
        }
        const turn = res.world.get(p.name)!.clone().multiply(restWorld.get(p.name)!.clone().invert());
        expected.set(g.name, v(g.head).sub(v(p.head)).applyQuaternion(turn).add(expected.get(p.name)!));
      }
      for (const [name, target] of res.targets) {
        const bone = bones.get(name)!;
        const g = byName.get(name)!;
        const head = bone.getWorldPosition(new THREE.Vector3());
        // the bone's own +Y axis is head -> tail (glTF/Blender bone frames)
        const dir = new THREE.Vector3(0, 1, 0).transformDirection(bone.matrixWorld);
        const turn = res.world.get(name)!.clone().multiply(restWorld.get(name)!.clone().invert());
        const chosen = v(g.tail).sub(v(g.head)).normalize().applyQuaternion(turn);
        note('exactDeg', THREE.MathUtils.radToDeg(dir.angleTo(chosen)), `${id} ${name}`);
        note('exactMm', head.distanceTo(expected.get(name)!) * 1000, `${id} ${name}`);
        const mpfbDeg = THREE.MathUtils.radToDeg(dir.angleTo(target.tail.clone().sub(target.head).normalize()));
        note(res.fitted.has(name) ? 'fitDeg' : 'mpfbDeg', mpfbDeg, `${id} ${name}`);
        note('mpfbMm', head.distanceTo(target.head.clone().add(floor)) * 1000, `${id} ${name}`);
      }
    }
    if (process.env.GOLDEN_REPORT)
      console.log(
        `GOLDEN poses: library vs conversion ${worst.exactDeg.toFixed(4)}° (${at.exactDeg}), ${worst.exactMm.toFixed(4)} mm (${at.exactMm}); ` +
          `vs MPFB: direction ${worst.mpfbDeg.toFixed(4)}° (${at.mpfbDeg}); fitted bones [${[...fitted].join(' ')}] ${worst.fitDeg.toFixed(2)}° (${at.fitDeg}); ` +
          `joints ${worst.mpfbMm.toFixed(1)} mm (${at.mpfbMm})`,
      );
    // exact: the stored library poses rebuild the converted skeleton
    expect(worst.exactDeg, at.exactDeg).toBeLessThanOrEqual(TOLERANCE.poseDeg);
    expect(worst.exactMm, at.exactMm).toBeLessThanOrEqual(TOLERANCE.jointMm);
    // exact: every bone with one child chain points where MPFB points it
    expect(worst.mpfbDeg, at.mpfbDeg).toBeLessThanOrEqual(TOLERANCE.poseDeg);
    // measured (the rigs differ, see the file header and docs/makehuman-port.md §14)
    expect([...fitted].sort()).toEqual(['hand_l', 'hand_r', 'pelvis', 'spine_03']);
    expect(worst.fitDeg, at.fitDeg).toBeLessThan(FIT_BUDGET_DEG);
    expect(worst.mpfbMm, at.mpfbMm).toBeLessThan(JOINT_BUDGET_MM);
  }, 120_000);

  it('the posed body of 20 poses lies where MPFB puts it', () => {
    const inst = createMannequinInstance(engine);
    const manifest = { ...MANNEQUIN_RIG, bones: { ...MANNEQUIN_RIG.bones } };
    const shape = toBodyShape(bodyShapeKey(DEFAULT_BODY), engine.neutral);
    const r2m = engine.topology.renderToMh;
    const geo = inst.mesh.geometry;
    const si = geo.getAttribute('skinIndex');
    const sw = geo.getAttribute('skinWeight');
    const names = inst.skeleton.bones.map((b) => b.name);
    // each render vertex's main bone, for the report
    const mainBone = Array.from({ length: si.count }, (_, i) => {
      let best = 0;
      for (let k = 1; k < 4; k++) if (sw.getComponent(i, k) > sw.getComponent(i, best)) best = k;
      return names[si.getComponent(i, best)]!;
    });
    const v = new THREE.Vector3();
    const rows: string[] = [];
    let worstP95 = 0;
    let worstP95At = '';
    for (const p of meta.poses.filter((x) => x.mesh)) {
      const lp = library.find((l) => l.source.bvh === p.id)!;
      const raw = gunzipSync(readFileSync(join(DIR, p.mesh!.file)));
      const mp = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
      applyBody(inst.skeleton, inst.bind, manifest, DEFAULT_BODY, lp.pose, lp.rootOffset, shape);
      inst.root.updateMatrixWorld(true);
      inst.skeleton.update();
      const d: number[] = [];
      const byBone = new Map<string, number>();
      for (let i = 0; i < si.count; i++) {
        const m = r2m[i]!;
        if (m >= 13380) continue;
        inst.mesh.getVertexPosition(i, v).applyMatrix4(inst.mesh.matrixWorld);
        const e = Math.hypot(v.x - mp[m * 3]!, v.y - (mp[m * 3 + 1]! - p.lowestY), v.z - mp[m * 3 + 2]!) * 1000;
        d.push(e);
        byBone.set(mainBone[i]!, Math.max(byBone.get(mainBone[i]!) ?? 0, e));
      }
      d.sort((a, b) => a - b);
      const q = (f: number) => d[Math.floor(f * (d.length - 1))]!;
      const top = [...byBone].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([b, e]) => `${b} ${e.toFixed(0)}`).join(', ');
      rows.push(`${p.id}: median ${q(0.5).toFixed(1)} mm, p95 ${q(0.95).toFixed(1)} mm, max ${q(1).toFixed(1)} mm (${top})`);
      if (q(0.95) > worstP95) [worstP95, worstP95At] = [q(0.95), p.id];
    }
    if (process.env.GOLDEN_REPORT) console.log(`GOLDEN pose meshes (vs MPFB, mm):\n${rows.join('\n')}`);
    expect(rows).toHaveLength(20);
    expect(worstP95, worstP95At).toBeLessThan(MESH_P95_BUDGET_MM);
  }, 120_000);
});
