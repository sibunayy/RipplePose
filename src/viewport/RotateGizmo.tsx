import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { getAnimalJointObject, getAnimalVersion } from '../character/AnimalFigure';
import { getCharacterRig, getJointObject, getSkeletonVersion } from '../character/Mannequin';
import { isEffectivelyHidden, isEffectivelyLocked } from '../doc/objectOps';
import type { Quat } from '../doc/types';
import type { HumanBone } from '../rig/humanBones';
import { clampBoneRotation } from '../rig/jointLimits';
import { canonicalWorldFrameForBone } from '../rig/skeletonRetarget';
import { clampAnimalBone } from '../scene/animals';
import { useScene } from '../store/sceneStore';
import {
  AXIS_RING_RADIUS_PX,
  GIZMO_RADIUS_PX,
  RING_HIT_BAND_PX,
  RING_SEGMENTS,
  RING_WIDTH_ACTIVE_PX,
  RING_WIDTH_PX,
  createRotationDrag,
  projectToScreen,
  rotateAboutAxis,
  type GizmoAxis,
  type V2,
} from './gizmoMath';
import { createFrameChangeDetector, onViewportFrame } from './viewportBridge';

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
  bone: string;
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
const tmpP = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();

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

const ring = <T,>(make: () => T): T[] => Array.from({ length: RING_SEGMENTS }, make);
/** One shared, reused layout: every call overwrites it, so callers must not keep it across calls. */
const shared: GizmoLayout = {
  objectId: '',
  bone: 'hips',
  centerWorld: new THREE.Vector3(),
  center: [0, 0],
  depth: 0,
  ringRadiusWorld: 0,
  axesWorld: { x: new THREE.Vector3(), y: new THREE.Vector3(), z: new THREE.Vector3() },
  axes: { x: ring((): V2 => [0, 0]), y: ring((): V2 => [0, 0]), z: ring((): V2 => [0, 0]) },
  front: { x: ring(() => false), y: ring(() => false), z: ring(() => false) },
};

function getSelectedBoneObject(objectId: string, bone: string): THREE.Object3D | null {
  const doc = useScene.getState().doc;
  if (isEffectivelyHidden(doc, objectId) || isEffectivelyLocked(doc, objectId)) return null;
  const obj = doc.objects[objectId];
  if (!obj) return null;
  if (obj.kind === 'character') return getJointObject(objectId, bone as HumanBone);
  if (obj.kind === 'animal') return getAnimalJointObject(objectId, bone);
  return null;
}

/**
 * The gizmo for the current selection in screen space, or null when nothing (visible/unlocked) is selected.
 * Allocation-free: the result is a shared object overwritten by the next call.
 */
export function computeGizmoLayout(camera: THREE.Camera, size: Size): GizmoLayout | null {
  const sel = useScene.getState().selection;
  if (!sel || size.width <= 0 || size.height <= 0) return null;
  const bone = getSelectedBoneObject(sel.objectId, sel.bone);
  if (!bone) return null;
  camera.updateMatrixWorld();
  const L = shared;
  bone.getWorldPosition(L.centerWorld);
  L.depth = viewDepth(L.centerWorld, camera);
  if (!(L.depth > 0)) return null;
  L.objectId = sel.objectId;
  L.bone = sel.bone;
  projectToScreen(L.centerWorld, camera, size, L.center);
  L.ringRadiusWorld = AXIS_RING_RADIUS_PX * worldPerPx(camera, size, L.depth);
  if (bone.parent) bone.parent.getWorldQuaternion(tmpQ);
  else tmpQ.identity();
  for (const a of RING_AXES) {
    const n = L.axesWorld[a].copy(UNIT[a]).applyQuaternion(tmpQ).normalize();
    // Orthonormal basis (u, w) of the ring plane.
    tmpU.set(Math.abs(n.x) < 0.9 ? 1 : 0, Math.abs(n.x) < 0.9 ? 0 : 1, 0).cross(n).normalize();
    tmpW.crossVectors(n, tmpU);
    const pts = L.axes[a];
    const fr = L.front[a];
    for (let i = 0; i < RING_SEGMENTS; i++) {
      const t = (i / RING_SEGMENTS) * Math.PI * 2;
      tmpP
        .copy(L.centerWorld)
        .addScaledVector(tmpU, Math.cos(t) * L.ringRadiusWorld)
        .addScaledVector(tmpW, Math.sin(t) * L.ringRadiusWorld);
      fr[i] = viewDepth(tmpP, camera) <= L.depth;
      projectToScreen(tmpP, camera, size, pts[i]!);
    }
  }
  return L;
}

