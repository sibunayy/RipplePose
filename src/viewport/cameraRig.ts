import * as THREE from 'three';
import CameraControls from 'camera-controls';
import type { CameraProjection, CameraState } from '../doc/types';
import { useCameraPrefs } from '../platform/cameraPrefs';
import { prefersReducedMotion } from '../platform/reducedMotion';
import {
  MAX_FOCAL_MM,
  MIN_FOCAL_MM,
  focalLengthToFovDeg,
  fovDegToFocalLength,
  orthoHeightFromPerspective,
} from './cameraMath';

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
export const MIN_ORTHO_HEIGHT = 0.3;
export const MAX_ORTHO_HEIGHT = 30;
const MIN_POLAR = 0.02;
const MAX_POLAR = Math.PI - 0.02;
/** Wheel delta (px) for an e× change in distance / ortho height. */
const WHEEL_PX_PER_E = 500;

export type RigCamera = THREE.PerspectiveCamera | THREE.OrthographicCamera;

export interface CameraRig {
  readonly camera: RigCamera;
  readonly controls: CameraControls;
  getProjection(): CameraProjection;
  setProjection(
    projection: CameraProjection,
    camera: RigCamera,
    opts?: { orthoHeight?: number; focalLengthMm?: number },
  ): void;
  setFocalLength(focalLengthMm: number): void;
  setViewportSize(width: number, height: number): void;
  getOrthoHeight(): number;
  setOrthoHeight(h: number): void;
  /** Drag deltas in CSS px; a full canvas height of drag turns 2π. */
  orbit(dx: number, dy: number): void;
  /** Two-finger pan in CSS px; scale > 1 (fingers spreading) dollies/zooms in. */
  panZoom(dx: number, dy: number, scale: number, vpWidth?: number, vpHeight?: number): void;
  /** Wheel deltaY; positive zooms out. */
  wheelZoom(delta: number): void;
  /** Re-target onto the box and fit it, keeping the current viewing direction. */
  frame(box: THREE.Box3): void;
  /** The settled (end-of-transition) view. */
  getState(): Pick<CameraState, 'position' | 'target' | 'orthoHeight' | 'focalLengthMm'>;
  setState(
    s: Pick<CameraState, 'position' | 'target' | 'focalLengthMm'> & { orthoHeight?: number },
    immediate?: boolean,
  ): void;
  update(delta: number): boolean;
  dispose(): void;
}

const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const sph = new THREE.Spherical();
const sphere = new THREE.Sphere();

function isOrthoCamera(cam: RigCamera): cam is THREE.OrthographicCamera {
  return (cam as THREE.OrthographicCamera).isOrthographicCamera === true;
}

function applySmoothing(controls: CameraControls, smooth: boolean): void {
  controls.smoothTime = smooth ? 0.08 : 0;
  controls.draggingSmoothTime = smooth ? 0.08 : 0;
}

function configureControls(controls: CameraControls, smooth: boolean): void {
  applySmoothing(controls, smooth);
  controls.minDistance = MIN_DISTANCE;
  controls.maxDistance = MAX_DISTANCE;
  controls.minPolarAngle = MIN_POLAR;
  controls.maxPolarAngle = MAX_POLAR;
}

