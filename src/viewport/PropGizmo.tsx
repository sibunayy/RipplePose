import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { isEffectivelyHidden, isEffectivelyLocked, worldMatrix } from '../doc/objectOps';
import type { Vec3 } from '../doc/types';
import type { PropGizmoHandle } from '../input/gestureArbiter';
import { useScene } from '../store/sceneStore';
import { useUi } from '../ui/uiStore';
import {
  RING_HIT_BAND_PX,
  RING_SEGMENTS,
  RING_WIDTH_ACTIVE_PX,
  RING_WIDTH_PX,
  createRotationDrag,
  distanceToPolyline,
  projectToScreen,
  rotateAboutAxis,
  type V2,
} from './gizmoMath';
import { getObjectWorldCenter } from './SceneObjects';
import { createFrameChangeDetector, onViewportFrame } from './viewportBridge';

type Size = { width: number; height: number };
type AxisId = 'x' | 'y' | 'z';
const RING_AXES: readonly AxisId[] = ['x', 'y', 'z'];

/** The move/rotate mode the gizmo shows. Keyed off the scene `tool` (default select → move). */
export type PropGizmoMode = 'move' | 'rotate';

const UNIT: Record<AxisId, THREE.Vector3> = {
  x: new THREE.Vector3(1, 0, 0),
  y: new THREE.Vector3(0, 1, 0),
  z: new THREE.Vector3(0, 0, 1),
};
const AXIS_COLOR: Record<AxisId, string> = { x: '#ff5a64', y: '#63d66b', z: '#4f8fff' };
const HIGHLIGHT = '#ffe14d';
const NODE_COLOR = '#e9ecf2';

/** Screen-space radii (CSS px), matching the joint rotate gizmo's finger-friendly sizes. */
const PROP_NODE_RADIUS_PX = 14;
const PROP_ARROW_LENGTH_PX = 64;
const PROP_ARROW_HIT_BAND_PX = 22;
const PROP_RING_RADIUS_PX = 72; // rotate-mode X/Y/Z rings
const PROP_YAW_RADIUS_PX = 96; // move-mode Y-yaw outer ring

const tmpV = new THREE.Vector3();
const tmpU = new THREE.Vector3();
const tmpW = new THREE.Vector3();
const tmpP = new THREE.Vector3();

/* ------------------------------------------------------------------------------------------------
 * Pure, testable maths. No scene, no store — only vectors, planes and rays.
 * ------------------------------------------------------------------------------------------------ */

/**
 * Plane containing unit `axis` through `centerWorld` whose normal faces `camDir` as directly as
 * possible (`(axis × camDir) × axis`), avoiding grazing intersections when dragging an axis arrow.
 */
export function computeAxisDragPlane(
  axis: THREE.Vector3,
  centerWorld: THREE.Vector3,
  camDir: THREE.Vector3,
): THREE.Plane {
  const tangent = new THREE.Vector3().crossVectors(axis, camDir);
  const n = new THREE.Vector3().crossVectors(tangent, axis);
  if (n.lengthSq() < 1e-12) {
    n.set(Math.abs(axis.x) < 0.9 ? 1 : 0, Math.abs(axis.x) < 0.9 ? 0 : 1, 0).cross(axis);
  }
  return new THREE.Plane().setFromNormalAndCoplanarPoint(n.normalize(), centerWorld);
}

/**
 * Signed distance (world units) along a unit `axis` that a pointer `ray` has travelled from
 * `start` (both points live on `plane`, which contains the axis). Null when the ray is parallel
 * to the plane.
 */
export function projectAxisDrag(
  axis: THREE.Vector3,
  plane: THREE.Plane,
  start: THREE.Vector3,
  ray: THREE.Ray,
): number | null {
  const hit = ray.intersectPlane(plane, new THREE.Vector3());
  if (!hit) return null;
  return hit.sub(start).dot(axis);
}

/** World-space displacement of a pointer `ray` on `plane`, measured from `start`. */
export function projectFreePlaneDrag(
  plane: THREE.Plane,
  start: THREE.Vector3,
  ray: THREE.Ray,
): THREE.Vector3 | null {
  const hit = ray.intersectPlane(plane, new THREE.Vector3());
  if (!hit) return null;
  return hit.sub(start);
}

