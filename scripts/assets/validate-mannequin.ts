/**
 * Contract validator for the mannequin asset (public/models/mannequin.glb + mannequin.rig.json).
 *
 * Run: node scripts/assets/validate-mannequin.ts   (or: npm run validate:mannequin)
 * Exits 0 when every check passes, 1 otherwise (listing every failure).
 */
import { readFileSync, statSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { NodeIO, Primitive } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { HUMAN_BONES, OPTIONAL_HUMAN_BONES } from '../../src/rig/humanBones.ts';

export const MORPH_NAMES = [
  'female',
  'male',
  'child',
  'elderly',
  'weightMin',
  'weightMax',
  'muscleMin',
  'muscleMax',
] as const;

const MAX_TRIANGLES = 30000;
const MAX_BYTES = 3 * 1024 * 1024;
const MIN_HEIGHT = 1.55;
const MAX_HEIGHT = 1.95;
const MIN_MORPH_DELTA = 1e-4;

const here = dirname(fileURLToPath(import.meta.url));
const modelsDir = resolve(here, '../../public/models');
const glbPath = process.argv[2] ?? resolve(modelsDir, 'mannequin.glb');
const rigPath = process.argv[3] ?? resolve(modelsDir, 'mannequin.rig.json');

/** Column-major 4x4 multiply a*b. */
function mul(a: number[], b: number[]): number[] {
  const out = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[k * 4 + r] * b[c * 4 + k];
      out[c * 4 + r] = sum;
    }
  }
  return out;
}