export function createCameraRig(
  initialCamera: RigCamera,
  getCanvasSize: () => { width: number; height: number },
): CameraRig {
  const shouldSmooth = () => useCameraPrefs.getState().cameraEasing && !prefersReducedMotion();

  let activeCamera: RigCamera = initialCamera;
  // No domElement: every input comes from our gesture arbiter.
  let activeControls = new CameraControls(activeCamera);
  configureControls(activeControls, shouldSmooth());

  const unsubCameraPrefs = useCameraPrefs.subscribe(() => {
    applySmoothing(activeControls, shouldSmooth());
  });

  let explicitSize: { width: number; height: number } | null = null;
  let currentFocalLengthMm = isOrthoCamera(activeCamera)
    ? 35
    : fovDegToFocalLength(activeCamera.fov);
  let orthoHeight = isOrthoCamera(activeCamera)
    ? THREE.MathUtils.clamp(Math.abs(activeCamera.top - activeCamera.bottom) || 3, MIN_ORTHO_HEIGHT, MAX_ORTHO_HEIGHT)
    : 3;

  const getSize = () => explicitSize ?? getCanvasSize();
  const height = () => Math.max(1, getSize().height);
  const aspect = () => {
    const s = getSize();
    return Math.max(1, s.width) / Math.max(1, s.height);
  };

  const applyOrthoFrustum = () => {
    if (!isOrthoCamera(activeCamera)) return;
    (activeCamera as THREE.OrthographicCamera & { manual?: boolean }).manual = true;
    const halfH = orthoHeight / 2;
    const halfW = halfH * aspect();
    activeCamera.top = halfH;
    activeCamera.bottom = -halfH;
    activeCamera.left = -halfW;
    activeCamera.right = halfW;
    activeCamera.zoom = 1;
    activeCamera.updateProjectionMatrix();
  };

  if (isOrthoCamera(activeCamera)) {
    applyOrthoFrustum();
  }

  const endDistance = () => activeControls.getSpherical(sph, true).radius;

  /** Largest polar angle that keeps the eye above the floor for the target height and distance. */
  const clampPolar = () => {
    const ty = activeControls.getTarget(v1, true).y;
    const d = Math.max(1e-4, endDistance());
    const c = (MIN_EYE_HEIGHT - ty) / d;
    activeControls.maxPolarAngle =
      c <= -1 ? MAX_POLAR : Math.min(MAX_POLAR, Math.max(MIN_POLAR, Math.acos(Math.min(1, c))));
  };

  /** Re-applies the floor limit after the distance or target changed. */
  const reclamp = (enableTransition = true) => {
    clampPolar();
    void activeControls.rotate(0, 0, enableTransition);
  };

  const dollyTo = (d: number, enableTransition = true) => {
    void activeControls.dollyTo(THREE.MathUtils.clamp(d, MIN_DISTANCE, MAX_DISTANCE), enableTransition);
    reclamp(enableTransition);
  };

  const setOrthoHeightImpl = (h: number) => {
    orthoHeight = THREE.MathUtils.clamp(h, MIN_ORTHO_HEIGHT, MAX_ORTHO_HEIGHT);
    applyOrthoFrustum();
  };

  const rig: CameraRig = {
    get camera() {
      return activeCamera;
    },
    get controls() {
      return activeControls;
    },
    getProjection(): CameraProjection {
      return isOrthoCamera(activeCamera) ? 'orthographic' : 'perspective';
    },
    setProjection(projection, camera, opts) {
      activeControls.getPosition(v1, true);
      activeControls.getTarget(v2, true);
      const dist = Math.max(MIN_DISTANCE, v1.distanceTo(v2));

      if (!isOrthoCamera(activeCamera)) {
        currentFocalLengthMm = fovDegToFocalLength(activeCamera.fov);
      }

      activeControls.dispose();
      activeCamera = camera;
      activeControls = new CameraControls(activeCamera);
      configureControls(activeControls, shouldSmooth());

      const fl = THREE.MathUtils.clamp(
        opts?.focalLengthMm ?? currentFocalLengthMm,
        MIN_FOCAL_MM,
        MAX_FOCAL_MM,
      );
      currentFocalLengthMm = fl;

      if (projection === 'orthographic' && isOrthoCamera(activeCamera)) {
        orthoHeight = THREE.MathUtils.clamp(
          opts?.orthoHeight ?? orthoHeightFromPerspective(dist, fl),
          MIN_ORTHO_HEIGHT,
          MAX_ORTHO_HEIGHT,
        );
        applyOrthoFrustum();
      } else if (projection === 'perspective' && !isOrthoCamera(activeCamera)) {
        activeCamera.fov = focalLengthToFovDeg(fl);
        activeCamera.aspect = aspect();
        activeCamera.updateProjectionMatrix();
      }

      void activeControls.setLookAt(v1.x, v1.y, v1.z, v2.x, v2.y, v2.z, false);
      clampPolar();
      void activeControls.rotate(0, 0, false);
      activeControls.update(0);
    },
    setFocalLength(focalLengthMm) {
      currentFocalLengthMm = THREE.MathUtils.clamp(focalLengthMm, MIN_FOCAL_MM, MAX_FOCAL_MM);
      if (!isOrthoCamera(activeCamera)) {
        const fov = focalLengthToFovDeg(currentFocalLengthMm);
        if (Math.abs(activeCamera.fov - fov) > 1e-4) {
          activeCamera.fov = fov;
          activeCamera.updateProjectionMatrix();
        }
      }
    },
    setViewportSize(width, heightPx) {
      explicitSize = { width: Math.max(1, width), height: Math.max(1, heightPx) };
      if (isOrthoCamera(activeCamera)) {
        applyOrthoFrustum();
      } else {
        const nextAspect = aspect();
        if (Math.abs(activeCamera.aspect - nextAspect) > 1e-4) {
          activeCamera.aspect = nextAspect;
          activeCamera.updateProjectionMatrix();
        }
      }
    },
    getOrthoHeight() {
      return orthoHeight;
    },
    setOrthoHeight(h) {
      setOrthoHeightImpl(h);
    },
    orbit(dx, dy) {
      const h = height();
      const smooth = shouldSmooth();
      applySmoothing(activeControls, smooth);
      clampPolar();
      void activeControls.rotate((-2 * Math.PI * dx) / h, (-2 * Math.PI * dy) / h, smooth);
      if (!smooth) activeControls.update(0);
    },
    panZoom(dx, dy, scale, _vpWidth, vpHeight) {
      const smooth = shouldSmooth();
      applySmoothing(activeControls, smooth);
      if (isOrthoCamera(activeCamera)) {
        const h = Math.max(1, vpHeight ?? height());
        const worldPerPx = orthoHeight / h;
        if (dx !== 0 || dy !== 0) void activeControls.truck(-dx * worldPerPx, -dy * worldPerPx, smooth);
        if (scale > 0 && scale !== 1) setOrthoHeightImpl(orthoHeight / scale);
        reclamp(smooth);
        if (!smooth) activeControls.update(0);
        return;
      }
      const d = endDistance();
      const worldPerPx =
        (2 * d * Math.tan(THREE.MathUtils.degToRad(activeCamera.getEffectiveFOV()) / 2)) / height();
      if (dx !== 0 || dy !== 0) void activeControls.truck(-dx * worldPerPx, -dy * worldPerPx, smooth);
      if (scale > 0 && scale !== 1) dollyTo(d / scale, smooth);
      else reclamp(smooth);
      if (!smooth) activeControls.update(0);
    },
    wheelZoom(delta) {
      if (isOrthoCamera(activeCamera)) {
        setOrthoHeightImpl(orthoHeight * Math.exp(delta / WHEEL_PX_PER_E));
        return;
      }
      const smooth = shouldSmooth();
      applySmoothing(activeControls, smooth);
      dollyTo(endDistance() * Math.exp(delta / WHEEL_PX_PER_E), smooth);
      if (!smooth) activeControls.update(0);
    },
    frame(box) {
      if (box.isEmpty()) return;
      box.getBoundingSphere(sphere);
      const animate = shouldSmooth();
      applySmoothing(activeControls, animate);
      if (isOrthoCamera(activeCamera)) {
        void activeControls.moveTo(sphere.center.x, sphere.center.y, sphere.center.z, animate);
        setOrthoHeightImpl(THREE.MathUtils.clamp(sphere.radius * 2.4, 0.5, 25));
        reclamp(animate);
        if (!animate) activeControls.update(0);
        return;
      }
      const d = activeControls.getDistanceToFitSphere(sphere.radius) * 0.9;
      void activeControls.moveTo(sphere.center.x, sphere.center.y, sphere.center.z, animate);
      dollyTo(d, animate);
      if (!animate) activeControls.update(0);
    },
    getState() {
      activeControls.getPosition(v1, true);
      activeControls.getTarget(v2, true);
      const focalLengthMm = isOrthoCamera(activeCamera)
        ? currentFocalLengthMm
        : fovDegToFocalLength(activeCamera.fov);
      if (!isOrthoCamera(activeCamera)) currentFocalLengthMm = focalLengthMm;
      return {
        position: [v1.x, v1.y, v1.z],
        target: [v2.x, v2.y, v2.z],
        orthoHeight,
        focalLengthMm,
      };
    },
    setState(s, immediate = true) {
      currentFocalLengthMm = THREE.MathUtils.clamp(s.focalLengthMm, MIN_FOCAL_MM, MAX_FOCAL_MM);
      if (!isOrthoCamera(activeCamera)) {
        const fov = focalLengthToFovDeg(currentFocalLengthMm);
        if (Math.abs(activeCamera.fov - fov) > 1e-4) {
          activeCamera.fov = fov;
          activeCamera.updateProjectionMatrix();
        }
      }
      if (s.orthoHeight !== undefined) {
        setOrthoHeightImpl(s.orthoHeight);
      }
      const enableTransition = !immediate && shouldSmooth();
      void activeControls.setLookAt(...s.position, ...s.target, enableTransition);
      // Saved views may sit below the floor limit; re-apply the clamp.
      clampPolar();
      void activeControls.rotate(0, 0, enableTransition);
      if (!enableTransition) activeControls.update(0);
    },
    update: (delta) => activeControls.update(delta),
    dispose: () => {
      unsubCameraPrefs();
      activeControls.dispose();
    },
  };
  return rig;
}
