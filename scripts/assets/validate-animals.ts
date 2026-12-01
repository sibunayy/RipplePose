/**
 * Contract validator for the 4 Quaternius CC0 animal assets
 * (public/models/animal-{cat,dog,bird,horse}.glb + .rig.json).
 *
 * Run: node scripts/assets/validate-animals.ts   (or: npm run validate:animals)
 * Exits 0 when every check passes, 1 otherwise.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO, Primitive } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import * as THREE from 'three';

const SPECIES = ['cat', 'dog', 'bird', 'horse'] as const;
const MAX_TRIANGLES = 3000;
const MAX_BYTES = 500 * 1024;

interface BoneManifest {
  name?: unknown;
  label?: unknown;
  node?: unknown;
  parent?: unknown;
}

interface PresetManifest {
  id?: unknown;
  label?: unknown;
  pose?: Record<string, unknown>;
}

interface RigManifest {
  version?: unknown;
  species?: unknown;
  label?: unknown;
  description?: unknown;
  normalize?: {
    scale?: unknown;
    rotationY?: unknown;
    offsetY?: unknown;
  };
  bones?: BoneManifest[];
  presets?: PresetManifest[];
}

const here = dirname(fileURLToPath(import.meta.url));
const modelsDir = resolve(here, '../../public/models');

const failures: string[] = [];
const fail = (msg: string) => failures.push(msg);
const info: string[] = [];

async function validateSpecies(io: NodeIO, species: (typeof SPECIES)[number]): Promise<void> {
  const glbPath = resolve(modelsDir, `animal-${species}.glb`);
  const rigPath = resolve(modelsDir, `animal-${species}.rig.json`);

  if (!existsSync(glbPath)) {
    fail(`${species}: missing GLB ${glbPath}`);
    return;
  }
  if (!existsSync(rigPath)) {
    fail(`${species}: missing rig JSON ${rigPath}`);
    return;
  }

  const bytes = statSync(glbPath).size;
  if (bytes > MAX_BYTES) {
    fail(`${species}: GLB size ${bytes} bytes exceeds ${MAX_BYTES}`);
  }

  const doc = await io.read(glbPath);
  const root = doc.getRoot();

  const skins = root.listSkins();
  if (skins.length !== 1) {
    fail(`${species}: expected 1 skin, found ${skins.length}`);
  }
  const skin = skins[0];
  const joints = skin ? skin.listJoints() : [];
  const jointNames = new Set(joints.map((j) => j.getName()));

  if (root.listTextures().length !== 0) {
    fail(`${species}: expected 0 textures, found ${root.listTextures().length}`);
  }
  if (root.listAnimations().length !== 0) {
    fail(`${species}: expected 0 animations (clips should be stripped), found ${root.listAnimations().length}`);
  }

  for (const mat of root.listMaterials()) {
    if (Math.abs(mat.getMetallicFactor()) > 1e-4) {
      fail(`${species}: material "${mat.getName()}" metallicFactor=${mat.getMetallicFactor()}, expected 0`);
    }
    if (Math.abs(mat.getRoughnessFactor() - 0.85) > 1e-2) {
      fail(`${species}: material "${mat.getName()}" roughnessFactor=${mat.getRoughnessFactor()}, expected ~0.85`);
    }
  }

  let triangles = 0;
  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMode() !== Primitive.Mode.TRIANGLES) {
        fail(`${species}: primitive mode ${prim.getMode()} is not TRIANGLES`);
      }
      const idx = prim.getIndices();
      const count = idx ? idx.getCount() : (prim.getAttribute('POSITION')?.getCount() ?? 0);
      triangles += count / 3;
      if (!prim.getAttribute('JOINTS_0') || !prim.getAttribute('WEIGHTS_0')) {
        fail(`${species}: primitive missing JOINTS_0/WEIGHTS_0`);
      }
    }
  }
  if (triangles <= 0 || triangles > MAX_TRIANGLES) {
    fail(`${species}: triangle count ${triangles} out of range (1..${MAX_TRIANGLES})`);
  }

  const rig = JSON.parse(readFileSync(rigPath, 'utf8')) as RigManifest;
  if (rig.version !== 1) fail(`${species}: rig version ${String(rig.version)} !== 1`);
  if (rig.species !== species) fail(`${species}: rig species ${String(rig.species)} !== ${species}`);

  const norm = rig.normalize;
  const scale = typeof norm?.scale === 'number' ? norm.scale : NaN;
  const rotationY = typeof norm?.rotationY === 'number' ? norm.rotationY : NaN;
  const offsetY = typeof norm?.offsetY === 'number' ? norm.offsetY : NaN;
  if (!(Number.isFinite(scale) && scale > 0)) fail(`${species}: invalid normalize.scale ${String(norm?.scale)}`);
  if (!Number.isFinite(rotationY)) fail(`${species}: invalid normalize.rotationY ${String(norm?.rotationY)}`);
  if (!Number.isFinite(offsetY)) fail(`${species}: invalid normalize.offsetY ${String(norm?.offsetY)}`);

  const bones = Array.isArray(rig.bones) ? rig.bones : [];
  if (bones.length === 0) fail(`${species}: rig has no bones`);

  const seenBoneNames = new Set<string>();
  const seenNodeNames = new Set<string>();
  let rootCount = 0;
  for (const b of bones) {
    if (typeof b.name !== 'string' || !b.name) {
      fail(`${species}: bone missing name`);
      continue;
    }
    if (seenBoneNames.has(b.name)) fail(`${species}: duplicate bone name "${b.name}"`);
    if (typeof b.node !== 'string' || !jointNames.has(b.node)) {
      fail(`${species}: bone "${b.name}" maps to "${String(b.node)}" which is not in skin joints`);
    } else {
      if (seenNodeNames.has(b.node)) fail(`${species}: duplicate node mapping "${b.node}"`);
      seenNodeNames.add(b.node);
    }
    if (b.parent === null) {
      rootCount++;
    } else if (typeof b.parent !== 'string' || !seenBoneNames.has(b.parent)) {
      fail(`${species}: bone "${b.name}" parent "${String(b.parent)}" missing or out of topological order`);
    }
    seenBoneNames.add(b.name);
  }
  if (rootCount !== 1) fail(`${species}: expected 1 root bone, found ${rootCount}`);
  if (!seenBoneNames.has('hips')) fail(`${species}: missing required "hips" root bone`);

  const presets = Array.isArray(rig.presets) ? rig.presets : [];
  if (presets.length === 0) fail(`${species}: expected at least 1 preset`);
  for (const p of presets) {
    if (typeof p.id !== 'string' || !p.id || typeof p.label !== 'string' || !p.label) {
      fail(`${species}: preset missing id/label`);
      continue;
    }
    for (const [bName, val] of Object.entries(p.pose ?? {})) {
      if (!seenBoneNames.has(bName)) {
        fail(`${species}: preset "${p.id}" references unknown bone "${bName}"`);
      }
      if (
        !Array.isArray(val) ||
        val.length !== 4 ||
        !val.every((n) => typeof n === 'number' && Number.isFinite(n))
      ) {
        fail(`${species}: preset "${p.id}".${bName} is not a finite Quat`);
        continue;
      }
      const len = Math.hypot(val[0], val[1], val[2], val[3]);
      if (Math.abs(len - 1) > 1e-4) {
        fail(`${species}: preset "${p.id}".${bName} is not unit-length (len=${len})`);
      }
    }
  }

  // Verify skinned rest bbox grounded at y = 0 under normalize
  if (skin && Number.isFinite(scale) && scale > 0) {
    const nodeMap = new Map<unknown, THREE.Object3D>();
    for (const n of root.listNodes()) {
      const o = new THREE.Object3D();
      o.position.fromArray(n.getTranslation());
      o.quaternion.fromArray(n.getRotation());
      o.scale.fromArray(n.getScale());
      nodeMap.set(n, o);
    }
    const sr = new THREE.Group();
    sr.position.set(0, offsetY, 0);
    sr.rotation.set(0, rotationY, 0);
    sr.scale.setScalar(scale);
    for (const n of root.listNodes()) {
      const p = n.getParentNode();
      if (p) nodeMap.get(p)!.add(nodeMap.get(n)!);
      else sr.add(nodeMap.get(n)!);
    }
    sr.updateMatrixWorld(true);
    const ibmArr = skin.getInverseBindMatrices()?.getArray();
    if (!ibmArr) {
      fail(`${species}: missing inverseBindMatrices`);
      return;
    }
    const sm = joints.map((j, i) =>
      nodeMap.get(j)!.matrixWorld.clone().multiply(new THREE.Matrix4().fromArray(ibmArr, i * 16)),
    );
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    const acc = new THREE.Vector3();
    const tmp = new THREE.Vector3();
    const va = [0, 0, 0];
    const ja = [0, 0, 0, 0];
    const wa = [0, 0, 0, 0];
    for (const m of root.listMeshes()) {
      for (const p of m.listPrimitives()) {
        const pos = p.getAttribute('POSITION');
        const jn = p.getAttribute('JOINTS_0');
        const wt = p.getAttribute('WEIGHTS_0');
        if (!pos || !jn || !wt) continue;
        for (let i = 0; i < pos.getCount(); i++) {
          pos.getElement(i, va);
          jn.getElement(i, ja);
          wt.getElement(i, wa);
          v.set(va[0]!, va[1]!, va[2]!);
          acc.set(0, 0, 0);
          for (let k = 0; k < 4; k++) {
            const w = wa[k]!;
            if (!w) continue;
            tmp.copy(v).applyMatrix4(sm[ja[k]!]!);
            acc.addScaledVector(tmp, w);
          }
          box.expandByPoint(acc);
        }
      }
    }
    if (box.min.y < -0.02 || box.min.y > 0.02) {
      fail(`${species}: rest bbox minY=${box.min.y.toFixed(4)} not grounded near 0`);
    }
    const sz = box.getSize(new THREE.Vector3());
    info.push(
      `${species}: ${(bytes / 1024).toFixed(1)} KB, ${triangles} tris, ${bones.length} mapped/${joints.length} skin joints, ${presets.length} presets, rest size=[${sz.x.toFixed(2)}, ${sz.y.toFixed(2)}, ${sz.z.toFixed(2)}] m (minY=${box.min.y.toFixed(4)})`,
    );
  }
}

async function main(): Promise<void> {
  await MeshoptDecoder.ready;
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

  for (const species of SPECIES) {
    await validateSpecies(io, species);
  }
}

main()
  .catch((err: unknown) => fail(`exception: ${err instanceof Error ? err.stack : String(err)}`))
  .finally(() => {
    for (const line of info) console.log(`  ${line}`);
    if (failures.length) {
      console.error(`validate-animals: FAIL (${failures.length})`);
      for (const f of failures) console.error(`  x ${f}`);
      process.exitCode = 1;
    } else {
      console.log('validate-animals: PASS');
    }
  });
