/**
 * Contract validator for the 14 CC0 1.0 3D prop GLB assets in public/models/props/
 * and public/models/props.manifest.json.
 *
 * Run: node scripts/assets/validate-props.ts   (or: npm run validate:props)
 * Exits 0 when every check passes, 1 otherwise.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO, Primitive } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import * as THREE from 'three';

const MAX_BYTES_PER_FILE = 45 * 1024;
const MAX_TOTAL_BYTES = 350 * 1024;
const MAX_TRIANGLES = 3000;
const GLB_MAGIC = 0x46546c67; // 'glTF'

interface ExpectedPropSpec {
  id: string;
  pivotKind: 'grip' | 'floor';
  /** Expected major-dimension or height range [min, max] in metres. */
  heightRange: [number, number];
  /** Expected max-extent (max of width/height/depth) range [min, max] in metres. */
  maxDimRange: [number, number];
}

const EXPECTED_PROPS: readonly ExpectedPropSpec[] = [
  // Weapons (5)
  { id: 'sword', pivotKind: 'grip', heightRange: [0.85, 1.05], maxDimRange: [0.85, 1.05] },
  { id: 'shield', pivotKind: 'grip', heightRange: [0.5, 0.66], maxDimRange: [0.5, 0.66] },
  { id: 'staff', pivotKind: 'grip', heightRange: [1.5, 1.8], maxDimRange: [1.5, 1.8] },
  { id: 'bow', pivotKind: 'grip', heightRange: [1.05, 1.25], maxDimRange: [1.05, 1.25] },
  { id: 'pistol', pivotKind: 'grip', heightRange: [0.14, 0.24], maxDimRange: [0.2, 0.28] },
  // Hold / Everyday (5)
  { id: 'cup', pivotKind: 'grip', heightRange: [0.09, 0.14], maxDimRange: [0.11, 0.19] },
  { id: 'phone', pivotKind: 'grip', heightRange: [0.13, 0.17], maxDimRange: [0.13, 0.17] },
  { id: 'book', pivotKind: 'grip', heightRange: [0.19, 0.26], maxDimRange: [0.19, 0.26] },
  { id: 'bag', pivotKind: 'grip', heightRange: [0.32, 0.44], maxDimRange: [0.36, 0.54] },
  { id: 'umbrella', pivotKind: 'grip', heightRange: [0.75, 0.95], maxDimRange: [0.75, 0.95] },
  // Furniture (4)
  { id: 'chair', pivotKind: 'floor', heightRange: [0.8, 0.96], maxDimRange: [0.8, 0.96] },
  { id: 'table', pivotKind: 'floor', heightRange: [0.7, 0.82], maxDimRange: [1.0, 1.25] },
  { id: 'stool', pivotKind: 'floor', heightRange: [0.44, 0.54], maxDimRange: [0.44, 0.54] },
  { id: 'bench', pivotKind: 'floor', heightRange: [0.44, 0.86], maxDimRange: [1.1, 1.4] },
];

interface ManifestPropEntry {
  id?: unknown;
  file?: unknown;
  triangles?: unknown;
  bytes?: unknown;
  bbox?: {
    min?: unknown;
    max?: unknown;
    size?: unknown;
  };
  pivotKind?: unknown;
  sourceName?: unknown;
  sourceUrl?: unknown;
  author?: unknown;
  licence?: unknown;
}

interface PropsManifest {
  version?: unknown;
  totalBytes?: unknown;
  props?: ManifestPropEntry[];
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

