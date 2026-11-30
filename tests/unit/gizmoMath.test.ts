import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  AXIS_RING_RADIUS_PX,
  GIZMO_RADIUS_PX,
  RING_HIT_BAND_PX,
  DRAG_GATE_PX,
  createAngleTracker,
  createRotationDrag,
  projectToScreen,
  distanceToPolyline,
  hitGizmo,
  linearRingAngle,
  ringAngleDelta,
  rotateAboutAxis,
  trackballRotation,
  type V2,
} from '../../src/viewport/gizmoMath';
import type { Quat, Vec3 } from '../../src/doc/types';

const q = (t: THREE.Quaternion): Quat => [t.x, t.y, t.z, t.w];
/** Quaternions q and −q are the same rotation. */
function expectSameRotation(a: Quat, b: Quat, eps = 1e-6) {
  const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const s = dot < 0 ? -1 : 1;
  for (let i = 0; i < 4; i++) expect(Math.abs(a[i]! - s * b[i]!)).toBeLessThan(eps);
}

describe('gizmo constants', () => {
  it('uses the specified sizes', () => {
    expect(GIZMO_RADIUS_PX).toBe(96);
    expect(RING_HIT_BAND_PX).toBe(22);
    expect(AXIS_RING_RADIUS_PX).toBeLessThan(GIZMO_RADIUS_PX);
  });
});

describe('ringAngleDelta', () => {
  it('ringAngleDelta quarter turn = π/2', () => {
    // Screen space is y-down, so (1,0) → (0,1) is a clockwise quarter turn on screen: positive.
    expect(ringAngleDelta([10, 10], [20, 10], [10, 20])).toBeCloseTo(Math.PI / 2, 12);
    expect(ringAngleDelta([10, 10], [10, 20], [20, 10])).toBeCloseTo(-Math.PI / 2, 12);
  });
  it('is 0, not NaN, at the centre', () => {
    expect(ringAngleDelta([0, 0], [0, 0], [5, 5])).toBe(0);
    expect(ringAngleDelta([0, 0], [5, 5], [0, 0])).toBe(0);
  });
});

describe('createAngleTracker (touch drag start)', () => {
  it('measures from the original down point, so the first drag after slop has no jump or loss', () => {
    const c: V2 = [200, 200];
    // Touch went down on the ring at (296, 200); the arbiter's first handleDrag arrives ~12 px later.
    const tr = createAngleTracker(c, [296, 200]);
    const first = tr.update([296, 212]);
    expect(first).toBeCloseTo(Math.atan2(12, 96), 12);
    // Subsequent small moves continue smoothly from there.
    const second = tr.update([296, 214]);
    expect(second - first).toBeCloseTo(Math.atan2(14, 96) - Math.atan2(12, 96), 12);
  });
  it('unwraps past ±π into a continuous total', () => {
    const c: V2 = [0, 0];
    const tr = createAngleTracker(c, [96, 0]);
    let total = 0;
    for (let i = 1; i <= 64; i++) {
      const a = (i / 64) * 2 * Math.PI * 1.25;
      total = tr.update([96 * Math.cos(a), 96 * Math.sin(a)]);
    }
    expect(total).toBeCloseTo(2 * Math.PI * 1.25, 9);
  });
  it('ignores samples at the exact centre', () => {
    const tr = createAngleTracker([0, 0], [96, 0]);
    expect(tr.update([0, 0])).toBe(0);
    expect(tr.update([0, 96])).toBeCloseTo(Math.PI / 2, 12);
  });
});