function identity(): number[] {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

const failures: string[] = [];
const fail = (msg: string) => failures.push(msg);
const info: string[] = [];

async function main(): Promise<void> {
  if (!existsSync(glbPath)) fail(`missing GLB: ${glbPath}`);
  if (!existsSync(rigPath)) fail(`missing rig JSON: ${rigPath}`);
  if (failures.length) return;

  // --- size
  const bytes = statSync(glbPath).size;
  info.push(`file size: ${bytes} bytes (${(bytes / 1024 / 1024).toFixed(3)} MB)`);
  if (bytes > MAX_BYTES) fail(`GLB is ${bytes} bytes, limit ${MAX_BYTES}`);

  // --- parse GLB
  await MeshoptDecoder.ready;
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const doc = await io.read(glbPath);
  const root = doc.getRoot();

  const skins = root.listSkins();
  if (skins.length !== 1) fail(`expected exactly 1 skin, found ${skins.length}`);
  const jointNames = new Set(skins.flatMap((s) => s.listJoints().map((j) => j.getName())));

  // --- triangles + morph target names
  let triangles = 0;
  const meshes = root.listMeshes();
  if (meshes.length !== 1) fail(`expected exactly 1 mesh, found ${meshes.length}`);
  for (const mesh of meshes) {
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMode() !== Primitive.Mode.TRIANGLES) fail(`primitive mode ${prim.getMode()} is not TRIANGLES`);
      const idx = prim.getIndices();
      const count = idx ? idx.getCount() : (prim.getAttribute('POSITION')?.getCount() ?? 0);
      triangles += count / 3;
      if (prim.getAttribute('JOINTS_0') == null || prim.getAttribute('WEIGHTS_0') == null) {
        fail('primitive missing JOINTS_0/WEIGHTS_0 skinning attributes');
      }
      if (prim.listTargets().length !== MORPH_NAMES.length) {
        fail(`primitive has ${prim.listTargets().length} morph targets, expected ${MORPH_NAMES.length}`);
      }
    }
  }
  info.push(`triangles: ${triangles}`);
  if (triangles > MAX_TRIANGLES) fail(`${triangles} triangles exceeds ${MAX_TRIANGLES}`);

  const extras = (meshes[0]?.getExtras() ?? {}) as { targetNames?: unknown };
  const targetNames = Array.isArray(extras.targetNames) ? (extras.targetNames as string[]) : [];

  // --- bounding box height of the skinned rest pose (Y-up metres). The mesh is skinned and
  // quantized, so raw POSITION values are not in metres: apply skinning at the bind pose,
  // exactly as a renderer does (sum_k w_k * jointWorld_k * inverseBind_k * v).
  const skin = skins[0];
  const prim0 = meshes[0]?.listPrimitives()[0];
  const pos = prim0?.getAttribute('POSITION');
  const jts = prim0?.getAttribute('JOINTS_0');
  const wts = prim0?.getAttribute('WEIGHTS_0');
  if (skin && pos && jts && wts) {
    const ibm = skin.getInverseBindMatrices();
    const boneMats = skin.listJoints().map((joint, i) => {
      const inv = ibm ? (ibm.getElement(i, new Array(16)) as number[]) : identity();
      return mul(joint.getWorldMatrix() as unknown as number[], inv);
    });
    let minY = Infinity;
    let maxY = -Infinity;
    const v = [0, 0, 0];
    const j = [0, 0, 0, 0];
    const w = [0, 0, 0, 0];
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, v);
      jts.getElement(i, j);
      wts.getElement(i, w);
      let y = 0;
      for (let k = 0; k < 4; k++) {
        if (w[k] === 0) continue;
        const m = boneMats[j[k]];
        y += w[k] * (m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13]);
      }
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    const height = maxY - minY;
    info.push(`skinned rest bbox: minY=${minY.toFixed(4)} maxY=${maxY.toFixed(4)} height=${height.toFixed(4)} m`);
    if (!(height >= MIN_HEIGHT && height <= MAX_HEIGHT)) {
      fail(`bbox height ${height.toFixed(4)} not in [${MIN_HEIGHT}, ${MAX_HEIGHT}]`);
    }

    // --- morph targets: each must move something, and no two may be identical. Deltas are
    // in quantized units; at the bind pose every bone matrix is the same dequantization
    // transform, so its linear part converts a delta to metres.
    const m0 = boneMats[0];
    const targets = prim0.listTargets();
    const arrays = targets.map((t) => t.getAttribute('POSITION')?.getArray() ?? null);
    targets.forEach((t, ti) => {
      const name = targetNames[ti] ?? `#${ti}`;
      const acc = t.getAttribute('POSITION');
      if (!acc) return fail(`morph ${name} has no POSITION`);
      let maxDelta = 0;
      for (let i = 0; i < acc.getCount(); i++) {
        acc.getElement(i, v);
        const dx = m0[0] * v[0] + m0[4] * v[1] + m0[8] * v[2];
        const dy = m0[1] * v[0] + m0[5] * v[1] + m0[9] * v[2];
        const dz = m0[2] * v[0] + m0[6] * v[1] + m0[10] * v[2];
        maxDelta = Math.max(maxDelta, Math.hypot(dx, dy, dz));
      }
      info.push(`morph ${name}: max |delta| ${maxDelta.toFixed(4)} m`);
      if (!(maxDelta > MIN_MORPH_DELTA)) fail(`morph ${name} max |delta| ${maxDelta} <= ${MIN_MORPH_DELTA} m`);
      for (let tj = 0; tj < ti; tj++) {
        const a = arrays[ti];
        const b = arrays[tj];
        if (a && b && a.length === b.length && a.every((x, k) => x === b[k])) {
          fail(`morphs ${targetNames[tj] ?? tj} and ${name} are identical`);
        }
      }
    });

    // --- closed surface: every triangle edge is shared by exactly two triangles.
    const idx = prim0.getIndices()?.getArray();
    if (idx) {
      const edgeUse = new Map<number, number>();
      const n = pos.getCount();
      for (let t = 0; t < idx.length; t += 3) {
        for (let k = 0; k < 3; k++) {
          const a = idx[t + k];
          const b = idx[t + ((k + 1) % 3)];
          const key = Math.min(a, b) * n + Math.max(a, b);
          edgeUse.set(key, (edgeUse.get(key) ?? 0) + 1);
        }
      }
      let open = 0;
      for (const c of edgeUse.values()) if (c !== 2) open++;
      info.push(`open/non-manifold edges: ${open}`);
      if (open) fail(`mesh is not closed: ${open} edges are not shared by exactly 2 triangles`);
    }
  } else {
    fail('cannot compute skinned bbox (missing skin or POSITION/JOINTS_0/WEIGHTS_0)');
  }

  // --- rig JSON
  const rig = JSON.parse(readFileSync(rigPath, 'utf8')) as {
    version?: unknown;
    bones?: Record<string, unknown>;
    morphs?: unknown;
    jointOffsets?: Record<string, Record<string, unknown>>;
  };
  if (rig.version !== 1) fail(`rig version is ${JSON.stringify(rig.version)}, expected 1`);

  const bones = rig.bones ?? {};
  const known = new Set<string>(HUMAN_BONES);
  for (const key of Object.keys(bones)) {
    if (!known.has(key)) fail(`bones has unknown HumanBone key "${key}"`);
  }
  for (const bone of HUMAN_BONES) {
    const node = bones[bone];
    if (node === undefined) {
      if (!OPTIONAL_HUMAN_BONES.has(bone)) fail(`required bone "${bone}" is not mapped`);
      continue;
    }
    if (typeof node !== 'string' || !jointNames.has(node)) {
      fail(`bone "${bone}" maps to "${String(node)}", which is not a joint of the skin`);
    }
  }
  const nodeNames = Object.values(bones);
  if (new Set(nodeNames).size !== nodeNames.length) fail('bones map two HumanBones to the same node');

  // --- handedness: VRM left is the character's left, i.e. +X when facing +Z.
  const jointByName = new Map(skins.flatMap((s) => s.listJoints().map((j) => [j.getName(), j] as const)));
  const handX = (b: string) => {
    const joint = jointByName.get(String(bones[b]));
    return joint ? joint.getWorldMatrix()[12] : NaN;
  };
  const lx = handX('leftHand');
  const rx = handX('rightHand');
  info.push(`hand x: left=${lx.toFixed(4)} right=${rx.toFixed(4)}`);
  if (!(lx > rx)) fail(`handedness: leftHand x (${lx}) must be > rightHand x (${rx})`);

  const morphs = Array.isArray(rig.morphs) ? (rig.morphs as string[]) : [];
  if (JSON.stringify(morphs) !== JSON.stringify(MORPH_NAMES)) {
    fail(`rig morphs ${JSON.stringify(morphs)} != ${JSON.stringify(MORPH_NAMES)}`);
  }
  if (JSON.stringify(targetNames) !== JSON.stringify(morphs)) {
    fail(`GLB morph target names ${JSON.stringify(targetNames)} != rig morphs ${JSON.stringify(morphs)}`);
  }

  const offsets = rig.jointOffsets ?? {};
  const mapped = new Set(Object.keys(bones));
  const morphSet = new Set<string>(MORPH_NAMES);
  for (const [morph, perBone] of Object.entries(offsets)) {
    if (!morphSet.has(morph)) fail(`jointOffsets key "${morph}" is not a morph name`);
    for (const [bone, vec] of Object.entries(perBone ?? {})) {
      if (!mapped.has(bone)) fail(`jointOffsets.${morph}.${bone} is not a mapped HumanBone`);
      if (!Array.isArray(vec) || vec.length !== 3 || !vec.every((v) => typeof v === 'number' && Number.isFinite(v))) {
        fail(`jointOffsets.${morph}.${bone} is not a finite Vec3: ${JSON.stringify(vec)}`);
      }
    }
  }
  info.push(`mapped bones: ${mapped.size}/${HUMAN_BONES.length}`);
}

main()
  .catch((err: unknown) => fail(`exception: ${err instanceof Error ? err.stack : String(err)}`))
  .finally(() => {
    for (const line of info) console.log(`  ${line}`);
    if (failures.length) {
      console.error(`validate-mannequin: FAIL (${failures.length})`);
      for (const f of failures) console.error(`  x ${f}`);
      process.exitCode = 1;
    } else {
      console.log('validate-mannequin: PASS');
    }
  });