  // Validate props.manifest.json
  const manifestPath = resolve(modelsDir, 'props.manifest.json');
  if (!existsSync(manifestPath)) {
    fail(`Missing manifest: ${manifestPath}`);
    return;
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as PropsManifest;
  if (manifest.version !== 1) {
    fail(`manifest.version=${String(manifest.version)} !== 1`);
  }
  const manifestProps = Array.isArray(manifest.props) ? manifest.props : [];
  if (manifestProps.length !== EXPECTED_PROPS.length) {
    fail(`manifest.props length=${manifestProps.length}, expected ${EXPECTED_PROPS.length}`);
  }
  const manifestById = new Map(manifestProps.map((m) => [String(m.id ?? ''), m]));

  let totalBytes = 0;

  for (const spec of EXPECTED_PROPS) {
    const relPath = `models/props/${spec.id}.glb`;
    const glbPath = resolve(publicDir, relPath);
    const tag = `props/${spec.id}`;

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
      fail(`${tag}: size ${bytes} bytes exceeds ${MAX_BYTES_PER_FILE} bytes (45 KB)`);
    }

    const header = readFileSync(glbPath).subarray(0, 4);
    if (header.length < 4 || header.readUInt32LE(0) !== GLB_MAGIC) {
      fail(`${tag}: invalid GLB magic`);
      continue;
    }

    const mItem = manifestById.get(spec.id);
    if (!mItem) {
      fail(`${tag}: missing entry in props.manifest.json`);
    } else {
      if (mItem.file !== relPath) {
        fail(`${tag}: manifest file="${String(mItem.file)}" !== "${relPath}"`);
      }
      if (mItem.pivotKind !== spec.pivotKind) {
        fail(`${tag}: manifest pivotKind="${String(mItem.pivotKind)}" !== "${spec.pivotKind}"`);
      }
      if (mItem.licence !== 'CC0 1.0 Universal') {
        fail(`${tag}: manifest licence="${String(mItem.licence)}" !== "CC0 1.0 Universal"`);
      }
      if (typeof mItem.author !== 'string' || !mItem.author) {
        fail(`${tag}: manifest missing author`);
      }
      if (typeof mItem.sourceName !== 'string' || !mItem.sourceName) {
        fail(`${tag}: manifest missing sourceName`);
      }
      if (typeof mItem.sourceUrl !== 'string' || !mItem.sourceUrl) {
        fail(`${tag}: manifest missing sourceUrl`);
      }
      if (mItem.bytes !== bytes) {
        fail(`${tag}: manifest bytes=${String(mItem.bytes)} !== actual ${bytes}`);
      }
    }

    const doc = await io.read(glbPath);
    const root = doc.getRoot();

    if (root.listTextures().length !== 0) {
      fail(`${tag}: expected 0 textures, found ${root.listTextures().length}`);
    }
    if (root.listAnimations().length !== 0) {
      fail(`${tag}: expected 0 animations, found ${root.listAnimations().length}`);
    }
    if (root.listCameras().length !== 0) {
      fail(`${tag}: expected 0 cameras, found ${root.listCameras().length}`);
    }

    const materials = root.listMaterials();
    if (materials.length === 0) {
      fail(`${tag}: expected at least 1 material, found 0`);
    }
    for (const mat of materials) {
      if (Math.abs(mat.getMetallicFactor()) > 1e-4) {
        fail(`${tag}: material "${mat.getName()}" metallicFactor=${mat.getMetallicFactor()}, expected 0`);
      }
      if (Math.abs(mat.getRoughnessFactor() - 0.72) > 0.05) {
        fail(`${tag}: material "${mat.getName()}" roughnessFactor=${mat.getRoughnessFactor()}, expected ~0.72`);
      }
    }

    // Validate vertex attributes & world-space bounding box
    let triangles = 0;
    let badVerts = 0;
    const box = new THREE.Box3();
    const va = [0, 0, 0];
    const na = [0, 0, 0];
    const pv = new THREE.Vector3();

    for (const node of root.listNodes()) {
      const mesh = node.getMesh();
      if (!mesh) continue;
      const wm = new THREE.Matrix4().fromArray(node.getWorldMatrix() as unknown as number[]);
      for (const prim of mesh.listPrimitives()) {
        if (prim.getMode() !== Primitive.Mode.TRIANGLES) {
          fail(`${tag}: primitive mode ${prim.getMode()} is not TRIANGLES`);
        }
        const pos = prim.getAttribute('POSITION');
        const norm = prim.getAttribute('NORMAL');
        if (!pos || !norm) {
          fail(`${tag}: primitive missing POSITION or NORMAL`);
          continue;
        }
        const idx = prim.getIndices();
        triangles += (idx ? idx.getCount() : pos.getCount()) / 3;

        for (let i = 0; i < pos.getCount(); i++) {
          pos.getElement(i, va);
          norm.getElement(i, na);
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
          const nLen = Math.hypot(na[0]!, na[1]!, na[2]!);
          if (nLen < 0.01) {
            badVerts++;
            continue;
          }
          pv.set(va[0]!, va[1]!, va[2]!).applyMatrix4(wm);
          box.expandByPoint(pv);
        }
      }
    }

    const triRounded = Math.round(triangles);
    if (triRounded <= 0 || triRounded > MAX_TRIANGLES) {
      fail(`${tag}: triangle count ${triRounded} out of range (1..${MAX_TRIANGLES})`);
    }
    if (mItem && mItem.triangles !== triRounded) {
      fail(`${tag}: manifest triangles=${String(mItem.triangles)} !== actual ${triRounded}`);
    }
    if (badVerts > 0) {
      fail(`${tag}: ${badVerts} vertices with non-finite POSITION/NORMAL or zero normal`);
    }

    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    const maxDim = Math.max(size.x, size.y, size.z);

    if (size.y < spec.heightRange[0] || size.y > spec.heightRange[1]) {
      fail(
        `${tag}: height=${size.y.toFixed(3)} m outside expected [${spec.heightRange[0]}, ${spec.heightRange[1]}]`,
      );
    }
    if (maxDim < spec.maxDimRange[0] || maxDim > spec.maxDimRange[1]) {
      fail(
        `${tag}: maxDim=${maxDim.toFixed(3)} m outside expected [${spec.maxDimRange[0]}, ${spec.maxDimRange[1]}]`,
      );
    }

    if (spec.pivotKind === 'floor') {
      if (Math.abs(box.min.y) > 0.005) {
        fail(`${tag}: floor prop minY=${box.min.y.toFixed(4)} (expected ~0)`);
      }
      if (Math.abs(center.x) > 0.01 || Math.abs(center.z) > 0.01) {
        fail(
          `${tag}: floor prop center X/Z=(${center.x.toFixed(4)}, ${center.z.toFixed(4)}) not centered at 0`,
        );
      }
    } else {
      // Grip origin (0, 0, 0) should lie within or immediately adjacent to the prop bounding box
      const pad = 0.03;
      if (
        box.min.x - pad > 0 ||
        box.max.x + pad < 0 ||
        box.min.y - pad > 0 ||
        box.max.y + pad < 0 ||
        box.min.z - pad > 0 ||
        box.max.z + pad < 0
      ) {
        fail(
          `${tag}: grip origin (0,0,0) far outside bbox min=(${box.min.x.toFixed(3)},${box.min.y.toFixed(3)},${box.min.z.toFixed(3)}) max=(${box.max.x.toFixed(3)},${box.max.y.toFixed(3)},${box.max.z.toFixed(3)})`,
        );
      }
    }

    info.push(
      `${tag.padEnd(16)} ${(bytes / 1024).toFixed(1).padStart(5)} KB  ${String(triRounded).padStart(4)} tris  ${spec.pivotKind.padEnd(5)}  size=(${size.x.toFixed(3)}, ${size.y.toFixed(3)}, ${size.z.toFixed(3)})  minY=${box.min.y.toFixed(3)}`,
    );
  }

  if (totalBytes > MAX_TOTAL_BYTES) {
    fail(`total prop GLB size ${totalBytes} bytes exceeds ${MAX_TOTAL_BYTES} bytes (350 KB)`);
  }
  info.push(`TOTAL: ${(totalBytes / 1024).toFixed(1)} KB across ${EXPECTED_PROPS.length} prop GLBs`);
}

main()
  .catch((err: unknown) => fail(`exception: ${err instanceof Error ? err.stack : String(err)}`))
  .finally(() => {
    for (const line of info) console.log(`  ${line}`);
    if (failures.length) {
      console.error(`validate-props: FAIL (${failures.length})`);
      for (const f of failures) console.error(`  x ${f}`);
      process.exitCode = 1;
    } else {
      console.log('validate-props: PASS');
    }
  });
