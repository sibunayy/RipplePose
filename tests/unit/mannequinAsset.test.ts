import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { applyBody } from '../../src/character/applyBody';
import { MANNEQUIN_RIG, createMannequinInstance, toBodyShape } from '../../src/character/mannequinAsset';
import { DEFAULT_BODY, RELAXED_POSE } from '../../src/doc/defaults';
import type { EngineBody, MhEngine } from '../../src/makehuman/client';
import type { EngineCore } from '../../src/makehuman/engineCore';
import { bodyShapeKey, bodyToInput } from '../../src/makehuman/body';
import { defaultMacroInfo } from '../../src/makehuman/macro';
import type { BodyParams } from '../../src/doc/types';
import type { HumanBone } from '../../src/rig/humanBones';
import { MH_PACK_DIR, computeBody, makeNodeEngine } from '../helpers/mhEngine';

const manifest = MANNEQUIN_RIG;
let engine: MhEngine;
let core: EngineCore;

beforeAll(async () => {
  if (!MH_PACK_DIR) return;
  ({ engine, core } = await makeNodeEngine(MH_PACK_DIR));
});

async function shapeOf(b: BodyParams) {
  const r: EngineBody = await computeBody(core, bodyToInput(b));
  return { shape: toBodyShape(bodyShapeKey(b), r), r };
}

function skinnedPositions(mesh: THREE.SkinnedMesh, indices: number[]): THREE.Vector3[] {
  mesh.updateWorldMatrix(true, false);
  mesh.skeleton.update();
  return indices.map((i) => mesh.getVertexPosition(i, new THREE.Vector3()));
}

const SAMPLE = Array.from({ length: 64 }, (_, i) => (i * 2017) % 13524);

