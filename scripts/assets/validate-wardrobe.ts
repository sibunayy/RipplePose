/**
 * Contract validator for the 15 MakeHuman Community CC0 1.0 wardrobe GLB assets
 * (7 clothing + hat in public/models/clothing/, 8 hairstyles in public/models/hair/)
 * and public/models/wardrobe.manifest.json.
 *
 * Run: node scripts/assets/validate-wardrobe.ts   (or: npm run validate:wardrobe)
 * Exits 0 when every check passes, 1 otherwise.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO, Primitive } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import * as THREE from 'three';

const MAX_BYTES_PER_FILE = 350 * 1024;
const MAX_TOTAL_BYTES = 2.5 * 1024 * 1024;
const MAX_TRIANGLES = 12000;
const GLB_MAGIC = 0x46546c67; // 'glTF'

interface ExpectedSpec {
  id: string;
  category: 'clothing' | 'hair';
  minYRange: [number, number];
  maxYRange: [number, number];
}

const EXPECTED_ITEMS: readonly ExpectedSpec[] = [
  { id: 'tee', category: 'clothing', minYRange: [0.68, 1.05], maxYRange: [1.35, 1.50] },
  { id: 'sweater', category: 'clothing', minYRange: [0.68, 1.05], maxYRange: [1.35, 1.50] },
  { id: 'jacket', category: 'clothing', minYRange: [0.68, 1.05], maxYRange: [1.35, 1.50] },
  { id: 'shorts', category: 'clothing', minYRange: [0.55, 0.82], maxYRange: [0.90, 1.12] },
  { id: 'pants', category: 'clothing', minYRange: [0.02, 0.20], maxYRange: [0.90, 1.12] },
  { id: 'skirt', category: 'clothing', minYRange: [0.02, 0.50], maxYRange: [0.90, 1.12] },
  { id: 'hat', category: 'clothing', minYRange: [1.48, 1.65], maxYRange: [1.62, 1.78] },
  { id: 'short-clean', category: 'hair', minYRange: [1.35, 1.55], maxYRange: [1.62, 1.76] },
  { id: 'short-messy', category: 'hair', minYRange: [1.35, 1.55], maxYRange: [1.62, 1.76] },
  { id: 'medium-clean', category: 'hair', minYRange: [1.20, 1.48], maxYRange: [1.62, 1.76] },
  { id: 'medium-messy', category: 'hair', minYRange: [1.20, 1.48], maxYRange: [1.62, 1.76] },
  { id: 'long-clean', category: 'hair', minYRange: [0.80, 1.25], maxYRange: [1.62, 1.76] },
  { id: 'long-messy', category: 'hair', minYRange: [0.80, 1.30], maxYRange: [1.62, 1.76] },
  { id: 'ponytail-short', category: 'hair', minYRange: [1.10, 1.45], maxYRange: [1.62, 1.76] },
  { id: 'ponytail-long', category: 'hair', minYRange: [0.85, 1.25], maxYRange: [1.62, 1.76] },
];

interface ManifestItem {
  id?: unknown;
  category?: unknown;
  path?: unknown;
  triangles?: unknown;
  bytes?: unknown;
  license?: unknown;
  source?: unknown;
  author?: unknown;
  sourceUrl?: unknown;
}

interface WardrobeManifest {
  version?: unknown;
  skeleton?: {
    jointCount?: unknown;
    jointNames?: unknown;
  };
  items?: ManifestItem[];
}

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = resolve(here, '../../public');
const modelsDir = resolve(publicDir, 'models');

const failures: string[] = [];
const fail = (msg: string) => failures.push(msg);
const info: string[] = [];

async function main(): Promise<void> {
  await MeshoptDecoder.ready;
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

  // Load mannequin.glb joint list as the authoritative skeleton reference
  const mannequinPath = resolve(modelsDir, 'mannequin.glb');
  if (!existsSync(mannequinPath)) {
    fail(`Missing reference mannequin GLB: ${mannequinPath}`);
    return;
  }
  const mannequinDoc = await io.read(mannequinPath);
  const mannequinSkin = mannequinDoc.getRoot().listSkins()[0];
  if (!mannequinSkin) {
    fail('Reference mannequin.glb missing skin');
    return;
  }
  const expectedJointNames = mannequinSkin.listJoints().map((j) => j.getName());

  // Validate wardrobe.manifest.json
  const manifestPath = resolve(modelsDir, 'wardrobe.manifest.json');
  if (!existsSync(manifestPath)) {
    fail(`Missing manifest: ${manifestPath}`);
    return;
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as WardrobeManifest;
  if (manifest.version !== 1) fail(`manifest.version=${String(manifest.version)} !== 1`);
  const manifestItems = Array.isArray(manifest.items) ? manifest.items : [];
  if (manifestItems.length !== EXPECTED_ITEMS.length) {
    fail(`manifest.items length=${manifestItems.length}, expected ${EXPECTED_ITEMS.length}`);
  }
  const manifestById = new Map(manifestItems.map((m) => [String(m.id ?? ''), m]));

  let totalBytes = 0;

  for (const spec of EXPECTED_ITEMS) {
    const relPath = `models/${spec.category}/${spec.id}.glb`;
    const glbPath = resolve(publicDir, relPath);
    const tag = `${spec.category}/${spec.id}`;

    if (!existsSync(glbPath)) {
      fail(`${tag}: missing GLB ${glbPath}`);
      continue;
    }

    const bytes = statSync(glbPath).size;
    totalBytes += bytes;
    if (bytes === 0) {
      fail(`${tag}: empty file`);
      continue;
    }
    if (bytes > MAX_BYTES_PER_FILE) {
      fail(`${tag}: size ${bytes} bytes exceeds ${MAX_BYTES_PER_FILE}`);
    }

    const header = readFileSync(glbPath).subarray(0, 4);
    if (header.length < 4 || header.readUInt32LE(0) !== GLB_MAGIC) {
      fail(`${tag}: invalid GLB magic`);
      continue;
    }

    const mItem = manifestById.get(spec.id);
    if (!mItem) {
      fail(`${tag}: missing entry in wardrobe.manifest.json`);
    } else {
      if (mItem.path !== relPath) fail(`${tag}: manifest path="${String(mItem.path)}" !== "${relPath}"`);
      if (mItem.license !== 'CC0 1.0 Universal') fail(`${tag}: manifest license="${String(mItem.license)}" !== "CC0 1.0 Universal"`);
      if (typeof mItem.author !== 'string' || !mItem.author) fail(`${tag}: manifest missing author`);
      if (typeof mItem.sourceUrl !== 'string' || !mItem.sourceUrl) fail(`${tag}: manifest missing sourceUrl`);
    }

    const doc = await io.read(glbPath);
    const root = doc.getRoot();

    const skins = root.listSkins();
    if (skins.length !== 1) {
      fail(`${tag}: expected 1 skin, found ${skins.length}`);
      continue;
    }
    const skin = skins[0]!;
    const joints = skin.listJoints();
    if (joints.length !== expectedJointNames.length) {
      fail(`${tag}: skin joint count=${joints.length}, expected ${expectedJointNames.length}`);
    } else {
      for (let j = 0; j < joints.length; j++) {
        if (joints[j]!.getName() !== expectedJointNames[j]) {
          fail(`${tag}: joint[${j}]="${joints[j]!.getName()}", expected "${expectedJointNames[j]}"`);
          break;
        }
      }
    }

    const meshNodes = root.listNodes().filter((n) => n.getMesh() !== null);
    if (meshNodes.length !== 1) {
      fail(`${tag}: expected 1 mesh node, found ${meshNodes.length}`);
    } else {
      const extras = meshNodes[0]!.getExtras() as { jointNames?: unknown };
      if (!Array.isArray(extras?.jointNames) || extras.jointNames.length !== expectedJointNames.length) {
        fail(`${tag}: mesh node extras.jointNames missing or wrong length`);
      }
    }

    if (root.listTextures().length !== 0) {
      fail(`${tag}: expected 0 textures, found ${root.listTextures().length}`);
    }
    if (root.listAnimations().length !== 0) {
      fail(`${tag}: expected 0 animations, found ${root.listAnimations().length}`);
    }

    for (const mat of root.listMaterials()) {
      if (Math.abs(mat.getMetallicFactor()) > 1e-4) {
        fail(`${tag}: material metallicFactor=${mat.getMetallicFactor()}, expected 0`);
      }
      if (Math.abs(mat.getRoughnessFactor() - 0.72) > 0.05) {
        fail(`${tag}: material roughnessFactor=${mat.getRoughnessFactor()}, expected ~0.72`);
      }
      if (!mat.getDoubleSided()) {
        fail(`${tag}: material must be doubleSided=true`);
      }
    }

    // Validate vertex attributes, skin weights & bind-pose bounding box
    const ibmArr = skin.getInverseBindMatrices()?.getArray();
    if (!ibmArr) {
      fail(`${tag}: missing inverseBindMatrices`);
      continue;
    }
    const sm = joints.map((j, i) =>
      new THREE.Matrix4()
        .fromArray(j.getWorldMatrix() as unknown as number[])
        .multiply(new THREE.Matrix4().fromArray(ibmArr, i * 16)),
    );

    let triangles = 0;
    let badVerts = 0;
    let badWeights = 0;
    const box = new THREE.Box3();
    const va = [0, 0, 0];
    const na = [0, 0, 0];
    const ja = [0, 0, 0, 0];
    const wa = [0, 0, 0, 0];
    const pv = new THREE.Vector3();
    const acc = new THREE.Vector3();
    const tmp = new THREE.Vector3();

    for (const mesh of root.listMeshes()) {
      for (const prim of mesh.listPrimitives()) {
        if (prim.getMode() !== Primitive.Mode.TRIANGLES) {
          fail(`${tag}: primitive mode ${prim.getMode()} is not TRIANGLES`);
        }
        const pos = prim.getAttribute('POSITION');
        const norm = prim.getAttribute('NORMAL');
        const jn = prim.getAttribute('JOINTS_0');
        const wt = prim.getAttribute('WEIGHTS_0');
        if (!pos || !norm || !jn || !wt) {
          fail(`${tag}: primitive missing POSITION/NORMAL/JOINTS_0/WEIGHTS_0`);
          continue;
        }
        const idx = prim.getIndices();
        triangles += (idx ? idx.getCount() : pos.getCount()) / 3;

        for (let i = 0; i < pos.getCount(); i++) {
          pos.getElement(i, va);
          norm.getElement(i, na);
          jn.getElement(i, ja);
          wt.getElement(i, wa);
          if (
            !Number.isFinite(va[0]) ||
            !Number.isFinite(va[1]) ||
            !Number.isFinite(va[2]) ||
            !Number.isFinite(na[0]) ||
            !Number.isFinite(na[1]) ||
            !Number.isFinite(na[2])
          ) {
            badVerts++;
            continue;
          }
          const wSum = wa[0]! + wa[1]! + wa[2]! + wa[3]!;
          if (
            !Number.isFinite(wSum) ||
            Math.abs(wSum - 1) > 0.02 ||
            wa.some((w) => w < -1e-4) ||
            ja.some((ji) => ji < 0 || ji >= joints.length)
          ) {
            badWeights++;
          }
          pv.set(va[0]!, va[1]!, va[2]!);
          acc.set(0, 0, 0);
          for (let k = 0; k < 4; k++) {
            const w = wa[k]!;
            if (!w) continue;
            tmp.copy(pv).applyMatrix4(sm[ja[k]!]!);
            acc.addScaledVector(tmp, w);
          }
          box.expandByPoint(acc);
        }
      }
    }

    if (triangles <= 0 || triangles > MAX_TRIANGLES) {
      fail(`${tag}: triangle count ${triangles} out of range (1..${MAX_TRIANGLES})`);
    }
    if (badVerts > 0) fail(`${tag}: ${badVerts} vertices with non-finite POSITION/NORMAL`);
    if (badWeights > 0) fail(`${tag}: ${badWeights} vertices with invalid JOINTS_0/WEIGHTS_0`);

    if (box.min.y < spec.minYRange[0] || box.min.y > spec.minYRange[1]) {
      fail(
        `${tag}: bbox minY=${box.min.y.toFixed(3)} outside expected [${spec.minYRange[0]}, ${spec.minYRange[1]}]`,
      );
    }
    if (box.max.y < spec.maxYRange[0] || box.max.y > spec.maxYRange[1]) {
      fail(
        `${tag}: bbox maxY=${box.max.y.toFixed(3)} outside expected [${spec.maxYRange[0]}, ${spec.maxYRange[1]}]`,
      );
    }

    info.push(
      `${tag.padEnd(24)} ${(bytes / 1024).toFixed(1).padStart(6)} KB  ${String(triangles).padStart(5)} tris  Y=[${box.min.y.toFixed(3)}, ${box.max.y.toFixed(3)}]`,
    );
  }

  if (totalBytes > MAX_TOTAL_BYTES) {
    fail(`total wardrobe GLB size ${totalBytes} bytes exceeds ${MAX_TOTAL_BYTES}`);
  }
  info.push(`TOTAL: ${(totalBytes / 1024).toFixed(1)} KB across ${EXPECTED_ITEMS.length} GLBs`);
}

main()
  .catch((err: unknown) => fail(`exception: ${err instanceof Error ? err.stack : String(err)}`))
  .finally(() => {
    for (const line of info) console.log(`  ${line}`);
    if (failures.length) {
      console.error(`validate-wardrobe: FAIL (${failures.length})`);
      for (const f of failures) console.error(`  x ${f}`);
      process.exitCode = 1;
    } else {
      console.log('validate-wardrobe: PASS');
    }
  });
