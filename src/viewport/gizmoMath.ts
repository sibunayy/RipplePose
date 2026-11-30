/**
 * Pure maths for the rotate gizmo: screen-space ring angles, ring hit testing and the
 * parent-space rotation that turns a world-axis rotation into a new local quaternion.
 * Screen space is CSS px with y pointing DOWN, so a positive screen angle is clockwise as seen.
 */
import * as THREE from 'three';
import type { Quat, Vec3 } from '../doc/types';

export type V2 = [number, number];
export type GizmoAxis = 'x' | 'y' | 'z' | 'view' | 'free';

/** Screen radius of the gizmo: the outer view ring. */
export const GIZMO_RADIUS_PX = 96;
/** Screen radius of the X/Y/Z rings, inside the view ring so both stay grabbable. */
export const AXIS_RING_RADIUS_PX = 72;
/** Half-width of every ring's hit band (a 44 px finger target). */
export const RING_HIT_BAND_PX = 22;
export const RING_WIDTH_PX = 4;
export const RING_WIDTH_ACTIVE_PX = 6;
/** Samples per axis ring. */
export const RING_SEGMENTS = 64;
/**
 * Below this |cos(axis, view ray)| an axis ring is close to edge-on: its plane is too grazing for a
 * stable ray–plane angle, so the drag is measured along the ring's screen tangent instead.
 */
export const EDGE_ON_COS = 0.25;

/** Signed angle (rad, −π…π] from `prev` to `cur` about `center`; positive = clockwise on screen. */
export function ringAngleDelta(center: V2, prev: V2, cur: V2): number {
  const ax = prev[0] - center[0];
  const ay = prev[1] - center[1];
  const bx = cur[0] - center[0];
  const by = cur[1] - center[1];
  if ((ax === 0 && ay === 0) || (bx === 0 && by === 0)) return 0;
  return Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
}

/**
 * Accumulates the screen angle swept about `center`, measured from `start` (the pointer-down
 * point, even when the first drag sample arrives after the touch slop), unwrapped past ±π.
 * `update` returns the total so far.
 */
export function createAngleTracker(center: V2, start: V2): { update(cur: V2): number } {
  let prev: V2 = start;
  let total = 0;
  return {
    update(cur) {
      if (cur[0] === center[0] && cur[1] === center[1]) return total;
      total += ringAngleDelta(center, prev, cur);
      prev = cur;
      return total;
    },
  };
}

/** Drag along a (nearly edge-on) ring's unit screen tangent, in radians at `radiusPx`. */
export function linearRingAngle(start: V2, cur: V2, tangent: V2, radiusPx: number): number {
  return ((cur[0] - start[0]) * tangent[0] + (cur[1] - start[1]) * tangent[1]) / radiusPx;
}

/**
 * Free trackball: a screen drag (dx, dy) turns about the view-space axis perpendicular to it
 * (x right, y up, z towards the viewer), so the surface facing the viewer follows the pointer;
 * one full turn per 2π·radiusPx of drag.
 */
export function trackballRotation(dx: number, dy: number, radiusPx: number): { axisView: Vec3; angle: number } {
  const len = Math.hypot(dx, dy);
  if (len === 0) return { axisView: [0, 1, 0], angle: 0 };
  return { axisView: [dy / len, dx / len, 0], angle: len / radiusPx };
}

const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();
const qr = new THREE.Quaternion();
const va = new THREE.Vector3();

/**
 * Rotates a local orientation `q` (whose frame's world orientation is `parentWorldQuat · q`) by
 * `angle` about the world-space `axisWorld`, and returns the new local quaternion:
 * `parentWorld⁻¹ · R(axis, angle) · parentWorld · q`. For a pose quat (`bone = rest · pose`) pass
 * `parentWorld · rest` as `parentWorldQuat`.
 */
export function rotateAboutAxis(q: Quat, axisWorld: Vec3, angle: number, parentWorldQuat: Quat): Quat {
  va.set(axisWorld[0], axisWorld[1], axisWorld[2]);
  const len = va.length();
  if (len === 0 || angle === 0 || !Number.isFinite(angle)) return [q[0], q[1], q[2], q[3]];
  va.divideScalar(len);
  qa.set(parentWorldQuat[0], parentWorldQuat[1], parentWorldQuat[2], parentWorldQuat[3]).normalize();
  qr.setFromAxisAngle(va, angle);
  qb.copy(qa).invert().multiply(qr).multiply(qa).multiply(qr.set(q[0], q[1], q[2], q[3]));
  qb.normalize();
  return [qb.x, qb.y, qb.z, qb.w];
}

