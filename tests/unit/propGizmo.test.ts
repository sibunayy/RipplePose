import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createGestureArbiter, type HitTarget } from '../../src/input/gestureArbiter';
import {
  computeAxisDragPlane,
  computeRingRotationDelta,
  hitPropGizmo,
  projectAxisDrag,
  projectFreePlaneDrag,
  type PropGizmoLayout,
} from '../../src/viewport/PropGizmo';

describe('projectAxisDrag (constrained X/Y/Z axis move)', () => {
  const AXIS_X = new THREE.Vector3(1, 0, 0);
  const PLANE_XY = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0); // z = 0

  it('projects pointer motion strictly along the world axis', () => {
    const start = new THREE.Vector3(1, 2, 0);
    // Ray from (3, 4, 5) straight down −Z hits the plane at (3, 4, 0): 2 units along +X.
    const ray = new THREE.Ray(new THREE.Vector3(3, 4, 5), new THREE.Vector3(0, 0, -1));
    expect(projectAxisDrag(AXIS_X, PLANE_XY, start, ray)).toBeCloseTo(2, 10);
  });

  it('ignores motion perpendicular to the axis', () => {
    const start = new THREE.Vector3(0, 0, 0);
    const ray = new THREE.Ray(new THREE.Vector3(0, 10, 5), new THREE.Vector3(0, 0, -1)); // hits (0, 10, 0)
    expect(projectAxisDrag(AXIS_X, PLANE_XY, start, ray)).toBeCloseTo(0, 10);
  });

  it('reports signed distance (negative when dragged the other way)', () => {
    const start = new THREE.Vector3(5, 0, 0);
    const ray = new THREE.Ray(new THREE.Vector3(1, 0, 3), new THREE.Vector3(0, 0, -1)); // hits (1, 0, 0)
    expect(projectAxisDrag(AXIS_X, PLANE_XY, start, ray)).toBeCloseTo(-4, 10);
  });

  it('returns null when the ray is parallel to the drag plane', () => {
    const start = new THREE.Vector3(0, 0, 0);
    const ray = new THREE.Ray(new THREE.Vector3(0, 0, 5), new THREE.Vector3(1, 0, 0)); // parallel to z = 0
    expect(projectAxisDrag(AXIS_X, PLANE_XY, start, ray)).toBeNull();
  });
});

describe('projectFreePlaneDrag (freeform plane move)', () => {
  const PLANE = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0); // z = 0

  it('returns the world-space delta from the grab point', () => {
    const start = new THREE.Vector3(1, 2, 0);
    const ray = new THREE.Ray(new THREE.Vector3(4, 6, 7), new THREE.Vector3(0, 0, -1)); // hits (4, 6, 0)
    const d = projectFreePlaneDrag(PLANE, start, ray)!;
    expect(d.x).toBeCloseTo(3, 10);
    expect(d.y).toBeCloseTo(4, 10);
    expect(d.z).toBeCloseTo(0, 10);
  });

  it('returns null when the ray never crosses the plane', () => {
    const start = new THREE.Vector3(0, 0, 0);
    const ray = new THREE.Ray(new THREE.Vector3(0, 0, 5), new THREE.Vector3(1, 0, 0));
    expect(projectFreePlaneDrag(PLANE, start, ray)).toBeNull();
  });
});

describe('computeRingRotationDelta (360° ring rotation)', () => {
  const Y = new THREE.Vector3(0, 1, 0);
  const CENTER = new THREE.Vector3(0, 0, 0);

  it('measures a signed quarter turn about the axis', () => {
    // +Z → +X is +90° about +Y (right-hand rule); the reverse is −90°.
    expect(computeRingRotationDelta(Y, CENTER, new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0))).toBeCloseTo(
      Math.PI / 2,
      10,
    );
    expect(computeRingRotationDelta(Y, CENTER, new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1))).toBeCloseTo(
      -Math.PI / 2,
      10,
    );
  });

  it('accumulates to a full 360° when unwrapped', () => {
    // Four +90° steps about Y land back on the start, netting 2π when summed.
    let total = 0;
    let prev = new THREE.Vector3(1, 0, 0);
    for (let i = 0; i < 4; i++) {
      const cur = prev.clone().applyAxisAngle(Y, Math.PI / 2);
      total += computeRingRotationDelta(Y, CENTER, prev, cur);
      prev = cur;
    }
    expect(total).toBeCloseTo(2 * Math.PI, 10);
  });

  it('is zero for no movement and for points on the axis', () => {
    const axis = new THREE.Vector3(0.3, 1, -0.4).normalize();
    const center = new THREE.Vector3(1, 2, 3);
    const p = center.clone().add(new THREE.Vector3(0.7, -0.1, 0.2));
    expect(computeRingRotationDelta(axis, center, p, p.clone())).toBeCloseTo(0, 10);
  });
});

