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