describe.skipIf(!MH_PACK_DIR)('mannequin (MakeHuman engine) (needs MH_PACK_DIR)', () => {
  it('render topology: body + eyes, every vertex skinned to at most 4 bones summing to 1', () => {
    const t = engine.topology;
    expect(t.renderToMh.length).toBe(13524);
    expect(t.index.length).toBe(27036 * 3);
    expect(t.boneOrder.length).toBe(53);
    for (let v = 0; v < t.renderToMh.length; v++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += t.skinWeight[v * 4 + k]!;
      expect(Math.abs(s - 1)).toBeLessThan(1e-5);
    }
  });

  it('maps every VRM bone of the old rig onto the engine skeleton', () => {
    const inst = createMannequinInstance(engine);
    expect(inst.boneByHuman.size).toBe(Object.keys(manifest.bones).length);
    expect(inst.skeleton.bones.map((b) => b.name)).toEqual(engine.topology.boneOrder);
  });

  /**
   * The skeleton must keep the old mannequin's bone frames: saved poses, hand shapes and joint
   * limits are rotations in those frames (jointLimits/ikSolver tests use that file as reference).
   */
  it('the engine skeleton equals the pre-engine mannequin skeleton built from the same body', async () => {
    const buf = readFileSync(fileURLToPath(new URL('../../scripts/assets/reference/mannequin-v6.glb', import.meta.url)));
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
    gltf.scene.updateMatrixWorld(true);
    const old = new Map<string, THREE.Object3D>();
    gltf.scene.traverse((o) => {
      if ((o as THREE.Bone).isBone) old.set(o.name, o);
    });
    // The old file was built with race exactly 1/3 each; MPFB's default (what the app uses) is 0.33,
    // which moves finger tips by up to 0.6 mm. Compare like with like.
    const macro = defaultMacroInfo();
    macro.race = { asian: 1 / 3, caucasian: 1 / 3, african: 1 / 3 };
    const inst = createMannequinInstance({ ...engine, neutral: await computeBody(core, { macro, details: [] }) });
    inst.root.updateMatrixWorld(true);
    expect(old.size).toBe(inst.skeleton.bones.length);
    let worstMm = 0;
    let worstDeg = 0;
    for (const bone of inst.skeleton.bones) {
      const o = old.get(bone.name)!;
      expect(o, bone.name).toBeDefined();
      const a = new THREE.Vector3(), qa = new THREE.Quaternion(), b = new THREE.Vector3(), qb = new THREE.Quaternion(), s = new THREE.Vector3();
      bone.matrixWorld.decompose(a, qa, s);
      o.matrixWorld.decompose(b, qb, s);
      worstMm = Math.max(worstMm, a.distanceTo(b) * 1000);
      worstDeg = Math.max(worstDeg, THREE.MathUtils.radToDeg(qa.angleTo(qb)));
    }
    expect(worstMm).toBeLessThan(0.01); // measured 0.0007 mm
    expect(worstDeg).toBeLessThan(0.05); // measured 0.024° (old file's float rounding on short finger bones)
  });

  it('instances do not share a skeleton, inverse bind matrices or geometry', async () => {
    const a = createMannequinInstance(engine);
    const b = createMannequinInstance(engine);
    expect(a.skeleton).not.toBe(b.skeleton);
    expect(a.skeleton.boneInverses).not.toBe(b.skeleton.boneInverses);
    expect(a.boneByHuman.get('leftHand')).not.toBe(b.boneByHuman.get('leftHand'));
    const child = await shapeOf({ ...DEFAULT_BODY, age: 0.1 });
    const old = await shapeOf({ ...DEFAULT_BODY, age: 1 });
    applyBody(a.skeleton, a.bind, manifest, DEFAULT_BODY, {}, undefined, child.shape);
    const before = b.skeleton.boneInverses[5]!.clone();
    applyBody(a.skeleton, a.bind, manifest, DEFAULT_BODY, {}, undefined, old.shape);
    expect(b.skeleton.boneInverses[5]!.equals(before)).toBe(true);
    expect(b.mesh.geometry).not.toBe(a.mesh.geometry);
    expect(b.mesh.geometry.getAttribute('position')).not.toBe(a.mesh.geometry.getAttribute('position'));
    expect(a.mesh.frustumCulled).toBe(false);
    expect(a.mesh.castShadow && a.mesh.receiveShadow).toBe(true);

    // What Mannequin's unmount cleanup does for the instance that is going away.
    const bPos = b.mesh.geometry.getAttribute('position');
    (a.mesh.material as THREE.Material).dispose();
    a.mesh.geometry.dispose();
    a.skeleton.dispose();
    expect(b.mesh.geometry.getAttribute('position')).toBe(bPos);
    expect(b.mesh.geometry.getIndex()!.count).toBe(27036 * 3);
  });

  it('a new body: joints at the engine heads and the bind-pose skin equals the engine mesh', async () => {
    const inst = createMannequinInstance(engine);
    const { shape, r } = await shapeOf({ ...DEFAULT_BODY, gender: 1, muscle: 1, weight: 0.2, height: 0.9 });
    applyBody(inst.skeleton, inst.bind, manifest, DEFAULT_BODY, {}, undefined, shape);
    inst.root.updateMatrixWorld(true);
    inst.skeleton.bones.forEach((bone, i) => {
      const p = bone.getWorldPosition(new THREE.Vector3());
      expect(p.distanceTo(new THREE.Vector3(r.heads[i * 3], r.heads[i * 3 + 1], r.heads[i * 3 + 2]))).toBeLessThan(1e-5);
    });
    const skinned = skinnedPositions(inst.mesh, SAMPLE);
    SAMPLE.forEach((v, i) => {
      const e = new THREE.Vector3(r.positions[v * 3], r.positions[v * 3 + 1], r.positions[v * 3 + 2]);
      expect(skinned[i]!.distanceTo(e)).toBeLessThan(1e-5);
    });
  });

  it('back to the neutral body restores the neutral mesh and joints', async () => {
    const inst = createMannequinInstance(engine);
    applyBody(inst.skeleton, inst.bind, manifest, DEFAULT_BODY, {}, undefined, (await shapeOf({ ...DEFAULT_BODY, age: 0 })).shape);
    applyBody(inst.skeleton, inst.bind, manifest, DEFAULT_BODY, {}, undefined, toBodyShape(bodyShapeKey(DEFAULT_BODY), engine.neutral));
    const baked = inst.mesh.geometry.getAttribute('position').array;
    let maxErr = 0;
    for (let i = 0; i < baked.length; i++) maxErr = Math.max(maxErr, Math.abs(baked[i]! - engine.neutral.positions[i]!));
    expect(maxErr).toBeLessThan(1e-5);
    const fresh = createMannequinInstance(engine);
    for (const [h, bone] of inst.boneByHuman) {
      expect(bone.position.distanceTo(fresh.boneByHuman.get(h)!.position)).toBeLessThan(1e-5);
    }
  });

  /**
   * Continuity across the elbows and knees under the chibi proportion layer: edges stay short
   * and no triangle in the joint region turns its face over.
   */
  it('chibi limbs have no seam: edges across elbows/knees stay < 1.5× neutral and no triangle folds over', () => {
    const inst = createMannequinInstance(engine);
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
    const neutral = toBodyShape(bodyShapeKey(DEFAULT_BODY), engine.neutral);
    applyBody(inst.skeleton, inst.bind, manifest, DEFAULT_BODY, {}, undefined, neutral);
    const before = measure();
    applyBody(inst.skeleton, inst.bind, manifest, { ...DEFAULT_BODY, style: 'chibi', styleAmount: 1 }, {}, undefined, neutral);
    const chibi = measure();
    before.forEach((n, j) => {
      expect(n.maxEdge).toBeGreaterThan(0);
      expect(chibi[j]!.maxEdge).toBeLessThan(1.5 * n.maxEdge);
      const flips = n.normals.filter((nn, i) => nn.dot(chibi[j]!.normals[i]!) < 0).length;
      expect(flips).toBe(0);
    });
  });

  it('relaxed pose puts both hands below shoulders and at the sides', () => {
    const inst = createMannequinInstance(engine);
    applyBody(inst.skeleton, inst.bind, manifest, DEFAULT_BODY, RELAXED_POSE, undefined, toBodyShape('n', engine.neutral));
    inst.root.updateMatrixWorld(true);
    const wp = (b: HumanBone) => inst.boneByHuman.get(b)!.getWorldPosition(new THREE.Vector3());
    for (const side of ['left', 'right'] as const) {
      const hand = wp(`${side}Hand`);
      const shoulder = wp(`${side}UpperArm`);
      expect(hand.y).toBeLessThan(shoulder.y - 0.25);
      expect(Math.abs(hand.x)).toBeLessThan(Math.abs(shoulder.x) + 0.25);
    }
    expect(wp('leftHand').y).toBeLessThan(0.9);
    expect(wp('leftHand').x).toBeGreaterThan(0.1);
    expect(wp('rightHand').x).toBeLessThan(-0.1);
  });
});
