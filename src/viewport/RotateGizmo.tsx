import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { getJointObject } from '../character/Mannequin';
import type { Quat } from '../doc/types';
import type { HumanBone } from '../rig/humanBones';
import { useScene } from '../store/sceneStore';
import {
  AXIS_RING_RADIUS_PX,
  EDGE_ON_COS,
  GIZMO_RADIUS_PX,
  RING_HIT_BAND_PX,
  RING_SEGMENTS,
  RING_WIDTH_ACTIVE_PX,
  RING_WIDTH_PX,
  createAngleTracker,
  linearRingAngle,
  rotateAboutAxis,
  trackballRotation,
  type GizmoAxis,
  type V2,
} from './gizmoMath';
import { onViewportFrame } from './viewportBridge';

type RingAxis = 'x' | 'y' | 'z';
const RING_AXES: readonly RingAxis[] = ['x', 'y', 'z'];
const UNIT: Record<RingAxis, THREE.Vector3> = {
  x: new THREE.Vector3(1, 0, 0),
  y: new THREE.Vector3(0, 1, 0),
  z: new THREE.Vector3(0, 0, 1),
};
const COLOR: Record<RingAxis | 'view', string> = { x: '#ff5a64', y: '#63d66b', z: '#4f8fff', view: '#d9dde3' };
const HIGHLIGHT = '#ffe14d';

type Size = { width: number; height: number };

export interface GizmoLayout {
  objectId: string;
  bone: HumanBone;
  centerWorld: THREE.Vector3;
  center: V2;
  /** Distance of the joint in front of the camera (m). */
  depth: number;
  /** Ring radius in world units, sized so the axis rings are AXIS_RING_RADIUS_PX on screen. */
  ringRadiusWorld: number;
  /** World directions of the bone's parent-space X/Y/Z. */
  axesWorld: Record<RingAxis, THREE.Vector3>;
  axes: Record<RingAxis, V2[]>;
  /** Per ring sample: true when it is nearer the camera than the joint (front half). */
  front: Record<RingAxis, boolean[]>;
}

const tmpV = new THREE.Vector3();
const tmpU = new THREE.Vector3();
const tmpW = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();

function toScreen(p: THREE.Vector3, camera: THREE.Camera, size: Size): V2 {
  tmpV.copy(p).project(camera);
  return [((tmpV.x + 1) / 2) * size.width, ((1 - tmpV.y) / 2) * size.height];
}

function viewDepth(p: THREE.Vector3, camera: THREE.Camera): number {
  return -tmpV.copy(p).applyMatrix4(camera.matrixWorldInverse).z;
}

/** World units per CSS px at `depth` in front of the camera. */
function worldPerPx(camera: THREE.Camera, size: Size, depth: number): number {
  if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
    const c = camera as THREE.PerspectiveCamera;
    return (2 * depth * Math.tan(THREE.MathUtils.degToRad(c.fov) / 2)) / c.zoom / size.height;
  }
  const o = camera as THREE.OrthographicCamera;
  return (o.top - o.bottom) / o.zoom / size.height;
}

/** The gizmo for the current selection in screen space, or null when nothing (visible) is selected. */
export function computeGizmoLayout(camera: THREE.Camera, size: Size): GizmoLayout | null {
  const sel = useScene.getState().selection;
  if (!sel || size.width <= 0 || size.height <= 0) return null;
  const bone = getJointObject(sel.objectId, sel.bone);
  if (!bone) return null;
  camera.updateMatrixWorld();
  const centerWorld = bone.getWorldPosition(new THREE.Vector3());
  const depth = viewDepth(centerWorld, camera);
  if (!(depth > 0)) return null;
  const center = toScreen(centerWorld, camera, size);
  const ringRadiusWorld = AXIS_RING_RADIUS_PX * worldPerPx(camera, size, depth);
  if (bone.parent) bone.parent.getWorldQuaternion(tmpQ);
  else tmpQ.identity();
  const axesWorld = {} as GizmoLayout['axesWorld'];
  const axes = {} as GizmoLayout['axes'];
  const front = {} as GizmoLayout['front'];
  for (const a of RING_AXES) {
    const n = UNIT[a].clone().applyQuaternion(tmpQ).normalize();
    axesWorld[a] = n;
    // Orthonormal basis (u, w) of the ring plane.
    tmpU.set(Math.abs(n.x) < 0.9 ? 1 : 0, Math.abs(n.x) < 0.9 ? 0 : 1, 0).cross(n).normalize();
    tmpW.crossVectors(n, tmpU);
    const pts: V2[] = [];
    const fr: boolean[] = [];
    for (let i = 0; i < RING_SEGMENTS; i++) {
      const t = (i / RING_SEGMENTS) * Math.PI * 2;
      const p = centerWorld
        .clone()
        .addScaledVector(tmpU, Math.cos(t) * ringRadiusWorld)
        .addScaledVector(tmpW, Math.sin(t) * ringRadiusWorld);
      fr.push(viewDepth(p, camera) <= depth);
      pts.push(toScreen(p, camera, size));
    }
    axes[a] = pts;
    front[a] = fr;
  }
  return { objectId: sel.objectId, bone: sel.bone, centerWorld, center, depth, ringRadiusWorld, axesWorld, axes, front };
}