describe('rotateAboutAxis', () => {
  it('rotateAboutAxis composes with parent space', () => {
    const parent = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, -1.1, 0.7));
    const local = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.4, 0.2, 1.3));
    const axis = new THREE.Vector3(0.2, 1, -0.5).normalize();
    const angle = 0.8;
    // Reference: rotate the child's world orientation about the world axis, then re-express in parent space.
    const world = parent.clone().multiply(local);
    const rotated = new THREE.Quaternion().setFromAxisAngle(axis, angle).multiply(world);
    const ref = parent.clone().invert().multiply(rotated);
    const got = rotateAboutAxis(q(local), axis.toArray() as Vec3, angle, q(parent));
    expectSameRotation(got, q(ref));
    // And the child, re-parented, really turned about the world axis.
    const check = parent.clone().multiply(new THREE.Quaternion(...got));
    expectSameRotation(q(check), q(rotated));
  });
  it('is the identity for a zero angle and normalises the axis', () => {
    const local: Quat = [0.1, 0.2, 0.3, Math.sqrt(1 - 0.14)];
    expectSameRotation(rotateAboutAxis(local, [0, 5, 0], 0, [0, 0, 0, 1]), local);
    const r = rotateAboutAxis([0, 0, 0, 1], [0, 5, 0], Math.PI / 2, [0, 0, 0, 1]);
    expectSameRotation(r, [0, Math.SQRT1_2, 0, Math.SQRT1_2]);
  });
});

describe('trackballRotation', () => {
  it('rotates about the axis perpendicular to the drag, one turn per 2π·R px', () => {
    const right = trackballRotation(10, 0, 96);
    expect(right.axisView).toEqual([0, 1, 0]);
    expect(right.angle).toBeCloseTo(10 / 96, 12);
    const down = trackballRotation(0, 20, 96);
    expect(down.axisView).toEqual([1, 0, 0]);
    expect(down.angle).toBeCloseTo(20 / 96, 12);
  });
  it('is a zero rotation (no NaN) for no movement', () => {
    const r = trackballRotation(0, 0, 96);
    expect(r.angle).toBe(0);
    expect(r.axisView.every(Number.isFinite)).toBe(true);
  });
});

describe('linearRingAngle (edge-on ring)', () => {
  it('measures drag along the tangent in radians at the ring radius', () => {
    expect(linearRingAngle([0, 0], [72, 30], [1, 0], 72)).toBeCloseTo(1, 12);
    expect(linearRingAngle([0, 0], [0, 50], [1, 0], 72)).toBe(0);
  });
});

describe('ring hit testing', () => {
  const circle = (cx: number, cy: number, rx: number, ry: number): V2[] =>
    Array.from({ length: 64 }, (_, i) => {
      const a = (i / 64) * 2 * Math.PI;
      return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
    });
  const layout = {
    center: [300, 300] as V2,
    axes: {
      // x: face-on circle, y: flat ellipse, z: fully edge-on (a line).
      x: circle(300, 300, AXIS_RING_RADIUS_PX, AXIS_RING_RADIUS_PX),
      y: circle(300, 300, AXIS_RING_RADIUS_PX, 30),
      z: circle(300, 300, 0, AXIS_RING_RADIUS_PX),
    },
  };

  it('distanceToPolyline handles zero-length segments without NaN', () => {
    expect(distanceToPolyline([[0, 0], [0, 0], [0, 0]], 3, 4)).toBe(5);
    expect(distanceToPolyline([[0, 0], [10, 0]], 5, 2)).toBe(2);
  });
  it('picks the ring under the pointer within ±22 px, the view ring outside, the disc inside', () => {
    expect(hitGizmo(layout, 300 + AXIS_RING_RADIUS_PX * Math.cos(1), 300 + AXIS_RING_RADIUS_PX * Math.sin(1) + 5)).toBe('x');
    expect(hitGizmo(layout, 300 - 40, 300 + 30 * Math.sqrt(1 - (40 / 72) ** 2) + 5)).toBe('y');
    // Degenerate z ring: still hittable along its line.
    expect(hitGizmo(layout, 300 + 10, 300 - 50)).toBe('z');
    expect(hitGizmo(layout, 300 + GIZMO_RADIUS_PX + 15, 300)).toBe('view');
    expect(hitGizmo(layout, 300 + GIZMO_RADIUS_PX + 23, 300)).toBeNull();
    expect(hitGizmo(layout, 325, 300)).toBe('free');
  });
});

