import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { applyBody, type RigManifest } from '../../src/character/applyBody';
import { createMannequinInstance, prepareMannequinSource } from '../../src/character/mannequinAsset';
import { DEFAULT_BODY, RELAXED_POSE } from '../../src/doc/defaults';
import type { HumanBone } from '../../src/rig/humanBones';

const modelsDir = fileURLToPath(new URL('../../public/models/', import.meta.url));
const manifest = JSON.parse(readFileSync(modelsDir + 'mannequin.rig.json', 'utf8')) as RigManifest;

async function loadScene(): Promise<THREE.Group> {
  const buf = readFileSync(modelsDir + 'mannequin.glb');
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
  return gltf.scene;
}

function skinnedMeshOf(root: THREE.Object3D): THREE.SkinnedMesh {
  let mesh: THREE.SkinnedMesh | undefined;
  root.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh;
  });
  return mesh!;
}

function skinnedPositions(mesh: THREE.SkinnedMesh, indices: number[]): THREE.Vector3[] {
  mesh.updateWorldMatrix(true, false);
  mesh.skeleton.update();
  return indices.map((i) => mesh.getVertexPosition(i, new THREE.Vector3()));
}

const SAMPLE = Array.from({ length: 64 }, (_, i) => (i * 2017) % 12928);

let source: THREE.Group;
let rawSkinned: THREE.Vector3[];

beforeAll(async () => {
  source = await loadScene();
  rawSkinned = skinnedPositions(skinnedMeshOf(source), SAMPLE);
  prepareMannequinSource(source);
});