/**
 * Signed angle (radians) about a unit world `axis` from `prev` to `cur` (both world points on the
 * ring plane through `center`). Identical ray-plane angular delta to the joint `RotateGizmo`.
 */
export function computeRingRotationDelta(
  axis: THREE.Vector3,
  center: THREE.Vector3,
  prev: THREE.Vector3,
  cur: THREE.Vector3,
): number {
  const a = new THREE.Vector3().subVectors(prev, center);
  const b = new THREE.Vector3().subVectors(cur, center);
  return Math.atan2(axis.dot(new THREE.Vector3().crossVectors(a, b)), a.dot(b));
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

/* ------------------------------------------------------------------------------------------------
 * Screen-space layout of the gizmo over the active prop.
 * ------------------------------------------------------------------------------------------------ */

export interface PropGizmoLayout {
  objectId: string;
  mode: PropGizmoMode;
  centerWorld: THREE.Vector3;
  center: V2;
  depth: number;
  pxPerWorld: number;
  ringRadiusWorld: number; // rotate-mode rings (PROP_RING_RADIUS_PX on screen)
  yawRadiusWorld: number; // move-mode yaw ring (PROP_YAW_RADIUS_PX on screen)
  ringPoints: Record<AxisId, V2[]>;
  ringFront: Record<AxisId, boolean[]>;
  yawPoints: V2[];
  yawFront: boolean[];
  /** Arrow shaft (centre → tip) in screen space, per axis. */
  arrowSegments: Record<AxisId, [V2, V2]>;
}

const ring = <T,>(make: () => T): T[] => Array.from({ length: RING_SEGMENTS }, make);
/** One shared, reused layout; callers must not keep it across calls. */
const shared: PropGizmoLayout = {
  objectId: '',
  mode: 'move',
  centerWorld: new THREE.Vector3(),
  center: [0, 0],
  depth: 0,
  pxPerWorld: 0,
  ringRadiusWorld: 0,
  yawRadiusWorld: 0,
  ringPoints: { x: ring((): V2 => [0, 0]), y: ring((): V2 => [0, 0]), z: ring((): V2 => [0, 0]) },
  ringFront: { x: ring(() => false), y: ring(() => false), z: ring(() => false) },
  yawPoints: ring((): V2 => [0, 0]),
  yawFront: ring(() => false),
  arrowSegments: {
    x: [[0, 0], [0, 0]],
    y: [[0, 0], [0, 0]],
    z: [[0, 0], [0, 0]],
  },
};

/** Samples a ring about `axis` into `points`/`front`, projecting world → screen. */
function sampleRing(
  axis: AxisId,
  radiusWorld: number,
  centerWorld: THREE.Vector3,
  depth: number,
  camera: THREE.Camera,
  size: Size,
  points: V2[],
  front: boolean[],
): void {
  const n = UNIT[axis];
  tmpU.set(Math.abs(n.x) < 0.9 ? 1 : 0, Math.abs(n.x) < 0.9 ? 0 : 1, 0).cross(n).normalize();
  tmpW.crossVectors(n, tmpU);
  for (let i = 0; i < RING_SEGMENTS; i++) {
    const t = (i / RING_SEGMENTS) * Math.PI * 2;
    tmpP
      .copy(centerWorld)
      .addScaledVector(tmpU, Math.cos(t) * radiusWorld)
      .addScaledVector(tmpW, Math.sin(t) * radiusWorld);
    front[i] = viewDepth(tmpP, camera) <= depth;
    projectToScreen(tmpP, camera, size, points[i]!);
  }
}

/** The gizmo for the active unlocked, unattached prop, or null when none is selected. */
export function computePropGizmoLayout(camera: THREE.Camera, size: Size): PropGizmoLayout | null {
  if (useUi.getState().attachingPropId) return null;
  const { doc, activeObjectId, selection, tool, poseMode } = useScene.getState();
  if (selection || !activeObjectId || size.width <= 0 || size.height <= 0) return null;
  const obj = doc.objects[activeObjectId];
  if (!obj || obj.kind !== 'prop' || obj.attachment) return null;
  if (isEffectivelyHidden(doc, obj.id) || isEffectivelyLocked(doc, obj.id)) return null;
  const centerWorld = getObjectWorldCenter(obj.id, new THREE.Vector3());
  if (!centerWorld) return null;
  camera.updateMatrixWorld();
  const depth = viewDepth(centerWorld, camera);
  if (!(depth > 0)) return null;

  const L = shared;
  L.objectId = obj.id;
  L.mode = tool === 'rotate' || poseMode === 'fk' ? 'rotate' : 'move';
  L.centerWorld.copy(centerWorld);
  L.depth = depth;
  projectToScreen(centerWorld, camera, size, L.center);
  L.pxPerWorld = worldPerPx(camera, size, depth);
  L.ringRadiusWorld = PROP_RING_RADIUS_PX * L.pxPerWorld;
  L.yawRadiusWorld = PROP_YAW_RADIUS_PX * L.pxPerWorld;

  for (const a of RING_AXES) {
    sampleRing(a, L.ringRadiusWorld, centerWorld, depth, camera, size, L.ringPoints[a], L.ringFront[a]);
  }
  sampleRing('y', L.yawRadiusWorld, centerWorld, depth, camera, size, L.yawPoints, L.yawFront);

  const arrowWorld = PROP_ARROW_LENGTH_PX * L.pxPerWorld;
  for (const a of RING_AXES) {
    const seg = L.arrowSegments[a];
    projectToScreen(centerWorld, camera, size, seg[0]);
    tmpP.copy(centerWorld).addScaledVector(UNIT[a], arrowWorld);
    projectToScreen(tmpP, camera, size, seg[1]);
  }
  return L;
}

function distanceToSegment(a: V2, b: V2, x: number, y: number): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / len2)) : 0;
  return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
}

