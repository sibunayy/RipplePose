import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import type { HdriId } from '../doc/types';
import { ENVIRONMENT_META } from '../scene/environments';
import { useScene } from '../store/sceneStore';

interface CachedHdri {
  envMap: THREE.Texture;
  rawTex: THREE.DataTexture;
}

const rendererCache = new WeakMap<THREE.WebGLRenderer, Map<HdriId, CachedHdri>>();
const inflightCache = new WeakMap<THREE.WebGLRenderer, Map<HdriId, Promise<CachedHdri>>>();
const retiredRenderers = new WeakSet<THREE.WebGLRenderer>();

function getRendererMap(gl: THREE.WebGLRenderer): Map<HdriId, CachedHdri> {
  let map = rendererCache.get(gl);
  if (!map) {
    map = new Map();
    rendererCache.set(gl, map);
  }
  return map;
}

function loadHdriForRenderer(gl: THREE.WebGLRenderer, id: Exclude<HdriId, 'none'>): Promise<CachedHdri> {
  const map = getRendererMap(gl);
  const hit = map.get(id);
  if (hit) return Promise.resolve(hit);

  let inflight = inflightCache.get(gl);
  if (!inflight) {
    inflight = new Map();
    inflightCache.set(gl, inflight);
  }
  const existing = inflight.get(id);
  if (existing) return existing;

  const url = `${import.meta.env.BASE_URL}hdri/${id}.hdr`;
  const loader = new HDRLoader();
  const promise = new Promise<CachedHdri>((resolve, reject) => {
    loader.load(
      url,
      (rawTex) => {
        inflight?.delete(id);
        if (retiredRenderers.has(gl) || gl.getContext().isContextLost()) {
          rawTex.dispose();
          reject(new Error('renderer retired before HDRI upload'));
          return;
        }
        rawTex.mapping = THREE.EquirectangularReflectionMapping;
        const pmrem = new THREE.PMREMGenerator(gl);
        try {
          pmrem.compileEquirectangularShader();
          const rt = pmrem.fromEquirectangular(rawTex);
          const entry: CachedHdri = { envMap: rt.texture, rawTex };
          getRendererMap(gl).set(id, entry);
          resolve(entry);
        } catch (error) {
          rawTex.dispose();
          reject(error);
        } finally {
          pmrem.dispose();
        }
      },
      undefined,
      (err) => {
        inflight?.delete(id);
        reject(err);
      },
    );
  });

  inflight.set(id, promise);
  return promise;
}

function disposeRendererCache(gl: THREE.WebGLRenderer): void {
  retiredRenderers.add(gl);
  const map = rendererCache.get(gl);
  if (map) {
    for (const entry of map.values()) {
      entry.envMap.dispose();
      entry.rawTex.dispose();
    }
    map.clear();
    rendererCache.delete(gl);
  }
  inflightCache.delete(gl);
}

function readCanvasToken(): string {
  if (typeof document === 'undefined' || typeof getComputedStyle === 'undefined') return '#1e1f23';
  return getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim() || '#1e1f23';
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Owns `scene.environment` (PMREM HDRI reflections) and `scene.background`
 * (either the equirectangular HDRI backdrop or the active environment/theme color).
 */
export function HdriEnvironment() {
  const hdri = useScene((s) => s.doc.lighting.hdri);
  const environment = useScene((s) => s.doc.environment);
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);

  const [loaded, setLoaded] = useState<{ id: HdriId; data: CachedHdri } | null>(null);
  const [canvasColor, setCanvasColor] = useState(readCanvasToken);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const mo = new MutationObserver(() => setCanvasColor(readCanvasToken()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => mo.disconnect();
  }, []);

  useEffect(() => {
    if (hdri.id === 'none') {
      setLoaded(null);
      return;
    }

    const cached = getRendererMap(gl).get(hdri.id);
    if (cached) {
      setLoaded({ id: hdri.id, data: cached });
      return;
    }

    let cancelled = false;
    loadHdriForRenderer(gl, hdri.id)
      .then((data) => {
        if (!cancelled) setLoaded({ id: hdri.id, data });
      })
      .catch(() => {
        if (!cancelled) setLoaded(null);
      });

    return () => {
      cancelled = true;
    };
  }, [gl, hdri.id]);

  useEffect(() => {
    const activeData = hdri.id !== 'none' && loaded?.id === hdri.id ? loaded.data : null;
    const rad = THREE.MathUtils.degToRad(hdri.rotationDeg);

    if (activeData) {
      scene.environment = activeData.envMap;
      scene.environmentIntensity = hdri.intensity;
      scene.environmentRotation.set(0, rad, 0);
    } else {
      scene.environment = null;
      scene.environmentIntensity = 0;
    }

    if (hdri.showBackground && activeData) {
      scene.background = activeData.rawTex;
      scene.backgroundRotation.set(0, rad, 0);
      scene.backgroundBlurriness = 0.04;
      scene.backgroundIntensity = clamp(hdri.intensity, 0.35, 1.5);
    } else {
      const useCanvasToken = environment === 'none' || environment === 'grid';
      const bgHex = useCanvasToken ? canvasColor : ENVIRONMENT_META[environment].backgroundColor;
      if (scene.background instanceof THREE.Color) {
        scene.background.set(bgHex);
      } else {
        scene.background = new THREE.Color(bgHex);
      }
      scene.backgroundBlurriness = 0;
      scene.backgroundIntensity = 1;
    }
  }, [scene, hdri.id, hdri.intensity, hdri.rotationDeg, hdri.showBackground, loaded, environment, canvasColor]);

  useEffect(() => {
    return () => {
      scene.environment = null;
      disposeRendererCache(gl);
    };
  }, [gl, scene]);

  return null;
}