/** Distance from (x, y) to a polyline (closed by default). Zero-length segments are points. */
export function distanceToPolyline(pts: readonly V2[], x: number, y: number, closed = true): number {
  let best = Infinity;
  const n = pts.length;
  if (n === 1) return Math.hypot(x - pts[0]![0], y - pts[0]![1]);
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / len2)) : 0;
    const d = Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
    if (d < best) best = d;
  }
  return best;
}

export interface GizmoHitLayout {
  center: V2;
  /** Projected X/Y/Z ring samples (an edge-on ring collapses to a line, still hittable). */
  axes: Record<'x' | 'y' | 'z', readonly V2[]>;
}

/**
 * Which part of the gizmo is under (x, y): the nearest ring whose ±RING_HIT_BAND_PX band contains
 * the point (axis rings win exact ties with the view ring), else the free trackball disc inside the
 * view ring, else null.
 */
export function hitGizmo(layout: GizmoHitLayout, x: number, y: number): GizmoAxis | null {
  const r = Math.hypot(x - layout.center[0], y - layout.center[1]);
  let best: GizmoAxis | null = null;
  let bestD = RING_HIT_BAND_PX;
  for (const axis of ['x', 'y', 'z'] as const) {
    const d = distanceToPolyline(layout.axes[axis], x, y);
    if (d <= bestD) (best = axis), (bestD = d);
  }
  const dv = Math.abs(r - GIZMO_RADIUS_PX);
  if (dv < bestD || (best === null && dv <= RING_HIT_BAND_PX)) best = 'view';
  if (best) return best;
  return r < GIZMO_RADIUS_PX ? 'free' : null;
}

/** Screen distance (px) from (x, y) to one ring of the gizmo: an axis ring's polyline or the view ring. */
export function gizmoRingDistance(layout: GizmoHitLayout, x: number, y: number, ring: 'x' | 'y' | 'z' | 'view'): number {
  if (ring !== 'view') return distanceToPolyline(layout.axes[ring], x, y);
  return Math.abs(Math.hypot(x - layout.center[0], y - layout.center[1]) - GIZMO_RADIUS_PX);
}

/** Pen/mouse gizmo drags apply no rotation until the pointer is this far (px) from the down point. */
export const DRAG_GATE_PX = 3;

export type ScreenSize = { width: number; height: number };

const tmpProj = new THREE.Vector3();

/** World point → canvas CSS px (y down). Writes into `out` when given. */
export function projectToScreen(p: THREE.Vector3, camera: THREE.Camera, size: ScreenSize, out: V2 = [0, 0]): V2 {
  tmpProj.copy(p).project(camera);
  out[0] = ((tmpProj.x + 1) / 2) * size.width;
  out[1] = ((1 - tmpProj.y) / 2) * size.height;
  return out;
}

export interface DragFrame {
  camera: THREE.Camera;
  size: ScreenSize;
  /** The joint (gizmo centre) in world space and on screen. */
  centerWorld: THREE.Vector3;
  center: V2;
  /** World radius of the axis rings (AXIS_RING_RADIUS_PX on screen). */
  ringRadiusWorld: number;
}

/** Total rotation of a gizmo drag so far, as a world axis and signed angle (rad). */
export interface DragRotation {
  axis: THREE.Vector3;
  angle: number;
}

/**
 * The rotation a gizmo drag from `start` (the pointer-down point) has made when the pointer is at
 * (x, y); null until the pointer has once moved more than DRAG_GATE_PX from `start` (Pencil tap
 * jitter rotates nothing). Every measurement is from `start`, so opening the gate loses nothing.
 * - x/y/z: `axisWorld`. Ray–plane tracking: the grabbed ring point follows the pointer, so a
 *   clockwise drag turns the joint clockwise as seen. Nearly edge-on (|cos| < EDGE_ON_COS): drag
 *   along the screen tangent of the ring's front-most point.
 * - view: about camera forward by the clockwise screen angle about the centre.
 * - free: trackball, accumulated in world space.
 * The inputs are copied, so callers may reuse their objects.
 */