/** Which prop-gizmo handle is under (x, y): the centre node, an axis arrow (move mode), or a rotation ring. */
export function hitPropGizmo(layout: PropGizmoLayout, x: number, y: number): PropGizmoHandle | null {
  const { center, mode } = layout;
  if (Math.hypot(x - center[0], y - center[1]) <= PROP_NODE_RADIUS_PX + 4) return 'free';
  if (mode === 'move') {
    let bestArrow: PropGizmoHandle | null = null;
    let bestArrowD = PROP_ARROW_HIT_BAND_PX;
    for (const a of RING_AXES) {
      const seg = layout.arrowSegments[a];
      // Skip foreshortened axes pointing straight into/out of the camera so they never steal drags.
      if (Math.hypot(seg[1][0] - seg[0][0], seg[1][1] - seg[0][1]) < 8) continue;
      const d = distanceToSegment(seg[0], seg[1], x, y);
      if (d <= bestArrowD) {
        bestArrowD = d;
        bestArrow = `axis-${a}`;
      }
    }
    if (bestArrow) return bestArrow;
    if (distanceToPolyline(layout.yawPoints, x, y) <= RING_HIT_BAND_PX) return 'rot-y';
    return null;
  }
  let bestRing: PropGizmoHandle | null = null;
  let bestRingD = RING_HIT_BAND_PX;
  for (const a of RING_AXES) {
    const d = distanceToPolyline(layout.ringPoints[a], x, y);
    if (d <= bestRingD) {
      bestRingD = d;
      bestRing = `rot-${a}`;
    }
  }
  return bestRing;
}

/** Pointer feedback shared by the input controller (writer) and the overlay (reader). */
export const propGizmoUi: { hover: PropGizmoHandle | null; active: PropGizmoHandle | null } = {
  hover: null,
  active: null,
};

/* ------------------------------------------------------------------------------------------------
 * Dragging.
 * ------------------------------------------------------------------------------------------------ */

export interface PropGizmoDrag {
  objectId: string;
  handle: PropGizmoHandle;
  /** Transform patch for the pointer at (x, y), or null while it has not actually moved. */
  update(x: number, y: number): { position?: Vec3; rotation?: Vec3 } | null;
}