/** Pointer feedback shared by the input controller (writer) and the overlay (reader). */
export const gizmoUi: { hover: GizmoAxis | null; active: GizmoAxis | null } = { hover: null, active: null };

export interface GizmoDrag {
  objectId: string;
  bone: string;
  axis: GizmoAxis;
  /** The pose quat for the pointer at (x, y), or null while it hasn't actually rotated anything. */
  update(x: number, y: number): Quat | null;
}

const IDENTITY: Quat = [0, 0, 0, 1];

/**
 * Starts rotating the selected joint with one part of the gizmo, measured from the drag-start
 * point (for touch that is the original touch-down point, before the slop). Nothing turns until
 * the pointer has moved past DRAG_GATE_PX; the rotation is always re-applied to the pose as it
 * was at the start, so it never drifts.
 */
export function beginGizmoDrag(axis: GizmoAxis, x: number, y: number, camera: THREE.Camera, size: Size): GizmoDrag | null {
  const layout = computeGizmoLayout(camera, size);
  if (!layout) return null;
  const { objectId, bone } = layout;
  const doc = useScene.getState().doc;
  if (isEffectivelyHidden(doc, objectId) || isEffectivelyLocked(doc, objectId)) return null;
  const obj = doc.objects[objectId];
  if (!obj || (obj.kind !== 'character' && obj.kind !== 'animal')) return null;
  const boneObj = getSelectedBoneObject(objectId, bone);
  if (!boneObj) return null;
  const pose0: Quat =
    obj.kind === 'character' ? (obj.pose[bone as HumanBone] ?? IDENTITY) : (obj.pose[bone] ?? IDENTITY);
  // parentWorld · rest = boneWorld · pose⁻¹ (bone.quaternion = rest · pose).
  // For retargeted custom characters, canonicalWorldFrameForBone maps boneWorld · basisConvInv · pose⁻¹.
  const boneWorld = boneObj.getWorldQuaternion(new THREE.Quaternion());
  const rig = obj.kind === 'character' ? getCharacterRig(objectId) : null;
  const retargetEntry = obj.kind === 'character' ? rig?.retarget?.entries[bone as HumanBone] : undefined;
  const frame = retargetEntry
    ? canonicalWorldFrameForBone(retargetEntry, boneWorld, pose0)
    : boneWorld.multiply(new THREE.Quaternion(...pose0).normalize().invert());
  const frameQ: Quat = [frame.x, frame.y, frame.z, frame.w];
  const measure = createRotationDrag(
    axis,
    axis === 'view' || axis === 'free' ? null : layout.axesWorld[axis],
    { camera, size, centerWorld: layout.centerWorld, center: layout.center, ringRadiusWorld: layout.ringRadiusWorld },
    [x, y],
  );
  let moved = false;
  return {
    objectId,
    bone,
    axis,
    update: (cx, cy) => {
      const r = measure(cx, cy);
      if (!r) return null;
      const angle = Number.isFinite(r.angle) ? r.angle : 0;
      if (angle !== 0) moved = true;
      if (!moved) return null;
      const nextQ = rotateAboutAxis(pose0, [r.axis.x, r.axis.y, r.axis.z], angle, frameQ);
      if (!useScene.getState().doc.posing.jointLimits) return nextQ;
      if (obj.kind === 'character') return clampBoneRotation(bone as HumanBone, nextQ);
      return clampAnimalBone(obj.species, bone, nextQ);
    },
  };
}

/** Front/back halves of a sampled ring as SVG path data. */
const pathsOut = { front: '', back: '' };
/** Front/back path data of a ring, written into a shared result (only strings are allocated). */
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
  pathsOut.front = f;
  pathsOut.back = b;
  return pathsOut;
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
    const changed = createFrameChangeDetector();
    return onViewportFrame((camera, size) => {
      const { selection, revision } = useScene.getState();
      if (!changed(camera, size, getSkeletonVersion(), getAnimalVersion(), selection, revision, gizmoUi.hover, gizmoUi.active)) return;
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
