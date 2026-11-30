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