const round3 = (v: THREE.Vector3): Vec3 => [
  Number(v.x.toFixed(4)),
  Number(v.y.toFixed(4)),
  Number(v.z.toFixed(4)),
];

function axisOfHandle(handle: PropGizmoHandle): AxisId | null {
  if (handle.startsWith('axis-')) return handle.slice(5) as AxisId;
  if (handle.startsWith('rot-')) return handle.slice(4) as AxisId;
  return null;
}

/**
 * Starts a prop-gizmo drag. Every pointer move is measured from the grab point and re-applied to
 * the transform as it was at the start, so it never drifts; a zero-movement drag reports null.
 */
export function beginPropGizmoDrag(
  handle: PropGizmoHandle,
  x: number,
  y: number,
  camera: THREE.Camera,
  size: Size,
): PropGizmoDrag | null {
  const layout = computePropGizmoLayout(camera, size);
  if (!layout) return null;
  const { objectId, centerWorld } = layout;
  const doc = useScene.getState().doc;
  const obj = doc.objects[objectId];
  if (!obj || obj.kind !== 'prop' || obj.attachment) return null;
  if (isEffectivelyHidden(doc, objectId) || isEffectivelyLocked(doc, objectId)) return null;

  const startPos: Vec3 = [...obj.position];
  const startRot: Vec3 = [...obj.rotation];
  const parentWorld = obj.parentId
    ? (worldMatrix(doc, obj.parentId, new THREE.Matrix4()) ?? new THREE.Matrix4())
    : new THREE.Matrix4();
  const invParentLinear = obj.parentId
    ? new THREE.Matrix3().setFromMatrix4(parentWorld.clone().invert())
    : null;
  const parentWorldQ = new THREE.Quaternion().setFromRotationMatrix(parentWorld);

  camera.updateMatrixWorld();
  const ndc = new THREE.Vector2();
  const raycaster = new THREE.Raycaster();
  const setRay = (px: number, py: number) => {
    ndc.set((px / size.width) * 2 - 1, 1 - (py / size.height) * 2);
    raycaster.setFromCamera(ndc, camera);
  };

  const axisId = axisOfHandle(handle);

  // Move: free centre node (camera-facing plane) or a single world axis.
  if (handle === 'free' || (axisId && handle.startsWith('axis-'))) {
    const axis = axisId ? UNIT[axisId].clone() : null;
    let plane: THREE.Plane;
    if (axis) {
      plane = computeAxisDragPlane(axis, centerWorld, camera.getWorldDirection(new THREE.Vector3()));
    } else {
      plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
        camera.getWorldDirection(new THREE.Vector3()),
        centerWorld,
      );
    }
    setRay(x, y);
    const startHit = raycaster.ray.intersectPlane(plane, new THREE.Vector3());
    if (!startHit) return null;

    let moved = false;
    const applyMove = (worldDelta: THREE.Vector3): { position: Vec3 } | null => {
      if (worldDelta.lengthSq() >= 1e-10) moved = true;
      if (!moved) return null;
      if (invParentLinear) worldDelta.applyMatrix3(invParentLinear);
      return {
        position: [startPos[0] + worldDelta.x, startPos[1] + worldDelta.y, startPos[2] + worldDelta.z].map(
          (n) => Number(n.toFixed(4)),
        ) as Vec3,
      };
    };

    return {
      objectId,
      handle,
      update: (cx, cy) => {
        setRay(cx, cy);
        if (axis) {
          const dist = projectAxisDrag(axis, plane, startHit, raycaster.ray);
          if (dist === null) return null;
          return applyMove(new THREE.Vector3().copy(axis).multiplyScalar(dist));
        }
        const delta = projectFreePlaneDrag(plane, startHit, raycaster.ray);
        return delta ? applyMove(delta) : null;
      },
    };
  }

  // Rotate: a 360° ring about a world axis, converting cleanly back to Euler [rx, ry, rz].
  if (axisId) {
    const axis = UNIT[axisId];
    const ringRadiusWorld = layout.mode === 'move' && axisId === 'y' ? layout.yawRadiusWorld : layout.ringRadiusWorld;
    const measure = createRotationDrag(
      axisId,
      axis,
      { camera, size, centerWorld, center: layout.center, ringRadiusWorld },
      [x, y],
    );
    const localQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(startRot[0], startRot[1], startRot[2], 'XYZ'));
    const pq: [number, number, number, number] = [parentWorldQ.x, parentWorldQ.y, parentWorldQ.z, parentWorldQ.w];
    let moved = false;
    return {
      objectId,
      handle,
      update: (cx, cy) => {
        const r = measure(cx, cy);
        if (!r) return null;
        const angle = Number.isFinite(r.angle) ? r.angle : 0;
        if (angle !== 0) moved = true;
        if (!moved) return null;
        const next = rotateAboutAxis(
          [localQ.x, localQ.y, localQ.z, localQ.w],
          [r.axis.x, r.axis.y, r.axis.z],
          angle,
          pq,
        );
        const euler = new THREE.Euler().setFromQuaternion(new THREE.Quaternion(next[0], next[1], next[2], next[3]), 'XYZ');
        return { rotation: round3(new THREE.Vector3(euler.x, euler.y, euler.z)) };
      },
    };
  }

  return null;
}