/** Pointer feedback shared by the input controller (writer) and the overlay (reader). */
export const gizmoUi: { hover: GizmoAxis | null; active: GizmoAxis | null } = { hover: null, active: null };

export interface GizmoDrag {
  objectId: string;
  bone: HumanBone;
  axis: GizmoAxis;
  /** The pose quat for the pointer at (x, y), or null while it hasn't actually rotated anything. */
  update(x: number, y: number): Quat | null;
}

const IDENTITY: Quat = [0, 0, 0, 1];

/**
 * Starts rotating the selected joint with one part of the gizmo, measured from the drag-start
 * point (for touch that is the original touch-down point, before the slop). The rotation is
 * always applied to the pose as it was at the start, so it never drifts.
 */
export function beginGizmoDrag(axis: GizmoAxis, x: number, y: number, camera: THREE.Camera, size: Size): GizmoDrag | null {
  const layout = computeGizmoLayout(camera, size);
  if (!layout) return null;
  const { objectId, bone, centerWorld, center } = layout;
  const boneObj = getJointObject(objectId, bone)!;
  const pose0: Quat = useScene.getState().doc.objects[objectId]?.pose[bone] ?? IDENTITY;
  // parentWorld · rest = boneWorld · pose⁻¹ (bone.quaternion = rest · pose).
  const p0 = new THREE.Quaternion(...pose0).normalize();
  const frame = boneObj.getWorldQuaternion(new THREE.Quaternion()).multiply(p0.clone().invert());
  const frameQ: Quat = [frame.x, frame.y, frame.z, frame.w];
  const start: V2 = [x, y];
  let moved = false;
  const result = (axisWorld: THREE.Vector3, angle: number): Quat | null => {
    if (angle !== 0 && Number.isFinite(angle)) moved = true;
    if (!moved) return null;
    return rotateAboutAxis(pose0, [axisWorld.x, axisWorld.y, axisWorld.z], Number.isFinite(angle) ? angle : 0, frameQ);
  };

  if (axis === 'view') {
    const fwd = camera.getWorldDirection(new THREE.Vector3());
    const tr = createAngleTracker(center, start);
    return { objectId, bone, axis, update: (cx, cy) => result(fwd, tr.update([cx, cy])) };
  }

  if (axis === 'free') {
    const camQ = camera.getWorldQuaternion(new THREE.Quaternion());
    const acc = new THREE.Quaternion();
    const step = new THREE.Quaternion();
    const ax = new THREE.Vector3();
    let prev: V2 = start;
    return {
      objectId,
      bone,
      axis,
      update: (cx, cy) => {
        const r = trackballRotation(cx - prev[0], cy - prev[1], GIZMO_RADIUS_PX);
        prev = [cx, cy];
        if (r.angle > 0) {
          ax.set(...r.axisView).applyQuaternion(camQ).normalize();
          acc.premultiply(step.setFromAxisAngle(ax, r.angle)).normalize();
        }
        const w = Math.min(1, Math.abs(acc.w));
        const angle = 2 * Math.acos(w) * (acc.w < 0 ? -1 : 1);
        const s = Math.sqrt(1 - w * w);
        if (s < 1e-9) return result(ax.set(0, 1, 0), 0);
        return result(ax.set(acc.x / s, acc.y / s, acc.z / s), angle);
      },
    };
  }

  // Axis ring.
  const a = layout.axesWorld[axis].clone();
  const ray = new THREE.Raycaster();
  const ndc = (cx: number, cy: number) => new THREE.Vector2((cx / size.width) * 2 - 1, 1 - (cy / size.height) * 2);
  ray.setFromCamera(ndc(x, y), camera);
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(a, centerWorld);
  const hit0 = Math.abs(ray.ray.direction.dot(a)) >= EDGE_ON_COS ? ray.ray.intersectPlane(plane, new THREE.Vector3()) : null;

  if (hit0) {
    // Ray–plane: the grabbed point of the ring follows the pointer exactly.
    let prevV = hit0.sub(centerWorld);
    let total = 0;
    const hit = new THREE.Vector3();
    const cross = new THREE.Vector3();
    return {
      objectId,
      bone,
      axis,
      update: (cx, cy) => {
        ray.setFromCamera(ndc(cx, cy), camera);
        if (ray.ray.intersectPlane(plane, hit)) {
          const v = hit.sub(centerWorld);
          if (v.lengthSq() > 1e-12 && prevV.lengthSq() > 1e-12) {
            total += Math.atan2(a.dot(cross.crossVectors(prevV, v)), prevV.dot(v));
            prevV = v.clone();
          }
        }
        return result(a, total);
      },
    };
  }

  // Nearly edge-on: drag along the screen tangent of the ring's front-most point.
  const camPos = camera.getWorldPosition(new THREE.Vector3());
  const toCam = camPos.sub(centerWorld);
  toCam.addScaledVector(a, -toCam.dot(a));
  if (toCam.lengthSq() < 1e-12) toCam.set(Math.abs(a.x) < 0.9 ? 1 : 0, Math.abs(a.x) < 0.9 ? 0 : 1, 0).cross(a);
  const pf = centerWorld.clone().addScaledVector(toCam.normalize(), layout.ringRadiusWorld);
  const tangentWorld = new THREE.Vector3().crossVectors(a, toCam).multiplyScalar(layout.ringRadiusWorld * 0.05);
  const s1 = toScreen(pf, camera, size);
  const s2 = toScreen(pf.clone().add(tangentWorld), camera, size);
  const len = Math.hypot(s2[0] - s1[0], s2[1] - s1[1]);
  const tangent: V2 = len > 1e-9 ? [(s2[0] - s1[0]) / len, (s2[1] - s1[1]) / len] : [1, 0];
  return {
    objectId,
    bone,
    axis,
    update: (cx, cy) => result(a, linearRingAngle(start, [cx, cy], tangent, AXIS_RING_RADIUS_PX)),
  };
}