export function createRotationDrag(
  axis: GizmoAxis,
  axisWorld: THREE.Vector3 | null,
  frame: DragFrame,
  start: V2,
): (x: number, y: number) => DragRotation | null {
  const { camera } = frame;
  const size = { ...frame.size };
  const centerWorld = frame.centerWorld.clone();
  const center: V2 = [frame.center[0], frame.center[1]];
  const s0: V2 = [start[0], start[1]];
  let open = false;
  const gated = (measure: (x: number, y: number) => DragRotation) => (x: number, y: number) => {
    if (!open) {
      if (Math.hypot(x - s0[0], y - s0[1]) <= DRAG_GATE_PX) return null;
      open = true;
    }
    return measure(x, y);
  };

  if (axis === 'view') {
    const fwd = camera.getWorldDirection(new THREE.Vector3());
    const tr = createAngleTracker(center, s0);
    return gated((x, y) => ({ axis: fwd, angle: tr.update([x, y]) }));
  }

  if (axis === 'free') {
    const camQ = camera.getWorldQuaternion(new THREE.Quaternion());
    const acc = new THREE.Quaternion();
    const step = new THREE.Quaternion();
    const ax = new THREE.Vector3();
    const out: DragRotation = { axis: new THREE.Vector3(0, 1, 0), angle: 0 };
    let prev: V2 = s0;
    return gated((x, y) => {
      const r = trackballRotation(x - prev[0], y - prev[1], GIZMO_RADIUS_PX);
      prev = [x, y];
      if (r.angle > 0) {
        ax.set(r.axisView[0], r.axisView[1], r.axisView[2]).applyQuaternion(camQ).normalize();
        acc.premultiply(step.setFromAxisAngle(ax, r.angle)).normalize();
      }
      const w = Math.min(1, Math.abs(acc.w));
      const s = Math.sqrt(1 - w * w);
      if (s < 1e-9) {
        out.angle = 0;
        return out;
      }
      const sign = acc.w < 0 ? -1 : 1;
      out.axis.set(acc.x / s, acc.y / s, acc.z / s);
      out.angle = 2 * Math.acos(w) * sign;
      return out;
    });
  }

  const a = (axisWorld ?? new THREE.Vector3(1, 0, 0)).clone().normalize();
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const setRay = (x: number, y: number) => {
    ndc.set((x / size.width) * 2 - 1, 1 - (y / size.height) * 2);
    ray.setFromCamera(ndc, camera);
  };
  setRay(s0[0], s0[1]);
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(a, centerWorld);
  const hit0 =
    Math.abs(ray.ray.direction.dot(a)) >= EDGE_ON_COS ? ray.ray.intersectPlane(plane, new THREE.Vector3()) : null;

  if (hit0) {
    const prevV = hit0.sub(centerWorld);
    const hit = new THREE.Vector3();
    const cross = new THREE.Vector3();
    let total = 0;
    return gated((x, y) => {
      setRay(x, y);
      if (ray.ray.intersectPlane(plane, hit)) {
        const v = hit.sub(centerWorld);
        if (v.lengthSq() > 1e-12 && prevV.lengthSq() > 1e-12) {
          total += Math.atan2(a.dot(cross.crossVectors(prevV, v)), prevV.dot(v));
          prevV.copy(v);
        }
      }
      return { axis: a, angle: total };
    });
  }

  const toCam = camera.getWorldPosition(new THREE.Vector3()).sub(centerWorld);
  toCam.addScaledVector(a, -toCam.dot(a));
  if (toCam.lengthSq() < 1e-12) toCam.set(Math.abs(a.x) < 0.9 ? 1 : 0, Math.abs(a.x) < 0.9 ? 0 : 1, 0).cross(a);
  toCam.normalize();
  const pf = centerWorld.clone().addScaledVector(toCam, frame.ringRadiusWorld);
  const tangentWorld = new THREE.Vector3().crossVectors(a, toCam).multiplyScalar(frame.ringRadiusWorld * 0.05);
  const p1 = projectToScreen(pf, camera, size);
  const p2 = projectToScreen(pf.add(tangentWorld), camera, size);
  const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
  const tangent: V2 = len > 1e-9 ? [(p2[0] - p1[0]) / len, (p2[1] - p1[1]) / len] : [1, 0];
  return gated((x, y) => ({ axis: a, angle: linearRingAngle(s0, [x, y], tangent, AXIS_RING_RADIUS_PX) }));
}
