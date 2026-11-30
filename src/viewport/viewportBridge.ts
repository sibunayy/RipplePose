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