describe('mannequin asset', () => {
  it('dequantising the source keeps skinned rest positions and is idempotent', () => {
    const mesh = skinnedMeshOf(source);
    expect(mesh.geometry.getAttribute('position').array).toBeInstanceOf(Float32Array);
    prepareMannequinSource(source);
    const after = skinnedPositions(mesh, SAMPLE);
    after.forEach((p, i) => expect(p.distanceTo(rawSkinned[i]!)).toBeLessThan(1e-5));
    // Bind-space geometry is now in metres: inverse bind = inverse(bone world).
    const sk = mesh.skeleton;
    const d = sk.bones[3]!.matrixWorld.clone().multiply(sk.boneInverses[3]!);
    const identity = new THREE.Matrix4().elements;
    d.elements.forEach((v, i) => expect(v).toBeCloseTo(identity[i]!, 5));
  });

  it('instances do not share a skeleton or inverse bind matrices', () => {
    const a = createMannequinInstance(source, manifest);
    const b = createMannequinInstance(source, manifest);
    expect(a.skeleton).not.toBe(b.skeleton);
    expect(a.skeleton.boneInverses).not.toBe(b.skeleton.boneInverses);
    expect(a.boneByHuman.get('leftHand')).not.toBe(b.boneByHuman.get('leftHand'));
    expect(a.boneByHuman.size).toBe(Object.keys(manifest.bones).length);
    applyBody(a.skeleton, a.bind, manifest, { ...DEFAULT_BODY, age: 0 }, {});
    const before = b.skeleton.boneInverses[5]!.clone();
    applyBody(a.skeleton, a.bind, manifest, { ...DEFAULT_BODY, age: 1 }, {});
    expect(b.skeleton.boneInverses[5]!.equals(before)).toBe(true);
    expect(b.mesh.geometry.getAttribute('position')).not.toBe(a.mesh.geometry.getAttribute('position'));
    expect(a.mesh.frustumCulled).toBe(false);
    expect(a.mesh.castShadow && a.mesh.receiveShadow).toBe(true);
  });

  it('each instance owns its geometry, so unmounting one cannot blank another', () => {
    const a = createMannequinInstance(source, manifest);
    const b = createMannequinInstance(source, manifest);
    expect(a.mesh.geometry).not.toBe(b.mesh.geometry);
    expect(a.mesh.geometry.getIndex()).not.toBe(b.mesh.geometry.getIndex());
    expect(a.mesh.geometry.getAttribute('skinWeight')).not.toBe(b.mesh.geometry.getAttribute('skinWeight'));

    const bPos = b.mesh.geometry.getAttribute('position');
    const bCount = bPos.count;
    expect(bCount).toBeGreaterThan(0);

    // What Mannequin's unmount cleanup does for the instance that is going away.
    (a.mesh.material as THREE.Material).dispose();
    a.mesh.geometry.dispose();
    a.skeleton.dispose();

    expect(b.mesh.geometry.getAttribute('position')).toBe(bPos);
    expect(b.mesh.geometry.getAttribute('position').count).toBe(bCount);
    expect(b.mesh.geometry.getIndex()!.count).toBeGreaterThan(0);
    expect(b.mesh.geometry.getAttribute('skinIndex').count).toBe(bCount);
  });

  it('child body: joints follow jointOffsets and bind-pose skin equals the morphed mesh', () => {
    const inst = createMannequinInstance(source, manifest);
    const restElbow = inst.boneByHuman.get('leftLowerArm')!.getWorldPosition(new THREE.Vector3());
    applyBody(inst.skeleton, inst.bind, manifest, { ...DEFAULT_BODY, age: 0 }, {});
    const off = manifest.jointOffsets.child!.leftLowerArm!;
    const elbow = inst.boneByHuman.get('leftLowerArm')!.getWorldPosition(new THREE.Vector3());
    expect(elbow.distanceTo(restElbow.clone().add(new THREE.Vector3(...off)))).toBeLessThan(1e-4);

    // The source keeps the float base + morphs; the instance has them baked into its bind geometry.
    const src = skinnedMeshOf(source);
    const pos = src.geometry.getAttribute('position');
    const delta = src.geometry.morphAttributes.position![src.morphTargetDictionary!.child!]!;
    const skinned = skinnedPositions(inst.mesh, SAMPLE);
    SAMPLE.forEach((v, i) => {
      const expected = new THREE.Vector3().fromBufferAttribute(pos, v).add(new THREE.Vector3().fromBufferAttribute(delta, v));
      expect(skinned[i]!.distanceTo(expected)).toBeLessThan(1e-4);
    });
  });

  it('bake is a no-op on neutral body: positions equal base within 1e-5', () => {
    const inst = createMannequinInstance(source, manifest);
    applyBody(inst.skeleton, inst.bind, manifest, { ...DEFAULT_BODY, age: 0 }, {});
    applyBody(inst.skeleton, inst.bind, manifest, DEFAULT_BODY, {});
    const base = skinnedMeshOf(source).geometry.getAttribute('position').array;
    const baked = inst.mesh.geometry.getAttribute('position').array;
    let maxErr = 0;
    for (let i = 0; i < base.length; i++) maxErr = Math.max(maxErr, Math.abs(baked[i]! - base[i]!));
    expect(maxErr).toBeLessThan(1e-5);
    // Joints are back at rest too.
    const fresh = createMannequinInstance(source, manifest);
    for (const [h, bone] of inst.boneByHuman) {
      expect(bone.position.distanceTo(fresh.boneByHuman.get(h)!.position)).toBeLessThan(1e-6);
    }
  });

  /**
   * Continuity across the elbows and knees. Edge length alone misses the old seam (the
   * translate-without-re-bind pipeline gave a 1.22× ratio but folded the skin), so we also check
   * that no triangle in the joint region turns its face over: the old pipeline flipped 164 of
   * 1134 left-elbow triangles, the bake flips none.
   */
  it('chibi limbs have no seam: edges across elbows/knees stay < 1.5× neutral and no triangle folds over', () => {
    const inst = createMannequinInstance(source, manifest);
    const geo = inst.mesh.geometry;
    const pos = geo.getAttribute('position');
    const idx = geo.index!.array;
    const si = geo.getAttribute('skinIndex');
    const sw = geo.getAttribute('skinWeight');
    const dom = new Int32Array(pos.count).map((_, v) => {
      let best = -1;
      let bw = -1;
      for (let c = 0; c < 4; c++) {
        const w = sw.getComponent(v, c);
        if (w > bw) (bw = w), (best = si.getComponent(v, c));
      }
      return best;
    });
    const boneIdx = (h: HumanBone) => inst.skeleton.bones.indexOf(inst.boneByHuman.get(h)!);
    const joints: [HumanBone, HumanBone][] = [
      ['leftUpperArm', 'leftLowerArm'],
      ['rightUpperArm', 'rightLowerArm'],
      ['leftUpperLeg', 'leftLowerLeg'],
      ['rightUpperLeg', 'rightLowerLeg'],
    ];
    const measure = () => {
      const p = (i: number) => new THREE.Vector3().fromBufferAttribute(pos, i);
      return joints.map(([u, l]) => {
        const a = boneIdx(u);
        const b = boneIdx(l);
        let maxEdge = 0;
        const normals: THREE.Vector3[] = [];
        for (let t = 0; t < idx.length; t += 3) {
          const vs = [idx[t]!, idx[t + 1]!, idx[t + 2]!];
          const ds = vs.map((v) => dom[v]!);
          if (!ds.some((d) => d === a || d === b)) continue;
          const [p0, p1, p2] = vs.map(p) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
          normals.push(p1.clone().sub(p0).cross(p2.clone().sub(p0)).normalize());
          for (let e = 0; e < 3; e++) {
            const [da, db] = [ds[e], ds[(e + 1) % 3]];
            if ((da === a && db === b) || (da === b && db === a)) {
              maxEdge = Math.max(maxEdge, p(vs[e]!).distanceTo(p(vs[(e + 1) % 3]!)));
            }
          }
        }
        return { maxEdge, normals };
      });
    };
    applyBody(inst.skeleton, inst.bind, manifest, DEFAULT_BODY, {});
    const neutral = measure();
    applyBody(inst.skeleton, inst.bind, manifest, { ...DEFAULT_BODY, style: 'chibi', styleAmount: 1 }, {});
    const chibi = measure();
    neutral.forEach((n, j) => {
      expect(n.maxEdge).toBeGreaterThan(0);
      expect(chibi[j]!.maxEdge).toBeLessThan(1.5 * n.maxEdge);
      const flips = n.normals.filter((nn, i) => nn.dot(chibi[j]!.normals[i]!) < 0).length;
      expect(flips).toBe(0);
    });
  });

  it('relaxed pose puts both hands below shoulders and at the sides', () => {
    const inst = createMannequinInstance(source, manifest);
    applyBody(inst.skeleton, inst.bind, manifest, DEFAULT_BODY, RELAXED_POSE);
    inst.root.updateMatrixWorld(true);
    const wp = (b: HumanBone) => inst.boneByHuman.get(b)!.getWorldPosition(new THREE.Vector3());
    for (const side of ['left', 'right'] as const) {
      const hand = wp(`${side}Hand`);
      const shoulder = wp(`${side}UpperArm`);
      expect(hand.y).toBeLessThan(shoulder.y - 0.25);
      expect(Math.abs(hand.x)).toBeLessThan(Math.abs(shoulder.x) + 0.25);
    }
    // Relaxed, not just "below": hands hang near the hips rather than out in an A-pose.
    expect(wp('leftHand').y).toBeLessThan(0.9);
    expect(wp('leftHand').x).toBeGreaterThan(0.1);
    expect(wp('rightHand').x).toBeLessThan(-0.1);
  });
});
