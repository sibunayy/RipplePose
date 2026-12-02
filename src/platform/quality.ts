import { create } from 'zustand';

export type Level = 'low' | 'medium' | 'high' | 'ultra';

export const QUALITY: Record<Level, { dpr: [number, number]; shadowMap: number; maxTexture: number }> = {
  low: { dpr: [1, 1], shadowMap: 512, maxTexture: 1024 },
  medium: { dpr: [1, 1.5], shadowMap: 1024, maxTexture: 2048 },
  high: { dpr: [1, 2], shadowMap: 2048, maxTexture: 2048 },
  ultra: { dpr: [1, 2], shadowMap: 4096, maxTexture: 4096 },
};

/** Contact-shadow render target size per level (separate from QUALITY, whose values are fixed). */
export const CONTACT_SHADOW_RESOLUTION: Record<Level, number> = { low: 256, medium: 512, high: 512, ultra: 1024 };

/** Frames that must pass between two contact-shadow re-renders while the pose is changing. */
export const CONTACT_SHADOW_MIN_FRAMES: Record<Level, number> = { low: 4, medium: 3, high: 2, ultra: 2 };

/** Maximum simultaneous shadow-casting lights per quality level. */
export const MAX_SHADOW_CASTERS: Record<Level, number> = { low: 1, medium: 2, high: 3, ultra: 4 };

/** Whether depth-of-field post-processing is allowed at each quality level. */
export const DOF_ALLOWED: Record<Level, boolean> = { low: false, medium: true, high: true, ultra: true };

/** Whether SSAO post-processing is allowed at each quality level. */
export const SSAO_ALLOWED: Record<Level, boolean> = { low: false, medium: true, high: true, ultra: true };

/** Whether bloom post-processing is allowed at each quality level. */
export const BLOOM_ALLOWED: Record<Level, boolean> = { low: false, medium: true, high: true, ultra: true };

/** DPR cap for the post-processing composer at each quality level. */
export const COMPOSER_DPR_CAP: Record<Level, number> = { low: 1.0, medium: 1.0, high: 1.5, ultra: 2.0 };

/** DPR cap for line-art rendering at each quality level. */
export const LINE_ART_DPR_CAP: Record<Level, number> = { low: 1.0, medium: 1.25, high: 1.5, ultra: 2.0 };

/** Point-light cubemap shadow resolution (kept <=512 to stay safe on iPad memory). */
export const POINT_SHADOW_MAP: Record<Level, number> = { low: 256, medium: 512, high: 512, ultra: 512 };

const ORDER: Level[] = ['low', 'medium', 'high', 'ultra'];
const cap = (a: Level, max: Level): Level => (ORDER.indexOf(a) > ORDER.indexOf(max) ? max : a);

export const isQualityLevel = (v: unknown): v is Level => typeof v === 'string' && (ORDER as string[]).includes(v);

export interface DeviceInfo {
  dpr: number;
  /** From the live WebGL context (`gl.capabilities.maxTextureSize`). */
  maxTextureSize: number;
  isMobileUA: boolean;
  /** `navigator.deviceMemory` (Chromium only), in GB. */
  memoryGB?: number;
  /** The WebGL renderer's name (unmasked where the browser allows), when known. */
  renderer?: string;
}

/**
 * CPU rasterisers that browsers fall back to without a usable GPU (blocklisted drivers, VMs,
 * headless CI): SwiftShader (Chromium), llvmpipe / softpipe / lavapipe (Mesa), Microsoft's Basic
 * Render Driver (WARP). On these a 2048 soft-shadow redraw costs over half a second per pose change.
 */
const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|lavapipe|basic render driver|software/i;

export const isSoftwareRenderer = (renderer: string | undefined): boolean => !!renderer && SOFTWARE_RENDERER.test(renderer);

/**
 * The level a device should start at. Desktop defaults to high; phones and tablets never exceed
 * high; a small texture limit, little memory or a software renderer pulls it down. `ultra` is a
 * manual choice only.
 */
export function pickQuality(info: DeviceInfo): Level {
  let level: Level = 'high';
  if (isSoftwareRenderer(info.renderer)) level = cap(level, 'low');
  if (info.maxTextureSize < 8192) level = cap(level, 'medium');
  if (info.maxTextureSize < 4096) level = cap(level, 'low');
  if (info.memoryGB !== undefined) {
    if (info.memoryGB <= 1) level = cap(level, 'low');
    else if (info.memoryGB <= 2) level = cap(level, 'medium');
  }
  return level;
}

/** iPhone, iPad, Android, and iPadOS in desktop mode (a "Macintosh" UA with a touchscreen). */
export function isMobileUA(ua: string, maxTouchPoints: number): boolean {
  if (/iPad|iPhone|iPod|Android/i.test(ua)) return true;
  return /Macintosh/.test(ua) && maxTouchPoints > 1;
}

/**
 * The context's renderer name. Chromium and Safari mask RENDERER ("WebKit WebGL") and give the real
 * one through WEBGL_debug_renderer_info; Firefox reports a sanitised real name directly (and warns
 * that the extension is deprecated), so the extension is only asked for when the name is masked.
 */
export function readRendererName(gl: WebGLRenderingContext | WebGL2RenderingContext | null): string | undefined {
  if (!gl) return undefined;
  try {
    const name = gl.getParameter(gl.RENDERER) as unknown;
    if (typeof name === 'string' && name && name !== 'WebKit WebGL') return name;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const unmasked = ext ? (gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) as unknown) : undefined;
    return typeof unmasked === 'string' && unmasked ? unmasked : typeof name === 'string' ? name : undefined;
  } catch {
    return undefined;
  }
}