describe('createRotationDrag (signed, against a real camera)', () => {
  const size = { width: 800, height: 600 };
  const camera = new THREE.PerspectiveCamera(40, 800 / 600, 0.05, 100);
  camera.position.set(0, 0, 5);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const centerWorld = new THREE.Vector3(0, 0, 0);
  const center = projectToScreen(centerWorld, camera, size);
  const pxToWorld = (2 * 5 * Math.tan(THREE.MathUtils.degToRad(20))) / 600;
  const frame = { camera, size, centerWorld, center, ringRadiusWorld: AXIS_RING_RADIUS_PX * pxToWorld };
  const forward = camera.getWorldDirection(new THREE.Vector3());

  it('clockwise drag on the view ring is a positive rotation about camera forward (clockwise as seen)', () => {
    const start: V2 = [center[0] + GIZMO_RADIUS_PX, center[1]];
    const drag = createRotationDrag('view', null, frame, start);
    // Right → below the centre: a clockwise quarter turn on a y-down screen.
    const r = drag(center[0], center[1] + GIZMO_RADIUS_PX)!;
    expect(r.axis.dot(forward)).toBeCloseTo(1, 9);
    expect(r.angle).toBeCloseTo(Math.PI / 2, 9);
    // A point to the right of the joint, turned by that rotation, ends up below it on screen.
    const p = new THREE.Vector3(0.3, 0, 0).applyAxisAngle(r.axis, r.angle);
    const s = projectToScreen(p, camera, size);
    expect(s[0]).toBeCloseTo(center[0], 6);
    expect(s[1]).toBeGreaterThan(center[1] + 10);
  });

  it('axis ring: the grabbed ring point follows the pointer, so the rotation sense matches the drag sense', () => {
    // Axis tilted towards the viewer: an open ellipse on screen.
    const axis = new THREE.Vector3(0.3, 0.4, 1).normalize();
    const u = new THREE.Vector3(1, 0, 0).cross(axis).normalize().multiplyScalar(frame.ringRadiusWorld);
    const grab = u.clone();
    const target = u.clone().applyAxisAngle(axis, 0.6);
    const s0 = projectToScreen(grab, camera, size);
    const s1 = projectToScreen(target, camera, size);
    const drag = createRotationDrag('x', axis, frame, s0);
    const r = drag(s1[0], s1[1])!;
    expect(r.axis.dot(axis)).toBeCloseTo(1, 9);
    expect(r.angle).toBeCloseTo(0.6, 3);
    // The axis points at the viewer, so a positive turn looks counter-clockwise: the drag was too.
    expect(ringAngleDelta(center, s0, s1)).toBeLessThan(0);
    // Same drag reversed: negative.
    const back = createRotationDrag('x', axis, frame, s1)(s0[0], s0[1])!;
    expect(back.angle).toBeCloseTo(-0.6, 3);
  });

  it(`applies nothing until the pointer is more than ${3} px from the down point, then the full distance`, () => {
    expect(DRAG_GATE_PX).toBe(3);
    const start: V2 = [center[0] + GIZMO_RADIUS_PX, center[1]];
    const drag = createRotationDrag('free', null, frame, start);
    expect(drag(start[0] + 1, start[1] + 1)).toBeNull();
    expect(drag(start[0] - 2, start[1])).toBeNull();
    const r = drag(start[0] + 6, start[1])!;
    // Measured from the down point, not from where the gate opened.
    expect(r.angle).toBeCloseTo(6 / GIZMO_RADIUS_PX, 9);
    const v = createRotationDrag('view', null, frame, start);
    expect(v(start[0], start[1] + 2)).toBeNull();
    expect(v(start[0], start[1] + 12)!.angle).toBeCloseTo(Math.atan2(12, GIZMO_RADIUS_PX), 9);
  });
});
