import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { applyBody, captureBindData, getFootSoleOffset, type BodyShape, type RigManifest } from '../../src/character/applyBody';
import { DEFAULT_BODY } from '../../src/doc/defaults';
import type { Quat, Vec3 } from '../../src/doc/types';

/**
 * Synthetic 3-bone chain A → B → C (hips → spine → leftHand). B is rotated 90° about Z so
 * C's local +Y points along world −X: rest world positions A (0,0,0), B (0,1,0), C (−1,1,0).
 * One vertex at (−0.9, 1, 0) is skinned 100% to C. The rig sits under a translated, rotated
 * parent so bind-matrix handling is exercised. A `BodyShape` stands in for an engine result.
 */
function makeRig() {
  const world = new THREE.Group();
  world.position.set(2, 0.5, -1);
  world.rotation.y = 0.7;
  const root = new THREE.Group();
  world.add(root);

  const a = new THREE.Bone();
  a.name = 'A';
  const b = new THREE.Bone();
  b.name = 'B';
  b.position.set(0, 1, 0);
  b.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
  const c = new THREE.Bone();
  c.name = 'C';
  c.position.set(0, 1, 0);
  a.add(b);
  b.add(c);
  root.add(a);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.9, 1, 0], 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1], 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([2, 0, 0, 0], 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0], 4));
  const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshBasicMaterial());
  root.add(mesh);
  world.updateMatrixWorld(true);
  const skel = new THREE.Skeleton([a, b, c]);
  mesh.bind(skel);

  const manifest: RigManifest = { version: 1, bones: { hips: 'A', spine: 'B', leftHand: 'C' } };
  const bind = captureBindData(root, skel, [mesh]);
  return { world, root, a, b, c, mesh, skel, manifest, bind };
}

/** A body whose vertex is (vx, 1, 0) and whose joints are the given heads (A, B, C). */
function shape(key: string, vx: number, heads: [Vec3, Vec3, Vec3]): BodyShape {
  return {
    key,
    positions: new Float32Array([vx, 1, 0]),
    normals: new Float32Array([0, 0, 1]),
    heads: new Float32Array(heads.flat()),
  };
}

/** The engine moved C 0.3 towards B and the vertex with it. */
const SHORT_ARM = shape('short-arm', -0.6, [[0, 0, 0], [0, 1, 0], [-0.7, 1, 0]]);

/** World position expressed in the rig root's space (where the engine's heads live). */
function modelPos(root: THREE.Object3D, o: THREE.Object3D): THREE.Vector3 {
  root.updateWorldMatrix(true, true);
  return root.worldToLocal(o.getWorldPosition(new THREE.Vector3()));
}

function vertex(mesh: THREE.SkinnedMesh): THREE.Vector3 {
  mesh.updateWorldMatrix(true, false);
  mesh.skeleton.update();
  return mesh.getVertexPosition(0, new THREE.Vector3());
}

const zQuat = (rad: number): Quat => {
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), rad);
  return [q.x, q.y, q.z, q.w];
};