function makeTestLayout(mode: 'move' | 'rotate'): PropGizmoLayout {
  const circle = (r: number) =>
    Array.from({ length: 32 }, (_, i): [number, number] => {
      const a = (i / 32) * Math.PI * 2;
      return [200 + Math.cos(a) * r, 200 + Math.sin(a) * r];
    });
  const line = (x1: number, y1: number, x2: number, y2: number) =>
    Array.from({ length: 16 }, (_, i): [number, number] => {
      const t = i / 15;
      return [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t];
    });
  return {
    objectId: 'prop-1',
    mode,
    centerWorld: new THREE.Vector3(0, 1, 0),
    center: [200, 200],
    depth: 3,
    pxPerWorld: 0.01,
    ringRadiusWorld: 0.72,
    yawRadiusWorld: 0.96,
    ringPoints: {
      x: line(200, 128, 200, 272),
      y: circle(72),
      z: line(128, 200, 272, 200),
    },
    ringFront: { x: [], y: [], z: [] },
    yawPoints: circle(96),
    yawFront: [],
    arrowSegments: {
      x: [[200, 200], [264, 200]],
      y: [[200, 200], [200, 136]],
      z: [[200, 200], [160, 240]],
    },
  };
}

describe('hitPropGizmo', () => {
  it('hits free node, X/Y/Z arrows, and Y-yaw ring in move mode', () => {
    const layout = makeTestLayout('move');
    expect(hitPropGizmo(layout, 200, 200)).toBe('free');
    expect(hitPropGizmo(layout, 250, 200)).toBe('axis-x');
    expect(hitPropGizmo(layout, 200, 150)).toBe('axis-y');
    expect(hitPropGizmo(layout, 170, 230)).toBe('axis-z');
    expect(hitPropGizmo(layout, 200, 296)).toBe('rot-y');
    expect(hitPropGizmo(layout, 50, 50)).toBeNull();
  });

  it('hits X/Y/Z rotation rings in rotate mode without hidden arrows stealing hits', () => {
    const layout = makeTestLayout('rotate');
    expect(hitPropGizmo(layout, 200, 200)).toBe('free');
    // (200, 136) lies on the hidden Y arrow tip AND on the visible X ring — must hit rot-x, not axis-y!
    expect(hitPropGizmo(layout, 200, 136)).toBe('rot-x');
    // (272, 200) lies near the hidden X arrow AND on the Y/Z rings — must hit a rot-* ring, never axis-x!
    expect(hitPropGizmo(layout, 272, 200)).toMatch(/^rot-/);
    // (128, 200) is on the Z ring and Y ring
    expect(hitPropGizmo(layout, 128, 200)).toMatch(/^rot-/);
  });
});

describe('computeAxisDragPlane & gestureArbiter integration', () => {
  it('builds a plane containing the drag axis whose normal faces the camera', () => {
    const center = new THREE.Vector3(1, 2, 3);
    const camDir = new THREE.Vector3(0, 0, -1);
    for (const axis of [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)]) {
      const plane = computeAxisDragPlane(axis, center, camDir);
      expect(Math.abs(plane.normal.dot(axis))).toBeLessThan(1e-10);
      expect(Math.abs(plane.normal.dot(camDir))).toBeCloseTo(1, 10);
      expect(plane.distanceToPoint(center)).toBeCloseTo(0, 10);
    }
    // Even when looking straight down the Z axis, the fallback plane still contains Z.
    const zAxis = new THREE.Vector3(0, 0, 1);
    const zPlane = computeAxisDragPlane(zAxis, center, camDir);
    expect(Math.abs(zPlane.normal.dot(zAxis))).toBeLessThan(1e-10);
    expect(zPlane.distanceToPoint(center)).toBeCloseTo(0, 10);
  });

  it('cancels an active touch propGizmo drag when a second finger lands (two-finger cancel)', () => {
    const target: HitTarget = { kind: 'propGizmo', handle: 'axis-x' };
    const arbiter = createGestureArbiter((x, y) => (x < 100 && y < 100 ? target : null));

    expect(arbiter.down({ id: 1, type: 'touch', x: 50, y: 50, t: 0, buttons: 1, pressure: 0.5 })).toEqual([]);
    const startIntents = arbiter.move({ id: 1, type: 'touch', x: 75, y: 50, t: 16, buttons: 1, pressure: 0.5 });
    expect(startIntents.map((i) => i.kind)).toEqual(['handleDragStart', 'handleDrag']);

    // Second finger lands → emits handleDragCancel so Viewport calls cancelEdit() and rolls back.
    const cancelIntents = arbiter.down({ id: 2, type: 'touch', x: 300, y: 300, t: 32, buttons: 1, pressure: 0.5 });
    expect(cancelIntents).toEqual([{ kind: 'handleDragCancel', target }]);
  });
});