/* ------------------------------------------------------------------------------------------------
 * SVG overlay.
 * ------------------------------------------------------------------------------------------------ */

const stateOf = (handle: PropGizmoHandle) =>
  propGizmoUi.active === handle ? 'active' : propGizmoUi.hover === handle ? 'hover' : 'idle';

/** Front/back halves of a sampled ring as SVG path data. */
function ringPath(pts: V2[], front: boolean[]): { front: string; back: string } {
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

const ARROW_HEAD_PX = 9;

/** Screen-space arrowhead triangle points for a shaft from `from` to `to`. */
function arrowHeadPoints(from: V2, to: V2): string {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;
  const baseX = to[0] - ux * ARROW_HEAD_PX;
  const baseY = to[1] - uy * ARROW_HEAD_PX;
  const hw = ARROW_HEAD_PX * 0.55;
  return [
    `${to[0].toFixed(1)},${to[1].toFixed(1)}`,
    `${(baseX + px * hw).toFixed(1)},${(baseY + py * hw).toFixed(1)}`,
    `${(baseX - px * hw).toFixed(1)},${(baseY - py * hw).toFixed(1)}`,
  ].join(' ');
}

/**
 * The 3D prop manipulation gizmo: a crisp centre move node, three axis arrows and 360° rotation
 * rings, drawn as an SVG overlay updated every frame. It never takes pointer events — the canvas
 * does all hit testing.
 */
export function PropGizmo() {
  const root = useRef<SVGGElement>(null);
  useEffect(() => {
    const g = root.current!;
    const q = <T extends SVGElement>(sel: string) => g.querySelector<T>(sel)!;
    const changed = createFrameChangeDetector();
    return onViewportFrame((camera, size) => {
      const { activeObjectId, selection, revision, tool, poseMode } = useScene.getState();
      const attachingPropId = useUi.getState().attachingPropId;
      if (
        !changed(
          camera,
          size,
          activeObjectId,
          selection,
          revision,
          tool,
          poseMode,
          attachingPropId,
          propGizmoUi.hover,
          propGizmoUi.active,
        )
      ) {
        return;
      }
      const layout = computePropGizmoLayout(camera, size);
      if (!layout) {
        g.style.display = 'none';
        return;
      }
      g.style.display = '';
      const [cx, cy] = layout.center;

      const nodeGroup = q<SVGGElement>('[data-part="node"]');
      const nodeCircle = q<SVGCircleElement>('[data-part="node-circle"]');
      nodeCircle.setAttribute('cx', String(cx));
      nodeCircle.setAttribute('cy', String(cy));
      const nodeState = stateOf('free');
      nodeCircle.setAttribute('fill', nodeState === 'idle' ? NODE_COLOR : HIGHLIGHT);
      nodeGroup.setAttribute('data-state', nodeState);

      const arrows = q<SVGGElement>('[data-part="arrows"]');
      if (layout.mode === 'move') {
        arrows.style.display = '';
        for (const a of RING_AXES) {
          const grp = q<SVGGElement>(`[data-arrow="${a}"]`);
          const seg = layout.arrowSegments[a];
          const [sx, sy] = seg[0];
          const [tx, ty] = seg[1];
          const len = Math.hypot(tx - sx, ty - sy);
          if (len < 8) {
            grp.style.display = 'none';
            continue;
          }
          grp.style.display = '';
          const st = stateOf(`axis-${a}`);
          grp.setAttribute('data-state', st);
          const shaft = grp.firstElementChild as SVGLineElement;
          shaft.setAttribute('x1', String(sx));
          shaft.setAttribute('y1', String(sy));
          shaft.setAttribute('x2', String(tx));
          shaft.setAttribute('y2', String(ty));
          (grp.children[1] as SVGPolygonElement).setAttribute('points', arrowHeadPoints(seg[0], seg[1]));
          const color = st === 'idle' ? AXIS_COLOR[a] : HIGHLIGHT;
          grp.setAttribute('stroke', color);
          grp.setAttribute('fill', color);
          grp.setAttribute('stroke-width', String(st === 'active' ? RING_WIDTH_ACTIVE_PX : RING_WIDTH_PX));
        }
        // In move mode only the outer Y-yaw ring is shown (reusing the single rot-y element).
        for (const a of RING_AXES) {
          const grp = q<SVGGElement>(`[data-ring="${a}"]`);
          if (a !== 'y') {
            grp.style.display = 'none';
            continue;
          }
          grp.style.display = '';
          const yawState = stateOf('rot-y');
          grp.setAttribute('data-state', yawState);
          const yawPaths = ringPath(layout.yawPoints, layout.yawFront);
          (grp.children[0] as SVGPathElement).setAttribute('d', yawPaths.back);
          (grp.children[1] as SVGPathElement).setAttribute('d', yawPaths.front);
          grp.setAttribute('stroke', yawState === 'idle' ? AXIS_COLOR.y : HIGHLIGHT);
          grp.setAttribute('stroke-width', String(yawState === 'active' ? RING_WIDTH_ACTIVE_PX : RING_WIDTH_PX));
        }
      } else {
        arrows.style.display = 'none';
        for (const a of RING_AXES) {
          const grp = q<SVGGElement>(`[data-ring="${a}"]`);
          grp.style.display = '';
          const st = stateOf(`rot-${a}`);
          grp.setAttribute('data-state', st);
          const paths = ringPath(layout.ringPoints[a], layout.ringFront[a]);
          (grp.children[0] as SVGPathElement).setAttribute('d', paths.back);
          (grp.children[1] as SVGPathElement).setAttribute('d', paths.front);
          const color = st === 'idle' ? AXIS_COLOR[a] : HIGHLIGHT;
          grp.setAttribute('stroke', color);
          grp.setAttribute('stroke-width', String(st === 'active' ? RING_WIDTH_ACTIVE_PX : RING_WIDTH_PX));
        }
      }
    });
  }, []);

  const ringStyle = { fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  return (
    <g ref={root} data-testid="prop-gizmo" style={{ display: 'none' }}>
      <g data-part="arrows" data-state="idle">
        {RING_AXES.map((a) => (
          <g
            key={a}
            data-arrow={a}
            data-prop-gizmo={`axis-${a}`}
            data-state="idle"
            strokeWidth={RING_WIDTH_PX}
            strokeLinecap="round"
          >
            <line />
            <polygon />
          </g>
        ))}
      </g>
      <g data-part="rings" data-state="idle">
        {RING_AXES.map((a) => (
          <g
            key={a}
            data-ring={a}
            data-prop-gizmo={`rot-${a}`}
            data-state="idle"
            {...ringStyle}
            strokeWidth={RING_WIDTH_PX}
          >
            <path strokeOpacity={0.3} />
            <path />
          </g>
        ))}
      </g>
      <g data-part="node" data-prop-gizmo="free" data-state="idle">
        <circle
          data-part="node-circle"
          r={PROP_NODE_RADIUS_PX}
          fill={NODE_COLOR}
          stroke="rgba(0,0,0,0.4)"
          strokeWidth={1.5}
        />
      </g>
    </g>
  );
}
