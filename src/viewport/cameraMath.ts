import * as THREE from 'three';
import type { FramePresetId, FrameSpec } from '../doc/types';

export const SENSOR_HEIGHT_MM = 24;
export const MIN_FOCAL_MM = 14;
export const MAX_FOCAL_MM = 200;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

/** Converts a 35mm full-frame focal length (14–200 mm) to vertical field of view in degrees. */
export function focalLengthToFovDeg(focalLengthMm: number): number {
  const fl = clamp(focalLengthMm, MIN_FOCAL_MM, MAX_FOCAL_MM);
  return (2 * Math.atan((SENSOR_HEIGHT_MM / 2) / fl) * 180) / Math.PI;
}

/** Converts a vertical field of view in degrees (5–130°) to 35mm full-frame focal length (mm, rounded to 0.1). */
export function fovDegToFocalLength(fovDeg: number): number {
  const fov = clamp(fovDeg, 5, 130);
  const fl = (SENSOR_HEIGHT_MM / 2) / Math.tan((fov * Math.PI) / 360);
  return round1(clamp(fl, MIN_FOCAL_MM, MAX_FOCAL_MM));
}

/** Computes an orthographic frustum height (m) matching the perspective height at `distance`. */
export function orthoHeightFromPerspective(distance: number, focalLengthMm: number): number {
  const d = Math.max(0.1, distance);
  const fl = clamp(focalLengthMm, MIN_FOCAL_MM, MAX_FOCAL_MM);
  return clamp(2 * d * ((SENSOR_HEIGHT_MM / 2) / fl), 0.3, 30);
}

export const FRAME_PRESET_SIZES: Record<
  Exclude<FramePresetId, 'free' | 'custom'>,
  { label: string; widthPx: number; heightPx: number }
> = {
  'a4-portrait': { label: 'A4 Portrait', widthPx: 2480, heightPx: 3508 },
  'a4-landscape': { label: 'A4 Landscape', widthPx: 3508, heightPx: 2480 },
  '16:9': { label: '16:9', widthPx: 1920, heightPx: 1080 },
  '1:1': { label: '1:1', widthPx: 2048, heightPx: 2048 },
};

export interface ViewfinderRect {
  x: number;
  y: number;
  width: number;
  height: number;
  letterboxed: boolean;
  aspect: number;
}

/** Computes the centered viewfinder rectangle inside `canvas` for the given `FrameSpec`. */
export function computeViewfinderRect(
  canvas: { width: number; height: number },
  frame: FrameSpec,
): ViewfinderRect {
  const cw = Math.max(1, canvas.width);
  const ch = Math.max(1, canvas.height);

  if (frame.preset === 'free') {
    return {
      x: 0,
      y: 0,
      width: canvas.width,
      height: canvas.height,
      letterboxed: false,
      aspect: cw / ch,
    };
  }

  const targetW = clamp(frame.widthPx, 256, 8192);
  const targetH = clamp(frame.heightPx, 256, 8192);
  const aspect = targetW / targetH;
  const pad = Math.min(20, Math.min(cw, ch) * 0.04);
  const availW = Math.max(1, cw - 2 * pad);
  const availH = Math.max(1, ch - 2 * pad);

  let width: number;
  let height: number;
  if (availW / availH > aspect) {
    height = availH;
    width = height * aspect;
  } else {
    width = availW;
    height = width / aspect;
  }

  return {
    x: (cw - width) / 2,
    y: (ch - height) / 2,
    width,
    height,
    letterboxed: true,
    aspect,
  };
}

export interface HorizonLineResult {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  visible: boolean;
  vanishingPoints: Array<{ x: number; y: number; label: string }>;
}

const _fwd = new THREE.Vector3();
const _horizFwd = new THREE.Vector3();
const _horizRight = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _pt = new THREE.Vector3();

function projectToScreen(
  worldPt: THREE.Vector3,
  camera: THREE.Camera,
  canvas: { width: number; height: number },
): { x: number; y: number; z: number } {
  _pt.copy(worldPt).project(camera);
  return {
    x: (_pt.x * 0.5 + 0.5) * canvas.width,
    y: (-_pt.y * 0.5 + 0.5) * canvas.height,
    z: _pt.z,
  };
}

const CARDINAL_DIRS: ReadonlyArray<{ dir: THREE.Vector3; label: string }> = [
  { dir: new THREE.Vector3(1, 0, 0), label: '+X' },
  { dir: new THREE.Vector3(-1, 0, 0), label: '-X' },
  { dir: new THREE.Vector3(0, 0, 1), label: '+Z' },
  { dir: new THREE.Vector3(0, 0, -1), label: '-Z' },
];

/**
 * Projects the camera's eye-level horizon line (`Y = camera.position.y`) and cardinal
 * world XZ vanishing points into screen coordinates.
 */
export function computeHorizonLine(
  camera: THREE.Camera,
  canvas: { width: number; height: number },
): HorizonLineResult {
  camera.updateMatrixWorld();
  camera.getWorldDirection(_fwd);

  _horizFwd.set(_fwd.x, 0, _fwd.z);
  if (_horizFwd.lengthSq() < 1e-4) {
    return { x1: 0, y1: 0, x2: 0, y2: 0, visible: false, vanishingPoints: [] };
  }
  _horizFwd.normalize();
  _horizRight.crossVectors(_horizFwd, _up).normalize();

  const dist = 1000;
  const center = new THREE.Vector3().copy(camera.position).addScaledVector(_horizFwd, dist);
  const leftPt = center.clone().addScaledVector(_horizRight, -dist);
  const rightPt = center.clone().addScaledVector(_horizRight, dist);

  const s1 = projectToScreen(leftPt, camera, canvas);
  const s2 = projectToScreen(rightPt, camera, canvas);

  const vanishingPoints: Array<{ x: number; y: number; label: string }> = [];
  for (const { dir, label } of CARDINAL_DIRS) {
    if (dir.dot(_fwd) > 0.01) {
      const vpWorld = new THREE.Vector3().copy(camera.position).addScaledVector(dir, dist);
      const sp = projectToScreen(vpWorld, camera, canvas);
      if (Number.isFinite(sp.x) && Number.isFinite(sp.y)) {
        vanishingPoints.push({ x: sp.x, y: sp.y, label });
      }
    }
  }

  return {
    x1: s1.x,
    y1: s1.y,
    x2: s2.x,
    y2: s2.y,
    visible: Number.isFinite(s1.x) && Number.isFinite(s1.y) && Number.isFinite(s2.x) && Number.isFinite(s2.y),
    vanishingPoints,
  };
}
