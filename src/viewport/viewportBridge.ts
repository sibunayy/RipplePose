import type * as THREE from 'three';
import type { ExportCallbacks, ExportOptions, ExportResult } from '../export/types';
import { useQuality, type Level } from '../platform/quality';
import type { HitTarget, PointerSample } from '../input/gestureArbiter';
import type { HumanBone } from '../rig/humanBones';
import type { ViewfinderRect } from './cameraMath';

export interface CapturePngOptions {
  transparent?: boolean;
}

export interface CapturePngResult {
  blob: Blob;
  width: number;
  height: number;
  hasTransparentPixels: boolean;
}

export interface LookPipelineState {
  composerActive: boolean;
  postFboActive: boolean;
  normalDepthActive: boolean;
  ssaoActive: boolean;
  bloomActive: boolean;
  dofActive: boolean;
  finishActive: boolean;
}

/** Access to the live viewport for code outside the R3F tree (UI, test hooks, later tools). */
export interface ViewportBridge {
  getCamera(): THREE.Camera;
  /** Canvas size in CSS px. */
  getSize(): { width: number; height: number };
  /** The canvas' client rect (to turn canvas px into page px). */
  getRect(): DOMRect;
  /** The active viewfinder rectangle in canvas CSS px. */
  getViewfinderRect(): ViewfinderRect;
  /** The shown joint under canvas point (x, y) with the viewport's own hit rules for `type`. */
  pickJointAt(x: number, y: number, type: PointerSample['type']): Extract<HitTarget, { kind: 'joint' }> | null;
  /** Frames the selected joint's character (or the active one) and saves the view. False if nothing to frame. */
  frame(): boolean;
  /** Frames every visible object in the scene. False if nothing to frame. */
  frameAll(): boolean;
  /** Projects an object's world center (character, prop, attached prop, animal, group) to canvas CSS px. */
  getObjectScreenPoint(objectId: string): { x: number; y: number } | null;
  /** Live world matrix of a character's humanoid bone, cloned, or null if not mounted. */
  getBoneWorldMatrix(objectId: string, bone: HumanBone): THREE.Matrix4 | null;
  /** Live renderer counters (R7: leaks show up as counts that only grow). */
  getRendererInfo(): RendererInfo;
  /** Draws one frame and counts the framebuffer pixels that differ from its corner (the clear colour). Test aid. */
  countPaintedPixels(): number;
  /**
   * Renders one frame from the active WebGL renderer, center-crops onto an ephemeral 2D canvas,
   * returns a WebP (or PNG fallback) data URL, and releases the 2D canvas immediately.
   */
  captureThumbnail(width?: number, height?: number): string | null;
  /** Captures the active viewfinder region as a PNG blob (with optional transparent background). */
  capturePng?: (opts?: CapturePngOptions) => Promise<CapturePngResult | null>;
  /** Renders a complete still image, layered PSD, or PNG-layer ZIP from the Shot Camera. */
  runExport?: (options: ExportOptions, callbacks?: ExportCallbacks) => Promise<ExportResult>;
  /** Reports which Look post-processing passes are currently active. */
  getLookPipelineState?: () => LookPipelineState;
}

export interface RendererInfo {
  geometries: number;
  textures: number;
  programs: number;
  calls: number;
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
  const p = new Float64Array(16).fill(NaN);
  let w = NaN;
  let h = NaN;
  let prev: unknown[] = [];
  return (camera, size, ...tokens) => {
    camera.updateMatrixWorld();
    const e = camera.matrixWorld.elements;
    const pe = camera.projectionMatrix.elements;
    let changed = size.width !== w || size.height !== h || tokens.length !== prev.length;
    for (let i = 0; i < 16; i++) {
      if (m[i] !== e[i]) {
        changed = true;
        m[i] = e[i]!;
      }
      if (p[i] !== pe[i]) {
        changed = true;
        p[i] = pe[i]!;
      }
    }
    for (let i = 0; !changed && i < tokens.length; i++) if (!Object.is(tokens[i], prev[i])) changed = true;
    w = size.width;
    h = size.height;
    prev = tokens;
    return changed;
  };
}

export type ContextMenuRequest = { x: number; y: number; type: PointerSample['type'] };
const menuListeners = new Set<(r: ContextMenuRequest) => void>();

/** The UI listens here for the canvas' contextMenu intent (long-press / right-click), canvas px. */
export function onViewportContextMenu(fn: (r: ContextMenuRequest) => void): () => void {
  menuListeners.add(fn);
  return () => menuListeners.delete(fn);
}

export function emitViewportContextMenu(r: ContextMenuRequest): void {
  for (const fn of menuListeners) fn(r);
}

type MotionListener = (moving: boolean) => void;
const motionListeners = new Set<MotionListener>();

/**
 * Camera gestures and handle drags report here: true when one starts, false when every pointer
 * is up. The renderer lowers its pixel ratio while this is true.
 */
export function onViewportMotion(fn: MotionListener): () => void {
  motionListeners.add(fn);
  return () => motionListeners.delete(fn);
}

export function emitViewportMotion(moving: boolean): void {
  for (const fn of motionListeners) fn(moving);
}

type LightInteractionListener = (active: boolean) => void;
const lightInteractionListeners = new Set<LightInteractionListener>();
let lightInteractionCount = 0;

/**
 * Reports active light-aim or light-slider drags so shadow maps can drop blur samples and
 * throttle updates during interaction, then restore full quality on commit.
 */
export function onLightInteraction(fn: LightInteractionListener): () => void {
  lightInteractionListeners.add(fn);
  return () => lightInteractionListeners.delete(fn);
}

export function emitLightInteraction(active: boolean): void {
  const prevActive = lightInteractionCount > 0;
  if (active) {
    lightInteractionCount++;
  } else {
    lightInteractionCount = Math.max(0, lightInteractionCount - 1);
  }
  const nextActive = lightInteractionCount > 0;
  if (prevActive !== nextActive) {
    for (const fn of lightInteractionListeners) fn(nextActive);
  }
}

/** The render quality level in effect. */
export const getQuality = (): Level => {
  useQuality.getState().load();
  return useQuality.getState().level;
};

/** Picks a level for good (remembered in this browser); the viewport adapts without remounting. */
export const setQuality = (level: Level): void => useQuality.getState().choose(level);