/** Front/back halves of a sampled ring as SVG path data. */
function ringPaths(pts: V2[], front: boolean[]): { front: string; back: string } {
  let f = '';
  let b = '';
  let prevFront: boolean | null = null;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % n]!;
    const isFront = front[i]! && front[(i + 1) % n]!;
    const seg = `${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
    const end = ` L${q[0].toFixed(1)} ${q[1].toFixed(1)}`;
    if (isFront) f += (prevFront === true ? '' : `M${seg}`) + end;
    else b += (prevFront === false ? '' : `M${seg}`) + end;
    prevFront = isFront;
  }
  return { front: f, back: b };
}

const stateOf = (axis: GizmoAxis) => (gizmoUi.active === axis ? 'active' : gizmoUi.hover === axis ? 'hover' : 'idle');

/**
 * Screen-constant rotate gizmo for the selected joint: X/Y/Z rings in the bone's parent space,
 * an outer view ring and a free trackball disc. Drawn as an SVG overlay updated every frame;
 * it never takes pointer events (the canvas does all hit testing).
 */
export function RotateGizmo() {
  const root = useRef<SVGGElement>(null);
  useEffect(() => {
    const g = root.current!;
    const q = <T extends SVGElement>(sel: string) => g.querySelector<T>(sel)!;
    return onViewportFrame((camera, size) => {
      const layout = computeGizmoLayout(camera, size);
      if (!layout) {
        g.style.display = 'none';
        return;
      }
      g.style.display = '';
      const [cx, cy] = layout.center;
      const disc = q<SVGCircleElement>('[data-part="disc"]');
      disc.setAttribute('cx', String(cx));
      disc.setAttribute('cy', String(cy));
      const free = stateOf('free');
      disc.setAttribute('fill', free === 'idle' ? 'rgba(255,255,255,0.05)' : 'rgba(255,225,77,0.14)');
      disc.parentElement!.setAttribute('data-state', free);
      for (const a of RING_AXES) {
        const grp = q<SVGGElement>(`[data-axis="${a}"]`);
        const st = stateOf(a);
        grp.setAttribute('data-state', st);
        const paths = ringPaths(layout.axes[a], layout.front[a]);
        const color = st === 'idle' ? COLOR[a] : HIGHLIGHT;
        const width = st === 'active' ? RING_WIDTH_ACTIVE_PX : RING_WIDTH_PX;
        const [back, frontEl] = grp.children as unknown as [SVGPathElement, SVGPathElement];
        back.setAttribute('d', paths.back);
        back.setAttribute('stroke', color);
        back.setAttribute('stroke-width', String(width));
        frontEl.setAttribute('d', paths.front);
        frontEl.setAttribute('stroke', color);
        frontEl.setAttribute('stroke-width', String(width));
      }
      const view = q<SVGGElement>('[data-axis="view"]');
      const vs = stateOf('view');
      view.setAttribute('data-state', vs);
      const ring = view.firstElementChild!;
      ring.setAttribute('cx', String(cx));
      ring.setAttribute('cy', String(cy));
      ring.setAttribute('stroke', vs === 'idle' ? COLOR.view : HIGHLIGHT);
      ring.setAttribute('stroke-width', String(vs === 'active' ? RING_WIDTH_ACTIVE_PX : RING_WIDTH_PX));
    });
  }, []);

  const ringStyle = { fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  return (
    <g ref={root} data-testid="rotate-gizmo" style={{ display: 'none' }}>
      <g data-axis="free" data-state="idle">
        <circle data-part="disc" r={GIZMO_RADIUS_PX - RING_HIT_BAND_PX} stroke="none" />
      </g>
      <g data-axis="view" data-state="idle">
        <circle r={GIZMO_RADIUS_PX} {...ringStyle} strokeOpacity={0.85} />
      </g>
      {RING_AXES.map((a) => (
        <g key={a} data-axis={a} data-state="idle">
          <path {...ringStyle} strokeOpacity={0.3} />
          <path {...ringStyle} />
        </g>
      ))}
    </g>
  );
}
