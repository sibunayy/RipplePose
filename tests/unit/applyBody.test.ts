import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { applyBody, captureBindData, type RigManifest } from '../../src/character/applyBody';
import { DEFAULT_BODY } from '../../src/doc/defaults';
import type { Quat, Vec3 } from '../../src/doc/types';

/**
 * Synthetic 3-bone chain A → B → C (hips → spine → leftHand). B is rotated 90° about Z so
 * C's local +Y points along world −X: rest world positions A (0,0,0), B (0,1,0), C (−1,1,0).
 * One vertex at (−0.9, 1, 0) is skinned 100% to C and has a `child` morph delta of (0.3, 0, 0).
 * The rig sits under a translated, rotated parent so bind-matrix handling is exercised.
 */
function makeRig(childOffsets: Partial<Record<'hips' | 'spine' | 'leftHand', Vec3>>) {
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
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([2, 0, 0, 0], 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0], 4));
  geo.morphAttributes.position = [new THREE.Float32BufferAttribute([0.3, 0, 0], 3)];
  (geo.morphAttributes.position[0] as THREE.BufferAttribute).name = 'child';
  geo.morphTargetsRelative = true;
  const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshBasicMaterial());
  root.add(mesh);
  world.updateMatrixWorld(true);
  const skel = new THREE.Skeleton([a, b, c]);
  mesh.bind(skel);

  const manifest: RigManifest = {
    version: 1,
    bones: { hips: 'A', spine: 'B', leftHand: 'C' },
    morphs: ['female', 'male', 'child', 'elderly', 'weightMin', 'weightMax', 'muscleMin', 'muscleMax'],
    jointOffsets: { child: childOffsets },
  };
  const bind = captureBindData(root, skel, [mesh]);
  return { world, root, a, b, c, mesh, skel, manifest, bind };
}

/** World position expressed in the rig root's space (what jointOffsets are relative to). */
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
  it('applyBody re-binds: bind-pose vertex of left wrist moves with leftHand joint offset', () => {
    const r = makeRig({ leftHand: [0.3, 0, 0] });
    applyBody(r.skel, r.bind, r.manifest, { ...DEFAULT_BODY, age: 0 }, {});
    expect(r.mesh.morphTargetInfluences![0]).toBe(1);
    const joint = modelPos(r.root, r.c);
    expect(joint.distanceTo(new THREE.Vector3(-0.7, 1, 0))).toBeLessThan(1e-5);
    // Morphed bind position is (−0.9 + 0.3, 1, 0); without a re-bind it would be dragged
    // another 0.3 along by the moved joint.
    expect(vertex(r.mesh).distanceTo(new THREE.Vector3(-0.6, 1, 0))).toBeLessThan(1e-5);
  });

  it('half weight moves joint and vertex by half', () => {
    const r = makeRig({ leftHand: [0.3, 0, 0] });
    applyBody(r.skel, r.bind, r.manifest, { ...DEFAULT_BODY, age: 0.2 }, {});
    expect(modelPos(r.root, r.c).distanceTo(new THREE.Vector3(-0.85, 1, 0))).toBeLessThan(1e-5);
    expect(vertex(r.mesh).distanceTo(new THREE.Vector3(-0.75, 1, 0))).toBeLessThan(1e-5);
  });

  it('joint offsets are relative to the parent offset and converted to parent space', () => {
    const r = makeRig({ hips: [0, 0.1, 0], spine: [0, 0.3, 0], leftHand: [0.2, 0.3, 0] });
    applyBody(r.skel, r.bind, r.manifest, { ...DEFAULT_BODY, age: 0 }, {});
    expect(modelPos(r.root, r.a).distanceTo(new THREE.Vector3(0, 0.1, 0))).toBeLessThan(1e-5);
    expect(modelPos(r.root, r.b).distanceTo(new THREE.Vector3(0, 1.3, 0))).toBeLessThan(1e-5);
    expect(modelPos(r.root, r.c).distanceTo(new THREE.Vector3(-0.8, 1.3, 0))).toBeLessThan(1e-5);
  });

  it('pose rotates around the moved joint', () => {
    const r = makeRig({ leftHand: [0.3, 0, 0] });
    applyBody(r.skel, r.bind, r.manifest, { ...DEFAULT_BODY, age: 0 }, { leftHand: zQuat(Math.PI / 2) });
    // Vertex sits 0.1 along +X from the joint (−0.7, 1, 0); a 90° turn about Z puts it 0.1 along +Y.
    expect(vertex(r.mesh).distanceTo(new THREE.Vector3(-0.7, 1.1, 0))).toBeLessThan(1e-5);
    expect(r.c.quaternion.angleTo(new THREE.Quaternion(...zQuat(Math.PI / 2)))).toBeLessThan(1e-6);
  });

  it('pose edit does not re-bind', () => {
    const r = makeRig({ leftHand: [0.3, 0, 0] });
    const spy = vi.spyOn(r.skel, 'calculateInverses');
    const body = { ...DEFAULT_BODY, age: 0 };
    applyBody(r.skel, r.bind, r.manifest, body, {});
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockClear();
    applyBody(r.skel, r.bind, r.manifest, { ...body }, { leftHand: zQuat(0.4) });
    applyBody(r.skel, r.bind, r.manifest, { ...body, height: 0.5, style: 'chibi', styleAmount: 1 }, {
      leftHand: zQuat(0.8),
    });
    expect(spy).toHaveBeenCalledTimes(0);
    applyBody(r.skel, r.bind, r.manifest, { ...body, age: 0.3 }, {});
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('proportions scale limb/torso local positions, head and root without re-binding', () => {
    const r = makeRig({ leftHand: [0.3, 0, 0] });
    applyBody(r.skel, r.bind, r.manifest, { ...DEFAULT_BODY, age: 0 }, {});
    applyBody(r.skel, r.bind, r.manifest, { ...DEFAULT_BODY, age: 0, style: 'chibi', styleAmount: 1, height: 1 }, {});
    // spine (torso) × 0.8, leftHand (limb) × 0.72 of its rebound local position (0, 0.7, 0).
    expect(r.b.position.distanceTo(new THREE.Vector3(0, 0.8, 0))).toBeLessThan(1e-6);
    expect(r.c.position.distanceTo(new THREE.Vector3(0, 0.7 * 0.72, 0))).toBeLessThan(1e-6);
    expect(r.root.scale.x).toBeCloseTo(1.15);
    // Repeating the call must not compound the scaling.
    applyBody(r.skel, r.bind, r.manifest, { ...DEFAULT_BODY, age: 0, style: 'chibi', styleAmount: 1, height: 1 }, {});
    expect(r.c.position.distanceTo(new THREE.Vector3(0, 0.7 * 0.72, 0))).toBeLessThan(1e-6);
    // Back to realistic restores the rebound positions.
    applyBody(r.skel, r.bind, r.manifest, { ...DEFAULT_BODY, age: 0 }, {});
    expect(r.c.position.distanceTo(new THREE.Vector3(0, 0.7, 0))).toBeLessThan(1e-6);
    expect(r.root.scale.x).toBe(1);
    expect(vertex(r.mesh).distanceTo(new THREE.Vector3(-0.6, 1, 0))).toBeLessThan(1e-5);
  });
});
