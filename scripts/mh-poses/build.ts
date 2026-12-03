/*
 * Converts MakeHuman's 41 CC0 BVH poses (Poses 01 + 02) into RipplePose library poses.
 *
 *   node scripts/mh-pack/fetch.ts <work> 5                    # the pinned pose packs
 *   GOLDEN_POSES=<unzipped packs> make_golden.py …            # MPFB applies each BVH (see README)
 *   node scripts/mh-poses/build.ts <golden-poses-dir> <unzipped-packs-dir> <mh-pack-dir>
 *
 * Input: MPFB's own result for each pose (every default-rig bone's rest and posed world matrix,
 * and the lowest point of the posed body). src/makehuman/poseRetarget.ts moves it onto the
 * game_engine skeleton of the neutral body; this writes src/poses/catalog/makehuman.json with the
 * VRM-bone rotations, the hips offset (MPFB's pelvis movement, then the body put on the floor),
 * name, category and tags (scripts/mh-poses/poses.json) and the author (the pack's own listing).
 * Output is identical between runs.
 * Part of RipplePose, GPL-3.0-or-later (see LICENSE).
 */
import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import { restWorldMatrix } from '../../src/makehuman/skeleton.ts';
import { VRM_TO_GAME_ENGINE } from '../../src/makehuman/vrmBones.ts';
import { findChains, retarget, type DefaultBonePose, type RigBone, type Vec3 } from '../../src/makehuman/poseRetarget.ts';

const here = dirname(fileURLToPath(import.meta.url));
const [goldenArg, packsArg, packArg] = process.argv.slice(2);
if (!goldenArg || !packsArg || !packArg) {
  console.error('usage: node scripts/mh-poses/build.ts <golden-poses-dir> <unzipped-packs-dir> <mh-pack-dir>');
  process.exit(2);
}
const golden = resolve(goldenArg);
const packs = resolve(packsArg);

export interface PosesMeta {
  boneOrder: string[];
  parents: Record<string, string | null>;
  rest: Record<string, { head: Vec3; tail: Vec3; matrix: number[] }>;
  poses: { id: string; pack: string; lowestY: number; bones: { file: string } }[];
}
const meta = JSON.parse(readFileSync(join(golden, 'poses.json'), 'utf8')) as PosesMeta;
const list = JSON.parse(readFileSync(join(here, 'poses.json'), 'utf8')) as { poses: { bvh: string; name: string; category: string; tags: string[] }[] };

// RipplePose's skeleton on the neutral body: MPFB's own game_engine bones for that body (the
// golden fixture; the engine reproduces them within 0.001 mm), in the rig's order (parents first)
const rig = JSON.parse(readFileSync(join(resolve(packArg), 'rig.game_engine.json'), 'utf8')) as Record<string, { parent?: string | null }>;
const fixtures = join(here, '..', '..', 'tests', 'golden', 'fixtures');
const gm = JSON.parse(readFileSync(join(fixtures, 'manifest.json'), 'utf8')) as { boneOrder: string[]; cases: { name: string; file: string }[] };
const nraw = gunzipSync(readFileSync(join(fixtures, gm.cases.find((c) => c.name === 'neutral')!.file)));
const nf = new Float32Array(nraw.buffer.slice(nraw.byteOffset, nraw.byteOffset + nraw.byteLength));
const boneBase = 19158 * 3;
const fixtureBone = (name: string) => nf.subarray(boneBase + gm.boneOrder.indexOf(name) * 23, boneBase + gm.boneOrder.indexOf(name) * 23 + 23);
const order: string[] = [];
const place = (n: string) => {
  if (order.includes(n)) return;
  const parent = rig[n]!.parent;
  if (parent) place(parent);
  order.push(n);
};
for (const n of Object.keys(rig).sort()) place(n);
const ge: RigBone[] = order.map((name) => {
  const b = fixtureBone(name);
  return { name, parent: rig[name]!.parent ?? null, head: [b[0]!, b[1]!, b[2]!], tail: [b[3]!, b[4]!, b[5]!] };
});
const geRestWorld = new Map(order.map((name) => [name, new THREE.Quaternion().setFromRotationMatrix(restWorldMatrix(fixtureBone(name).subarray(7, 23), 0))]));

const chains = findChains(ge, meta.boneOrder.map((name) => ({ name, parent: meta.parents[name] ?? null, head: meta.rest[name]!.head, tail: meta.rest[name]!.tail })));
const geToVrm = new Map(Object.entries(VRM_TO_GAME_ENGINE).map(([vrm, g]) => [g!, vrm]));

const authors = new Map<string, string>();
for (const pack of readdirSync(packs)) {
  const dir = join(packs, pack, 'packs');
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir)) {
    const j = JSON.parse(readFileSync(join(dir, f), 'utf8')) as Record<string, { author: string; license: string }>;
    for (const [k, v] of Object.entries(j)) {
      if (v.license !== 'CC0') throw new Error(`${k}: licence ${v.license}`);
      authors.set(k, v.author);
    }
  }
}

const r5 = (x: number) => Math.round(x * 1e5) / 1e5 || 0;
const out = [];
for (const item of list.poses) {
  const p = meta.poses.find((x) => x.id === item.bvh);
  if (!p) throw new Error(`no MPFB result for ${item.bvh}`);
  const raw = gunzipSync(readFileSync(join(golden, p.bones.file)));
  const f = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const def: DefaultBonePose[] = meta.boneOrder.map((name, i) => ({
    name,
    parent: meta.parents[name] ?? null,
    head: meta.rest[name]!.head,
    tail: meta.rest[name]!.tail,
    rest: f.subarray(i * 38 + 22, i * 38 + 38), // after the import: it replaces the rolls
    posed: f.subarray(i * 38 + 6, i * 38 + 22),
  }));
  const res = retarget(ge, geRestWorld, def, chains);
  const pose: Record<string, [number, number, number, number]> = {};
  for (const [g, q] of res.local) {
    const vrm = geToVrm.get(g);
    if (vrm) pose[vrm] = q.map(r5) as [number, number, number, number];
  }
  const o = res.pelvisOffset;
  out.push({
    id: `mh-${item.bvh.replace(/_/g, '-').toLowerCase()}`,
    name: item.name,
    category: item.category,
    tags: [...item.tags, 'makehuman'],
    pose,
    rootOffset: [r5(o[0]), r5(o[1] - p.lowestY), r5(o[2])],
    source: { bvh: item.bvh, pack: p.pack === 'poses01' ? 'Poses 01' : 'Poses 02', author: authors.get(item.bvh) ?? '' },
  });
}
const target = join(here, '..', '..', 'src', 'poses', 'catalog', 'makehuman.json');
writeFileSync(target, JSON.stringify(out, null, 1) + '\n');
console.log(`wrote ${out.length} poses to ${target}`);
for (const [g, c] of chains) console.log(`  ${g} <- ${c.first}${c.last !== c.first ? ' … ' + c.last : ''}`);
