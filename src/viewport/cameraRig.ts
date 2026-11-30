import * as THREE from 'three';
import CameraControls from 'camera-controls';
import type { CameraState } from '../doc/types';

CameraControls.install({
  THREE: {
    Vector2: THREE.Vector2,
    Vector3: THREE.Vector3,
    Vector4: THREE.Vector4,
    Quaternion: THREE.Quaternion,
    Matrix4: THREE.Matrix4,
    Spherical: THREE.Spherical,
    Box3: THREE.Box3,
    Sphere: THREE.Sphere,
    Raycaster: THREE.Raycaster,
  },
});

export const MIN_DISTANCE = 0.4;
export const MAX_DISTANCE = 12;
/** The eye never goes below this height (m), so the camera can't flip under the floor. */
export const MIN_EYE_HEIGHT = 0.05;
const MIN_POLAR = 0.02;
const MAX_POLAR = Math.PI - 0.02;
/** Wheel delta (px) for an e× change in distance. */
const WHEEL_PX_PER_E = 500;

export interface CameraRig {
  controls: CameraControls;
  /** Drag deltas in CSS px; a full canvas height of drag turns 2π. */
  orbit(dx: number, dy: number): void;
  /** Two-finger pan in CSS px; scale > 1 (fingers spreading) dollies in. */
  panZoom(dx: number, dy: number, scale: number): void;
  /** Wheel deltaY; positive zooms out. */
  wheelZoom(delta: number): void;
  /** Re-target onto the box and fit it, keeping the current viewing direction. */
  frame(box: THREE.Box3): void;
  /** The settled (end-of-transition) view. */
  getState(): CameraState;
  setState(s: CameraState): void;
  update(delta: number): boolean;
  dispose(): void;
}

const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const sph = new THREE.Spherical();
const sphere = new THREE.Sphere();

export function createCameraRig(
  camera: THREE.PerspectiveCamera,
  getCanvasSize: () => { width: number; height: number },
): CameraRig {
  // No domElement: every input comes from our gesture arbiter.
  const controls = new CameraControls(camera);
  controls.smoothTime = 0.08;
  controls.draggingSmoothTime = 0.08;
  controls.minDistance = MIN_DISTANCE;
  controls.maxDistance = MAX_DISTANCE;
  controls.minPolarAngle = MIN_POLAR;
  controls.maxPolarAngle = MAX_POLAR;

  const endDistance = () => controls.getSpherical(sph, true).radius;
  const height = () => Math.max(1, getCanvasSize().height);

  /** Largest polar angle that keeps the eye above the floor for the target height and distance. */
  const clampPolar = () => {
    const ty = controls.getTarget(v1, true).y;
    const d = endDistance();
    const c = (MIN_EYE_HEIGHT - ty) / d;
    controls.maxPolarAngle = c <= -1 ? MAX_POLAR : Math.min(MAX_POLAR, Math.max(MIN_POLAR, Math.acos(Math.min(1, c))));
  };

  /** Re-applies the floor limit after the distance or target changed. */
  const reclamp = () => {
    clampPolar();
    void controls.rotate(0, 0, true);
  };

  const dollyTo = (d: number) => {
    void controls.dollyTo(THREE.MathUtils.clamp(d, MIN_DISTANCE, MAX_DISTANCE), true);
    reclamp();
  };

  const rig: CameraRig = {
    controls,
    orbit(dx, dy) {
      const h = height();
      clampPolar();
      void controls.rotate((-2 * Math.PI * dx) / h, (-2 * Math.PI * dy) / h, true);
    },
    panZoom(dx, dy, scale) {
      const d = endDistance();
      const worldPerPx = (2 * d * Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV()) / 2)) / height();
      if (dx !== 0 || dy !== 0) void controls.truck(-dx * worldPerPx, -dy * worldPerPx, true);
      if (scale > 0 && scale !== 1) dollyTo(d / scale);
      else reclamp();
    },
    wheelZoom(delta) {
      dollyTo(endDistance() * Math.exp(delta / WHEEL_PX_PER_E));
    },
    frame(box) {
      if (box.isEmpty()) return;
      box.getBoundingSphere(sphere);
      const d = controls.getDistanceToFitSphere(sphere.radius) * 0.9;
      void controls.moveTo(sphere.center.x, sphere.center.y, sphere.center.z, true);
      dollyTo(d);
    },
    getState() {
      controls.getPosition(v1, true);
      controls.getTarget(v2, true);
      return { position: [v1.x, v1.y, v1.z], target: [v2.x, v2.y, v2.z], fovDeg: camera.fov };
    },
    setState(s) {
      if (camera.fov !== s.fovDeg) {
        camera.fov = s.fovDeg;
        camera.updateProjectionMatrix();
      }
      void controls.setLookAt(...s.position, ...s.target, false);
      // Saved views may sit below the floor limit; re-apply the clamp.
      clampPolar();
      void controls.rotate(0, 0, false);
      controls.update(0);
    },
    update: (delta) => controls.update(delta),
    dispose: () => controls.dispose(),
  };
  return rig;
}
