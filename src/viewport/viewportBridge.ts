import type * as THREE from 'three';

/** Read-only access to the live viewport for code outside the R3F tree (test hooks, later tools). */
export interface ViewportBridge {
  getCamera(): THREE.Camera;
  /** Canvas size in CSS px. */
  getSize(): { width: number; height: number };
}

let current: ViewportBridge | null = null;

export function setViewportBridge(b: ViewportBridge | null): void {
  current = b;
}

export function getViewportBridge(): ViewportBridge | null {
  return current;
}

export type ViewportFrameListener = (camera: THREE.Camera, size: { width: number; height: number }) => void;

const frameListeners = new Set<ViewportFrameListener>();

/**
 * Screen overlays (joint handles, gizmo) draw from here: called every frame after the camera rig
 * has moved the camera and before the canvas renders, so the overlay never lags the 3D view.
 */
export function onViewportFrame(fn: ViewportFrameListener): () => void {
  frameListeners.add(fn);
  return () => frameListeners.delete(fn);
}

export function runViewportFrame(camera: THREE.Camera, size: { width: number; height: number }): void {
  for (const fn of frameListeners) fn(camera, size);
}

/**
 * Change detector for per-frame overlays: true when the camera's world matrix, the canvas size or
 * any of `tokens` (compared with Object.is) differ from the previous call.
 */
export function createFrameChangeDetector(): (camera: THREE.Camera, size: { width: number; height: number }, ...tokens: unknown[]) => boolean {
  const m = new Float64Array(16).fill(NaN);
  let w = NaN;
  let h = NaN;
  let prev: unknown[] = [];
  return (camera, size, ...tokens) => {
    camera.updateMatrixWorld();
    const e = camera.matrixWorld.elements;
    let changed = size.width !== w || size.height !== h || tokens.length !== prev.length;
    for (let i = 0; i < 16; i++) {
      if (m[i] !== e[i]) {
        changed = true;
        m[i] = e[i]!;
      }
    }
    for (let i = 0; !changed && i < tokens.length; i++) if (!Object.is(tokens[i], prev[i])) changed = true;
    w = size.width;
    h = size.height;
    prev = tokens;
    return changed;
  };
}