describe('applyBody', () => {
  it('bakes the engine body into the bind geometry and re-binds at its joints', () => {
    const r = makeRig();
    const res = applyBody(r.skel, r.bind, r.manifest, DEFAULT_BODY, {}, undefined, SHORT_ARM);
    expect(res.rebaked).toBe(true);
    expect(r.mesh.morphTargetInfluences).toBeUndefined();
    const baked = new THREE.Vector3().fromBufferAttribute(r.mesh.geometry.getAttribute('position'), 0);
    expect(baked.distanceTo(new THREE.Vector3(-0.6, 1, 0))).toBeLessThan(1e-6);
    expect(modelPos(r.root, r.c).distanceTo(new THREE.Vector3(-0.7, 1, 0))).toBeLessThan(1e-5);
    // Without a re-bind the moved joint would drag the vertex another 0.3 along.
    expect(vertex(r.mesh).distanceTo(new THREE.Vector3(-0.6, 1, 0))).toBeLessThan(1e-5);
    // The figure's own geometry: the shared source stays the rest mesh.
    expect(r.bind.bakes[0]!.src.basePos[0]).toBeCloseTo(-0.9, 6);
  });

  it('every bone goes to its engine head, whatever its parent did', () => {
    const r = makeRig();
    const s = shape('moved', -0.7, [[0, 0.1, 0], [0, 1.3, 0], [-0.8, 1.3, 0]]);
    applyBody(r.skel, r.bind, r.manifest, DEFAULT_BODY, {}, undefined, s);
    expect(modelPos(r.root, r.a).distanceTo(new THREE.Vector3(0, 0.1, 0))).toBeLessThan(1e-5);
    expect(modelPos(r.root, r.b).distanceTo(new THREE.Vector3(0, 1.3, 0))).toBeLessThan(1e-5);
    expect(modelPos(r.root, r.c).distanceTo(new THREE.Vector3(-0.8, 1.3, 0))).toBeLessThan(1e-5);
    // Bone orientations stay the rest frames.
    expect(r.b.quaternion.angleTo(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2))).toBeLessThan(1e-6);
  });

  it('pose rotates around the moved joint', () => {
    const r = makeRig();
    applyBody(r.skel, r.bind, r.manifest, DEFAULT_BODY, { leftHand: zQuat(Math.PI / 2) }, undefined, SHORT_ARM);
    // Vertex sits 0.1 along +X from the joint (−0.7, 1, 0); a 90° turn about Z puts it 0.1 along +Y.
    expect(vertex(r.mesh).distanceTo(new THREE.Vector3(-0.7, 1.1, 0))).toBeLessThan(1e-5);
    expect(r.c.quaternion.angleTo(new THREE.Quaternion(...zQuat(Math.PI / 2)))).toBeLessThan(1e-6);
  });

  it('re-binds only when the shape or the bone proportions change', () => {
    const r = makeRig();
    const spy = vi.spyOn(r.skel, 'calculateInverses');
    applyBody(r.skel, r.bind, r.manifest, DEFAULT_BODY, {}, undefined, SHORT_ARM);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockClear();
    // Pose edits, a root offset and a root-scale-only style never re-bind.
    expect(applyBody(r.skel, r.bind, r.manifest, DEFAULT_BODY, { leftHand: zQuat(0.4) }, undefined, SHORT_ARM).rebaked).toBe(false);
    applyBody(r.skel, r.bind, r.manifest, DEFAULT_BODY, { leftHand: zQuat(0.8) }, [0.1, 0, 0], SHORT_ARM);
    expect(spy).toHaveBeenCalledTimes(0);
    // A new engine body does.
    applyBody(r.skel, r.bind, r.manifest, DEFAULT_BODY, {}, undefined, shape('other', -0.9, [[0, 0, 0], [0, 1, 0], [-1, 1, 0]]));
    expect(spy).toHaveBeenCalledTimes(1);
    // So does the proportion layer.
    applyBody(r.skel, r.bind, r.manifest, { ...DEFAULT_BODY, style: 'chibi', styleAmount: 1 }, {}, undefined, SHORT_ARM);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('proportions bake into the bind geometry: lengths along bone axes, children at the scaled end', () => {
    const r = makeRig();
    const chibi = { ...DEFAULT_BODY, style: 'chibi' as const, styleAmount: 1 };
    applyBody(r.skel, r.bind, r.manifest, chibi, {}, undefined, SHORT_ARM);
    // hips (A) is not scaled, so spine (B) stays put; spine is torso (×0.8 along its +Y), so the
    // leftHand head (C) lands at 0.8 of its rebound offset (0, 0.7, 0).
    expect(r.b.position.distanceTo(new THREE.Vector3(0, 1, 0))).toBeLessThan(1e-6);
    expect(r.c.position.distanceTo(new THREE.Vector3(0, 0.7 * 0.8, 0))).toBeLessThan(1e-6);
    for (const bone of r.skel.bones) expect(bone.scale.toArray()).toEqual([1, 1, 1]);
    expect(r.root.scale.x).toBe(1); // chibi has no root scale; height is MakeHuman's
    // Joint C at (−0.56, 1, 0). The vertex sits 0.1 along world +X = C's local −Y (its length axis),
    // which leftHand (limb) shortens to 0.072.
    expect(modelPos(r.root, r.c).distanceTo(new THREE.Vector3(-0.56, 1, 0))).toBeLessThan(1e-5);
    expect(vertex(r.mesh).distanceTo(new THREE.Vector3(-0.488, 1, 0))).toBeLessThan(1e-5);
    // Repeating the call must not compound anything.
    applyBody(r.skel, r.bind, r.manifest, chibi, {}, undefined, SHORT_ARM);
    expect(vertex(r.mesh).distanceTo(new THREE.Vector3(-0.488, 1, 0))).toBeLessThan(1e-5);
    // Back to realistic restores the plain engine body.
    applyBody(r.skel, r.bind, r.manifest, DEFAULT_BODY, {}, undefined, SHORT_ARM);
    expect(r.c.position.distanceTo(new THREE.Vector3(0, 0.7, 0))).toBeLessThan(1e-6);
    expect(vertex(r.mesh).distanceTo(new THREE.Vector3(-0.6, 1, 0))).toBeLessThan(1e-5);
  });

  it('without an engine body the rest mesh and joints are kept', () => {
    const r = makeRig();
    applyBody(r.skel, r.bind, r.manifest, DEFAULT_BODY, {});
    const p = new THREE.Vector3().fromBufferAttribute(r.mesh.geometry.getAttribute('position'), 0);
    expect(p.distanceTo(new THREE.Vector3(-0.9, 1, 0))).toBeLessThan(1e-6);
    expect(modelPos(r.root, r.c).distanceTo(new THREE.Vector3(-1, 1, 0))).toBeLessThan(1e-6);
  });

  it('poseRootOffset translates hips in character-root space regardless of rootScale without re-baking', () => {
    const r = makeRig();
    const spy = vi.spyOn(r.skel, 'calculateInverses');
    const tall = { ...DEFAULT_BODY, style: 'heroic' as const, styleAmount: 1 }; // rootScale = 1.06
    applyBody(r.skel, r.bind, r.manifest, tall, {});
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockClear();

    const charRootPos = (o: THREE.Object3D) => {
      r.world.updateWorldMatrix(true, true);
      return r.world.worldToLocal(o.getWorldPosition(new THREE.Vector3()));
    };
    const baseHips = charRootPos(r.a);

    applyBody(r.skel, r.bind, r.manifest, tall, {}, [0.2, -0.4, 0.1]);
    expect(spy).toHaveBeenCalledTimes(0);
    const shiftedHips = charRootPos(r.a);
    expect(shiftedHips.distanceTo(baseHips.clone().add(new THREE.Vector3(0.2, -0.4, 0.1)))).toBeLessThan(1e-5);

    // Clearing poseRootOffset restores hips cleanly without compounding or re-baking.
    applyBody(r.skel, r.bind, r.manifest, tall, {}, [0, 0, 0]);
    expect(spy).toHaveBeenCalledTimes(0);
    expect(charRootPos(r.a).distanceTo(baseHips)).toBeLessThan(1e-5);
  });

  it('exposes finite, non-negative footSoleOffset scaled by rootScale', () => {
    const r = makeRig();
    const resNoFoot = applyBody(r.skel, r.bind, r.manifest, DEFAULT_BODY, {});
    expect(Number.isFinite(resNoFoot.footSoleOffset)).toBe(true);
    expect(resNoFoot.footSoleOffset).toBe(0);
    expect(getFootSoleOffset(r.bind)).toBe(0);

    // Rig with a foot bone sitting at y = 0.08m above the floor (y = 0).
    const root = new THREE.Group();
    const hips = new THREE.Bone();
    hips.name = 'hips';
    hips.position.set(0, 0.9, 0);
    const foot = new THREE.Bone();
    foot.name = 'foot';
    foot.position.set(0, -0.82, 0); // 0.9 - 0.82 = 0.08
    hips.add(foot);
    root.add(hips);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([1, 0, 0, 0], 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0], 4));
    const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshBasicMaterial());
    root.add(mesh);
    root.updateMatrixWorld(true);
    const skel = new THREE.Skeleton([hips, foot]);
    mesh.bind(skel);
    const manifest: RigManifest = {
      version: 1,
      bones: { hips: 'hips', leftFoot: 'foot' },
    };
    const bind = captureBindData(root, skel, [mesh]);

    const res = applyBody(skel, bind, manifest, DEFAULT_BODY, {});
    expect(Number.isFinite(res.footSoleOffset)).toBe(true);
    expect(res.footSoleOffset).toBeCloseTo(0.08, 6);
    expect(getFootSoleOffset(bind)).toBeCloseTo(0.08, 6);

    const tallRes = applyBody(skel, bind, manifest, { ...DEFAULT_BODY, style: 'heroic', styleAmount: 1 }, {});
    expect(tallRes.footSoleOffset).toBeCloseTo(0.08 * 1.06, 6);
    expect(getFootSoleOffset(bind)).toBeCloseTo(0.08 * 1.06, 6);
  });
});