export function detectDevice(maxTextureSize: number, renderer?: string): DeviceInfo {
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    dpr: window.devicePixelRatio || 1,
    maxTextureSize,
    isMobileUA: isMobileUA(nav.userAgent, nav.maxTouchPoints ?? 0),
    memoryGB: nav.deviceMemory,
    renderer,
  };
}

export const QUALITY_STORAGE_KEY = 'ripplepose:quality';

/** The user's saved override, or null (also when storage is unavailable). A per-viewer convenience. */
export function readStoredQuality(): Level | null {
  try {
    const v = localStorage.getItem(QUALITY_STORAGE_KEY);
    return isQualityLevel(v) ? v : null;
  } catch {
    return null;
  }
}

export function writeStoredQuality(level: Level): void {
  try {
    localStorage.setItem(QUALITY_STORAGE_KEY, level);
  } catch {
    // Private mode or blocked storage: the choice just lasts for this session.
  }
}

export function clearStoredQuality(): void {
  try {
    localStorage.removeItem(QUALITY_STORAGE_KEY);
  } catch {
    // Private mode or blocked storage: ignore.
  }
}

interface QualityState {
  level: Level;
  /** The level detected by the device probe (kept even when the user overrides `level`). */
  detectedLevel: Level;
  /** The detected WebGL renderer name, or null if unknown / not yet probed. */
  rendererName: string | null;
  /** 'auto' once the device has been probed, 'user' for a stored or chosen level, 'default' before. */
  source: 'default' | 'auto' | 'user';
  /** Work mode: a temporary fast preview tier that never overwrites the saved user choice. */
  workMode: boolean;
  /** The live level saved when Work mode was switched on (internal). */
  savedLevelBeforeWork: Level | null;
  /** Whether the live level was auto-picked when Work mode was switched on (internal). */
  savedAutoBeforeWork: boolean;
  /** Flips Work mode on/off. */
  toggleWorkMode: () => void;
  /** Turns Work mode on (fast low tier) or off (restoring the previous tier). */
  setWorkMode: (on: boolean) => void;
  /** Reads the saved choice, once. Storage is never touched at import time (it can throw). */
  load: () => void;
  /** The user's choice: kept across visits. */
  choose: (level: Level) => void;
  /** Clears the user's override and restores the detected auto level. */
  chooseAuto: () => void;
  /** The device probe's result; always updates detectedLevel/rendererName, and updates active level unless source === 'user'. */
  setAuto: (level: Level, rendererName?: string | null) => void;
}

let loaded = false;

export const useQuality = create<QualityState>((set, get) => ({
  level: 'medium',
  detectedLevel: 'medium',
  rendererName: null,
  source: 'default',
  workMode: false,
  savedLevelBeforeWork: null,
  savedAutoBeforeWork: false,
  load: () => {
    if (loaded) return;
    loaded = true;
    const stored = readStoredQuality();
    if (stored && get().source === 'default') set({ level: stored, source: 'user' });
  },
  toggleWorkMode: () => {
    get().setWorkMode(!get().workMode);
  },
  setWorkMode: (on) => {
    const current = get();
    if (on === current.workMode) return;

    if (on) {
      // Keep the live tier and its provenance, but drop the view to low. Storage is untouched,
      // so the user's saved preset survives a refresh while Work mode is active.
      set({
        workMode: true,
        savedLevelBeforeWork: current.level,
        savedAutoBeforeWork: current.source === 'auto',
        level: 'low',
      });
      return;
    }

    const restoreLevel = current.savedLevelBeforeWork ?? current.detectedLevel;
    const wasAuto = current.savedAutoBeforeWork;
    set({
      workMode: false,
      savedLevelBeforeWork: null,
      savedAutoBeforeWork: false,
    });
    if (wasAuto) {
      get().chooseAuto();
    } else {
      set({ level: restoreLevel });
    }
  },
  choose: (level) => {
    loaded = true;
    writeStoredQuality(level);
    set({
      level,
      source: 'user',
      workMode: false,
      savedLevelBeforeWork: null,
      savedAutoBeforeWork: false,
    });
  },
  chooseAuto: () => {
    loaded = true;
    clearStoredQuality();
    set({
      level: get().detectedLevel,
      source: 'auto',
      workMode: false,
      savedLevelBeforeWork: null,
      savedAutoBeforeWork: false,
    });
  },
  setAuto: (level, rendererName) => {
    get().load();
    const patch: Partial<QualityState> = { detectedLevel: level };
    if (rendererName !== undefined) {
      patch.rendererName = rendererName;
    }
    // While Work mode holds the view at low, a probe only records the detected tier.
    if (get().source !== 'user' && !get().workMode) {
      patch.level = level;
      patch.source = 'auto';
    }
    set(patch);
  },
}));

export const MOTION_SETTLE_MS = 150;

/**
 * Tells when the view is in motion (a camera gesture or a handle drag). `start` reports moving
 * at once; `stop` reports settled once MOTION_SETTLE_MS pass without another `start`.
 */
export function createMotionGate(onChange: (moving: boolean) => void, settleMs = MOTION_SETTLE_MS) {
  let moving = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    start() {
      clearTimeout(timer);
      timer = undefined;
      if (!moving) {
        moving = true;
        onChange(true);
      }
    },
    stop() {
      if (!moving) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        moving = false;
        onChange(false);
      }, settleMs);
    },
    dispose() {
      clearTimeout(timer);
      timer = undefined;
    },
  };
}
