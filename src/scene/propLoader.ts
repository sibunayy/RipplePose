import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { PropKind } from '../doc/types';
import { PROP_VARIANT_COLORS } from './material';
import { isGlbPropKind } from './props';

/**
 * Neutral clay reference baked into `public/models/props/*.glb` (`clay_mid`, sRGB `#d8d5cf`).
 * Each GLB sub-material's relative luminance against this reference is stored in
 * `material.userData.baseShade` so switching clay swatches preserves multi-shade contrast.
 */
const BASE_CLAY_REF = new THREE.Color('#d8d5cf');
const BASE_CLAY_LUM =
  0.2126 * BASE_CLAY_REF.r + 0.7152 * BASE_CLAY_REF.g + 0.0722 * BASE_CLAY_REF.b;

const _targetColor = new THREE.Color();

const templateCache = new Map<PropKind, Promise<THREE.Group | null>>();

export function propGlbUrl(kind: PropKind): string {
  const base = import.meta.env.BASE_URL ?? '/';
  return `${base}models/props/${kind}.glb`;
}

function normalizeVariant(variant = 0): number {
  const n = PROP_VARIANT_COLORS.length;
  if (!Number.isFinite(variant)) return 0;
  const idx = Math.floor(variant) % n;
  return idx < 0 ? idx + n : idx;
}

function colorLuminance(c: THREE.Color): number {
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}

function computeBaseShade(color: THREE.Color): number {
  const lum = colorLuminance(color);
  if (!Number.isFinite(lum) || BASE_CLAY_LUM <= 0) return 1;
  return Math.max(0.15, Math.min(1.5, lum / BASE_CLAY_LUM));
}

function hasColor(mat: THREE.Material): mat is THREE.MeshStandardMaterial {
  return 'color' in mat && (mat as THREE.MeshStandardMaterial).color instanceof THREE.Color;
}

/**
 * Wraps a loaded GLTF scene into a clean `THREE.Group` whose bounding box rests at `y = 0`
 * (matching procedural `groundAtZero` and `PROP_LIBRARY[kind].grip` anchors) and enables shadows.
 */
function normalizePropTemplate(scene: THREE.Group, kind: PropKind): THREE.Group {
  const root = new THREE.Group();
  root.name = `prop:${kind}:template`;
  while (scene.children.length > 0) {
    root.add(scene.children[0]!);
  }
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  if (Number.isFinite(box.min.y) && Math.abs(box.min.y) > 1e-5) {
    for (const child of root.children) {
      child.position.y -= box.min.y;
    }
    root.updateMatrixWorld(true);
  }
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  });
  return root;
}

/**
 * Lazily fetches, decodes, and caches a CC0 1.0 prop GLB template by `PropKind`.
 * Deduplicates concurrent requests; returns `null` for non-GLB kinds or when loading fails
 * so callers fall back seamlessly to procedural geometry.
 */
export function loadPropGlb(kind: PropKind): Promise<THREE.Group | null> {
  if (!isGlbPropKind(kind)) return Promise.resolve(null);
  const cached = templateCache.get(kind);
  if (cached) return cached;

  const url = propGlbUrl(kind);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const promise = loader
    .loadAsync(url)
    .then((gltf) => normalizePropTemplate(gltf.scene, kind))
    .catch((err) => {
      console.warn(
        `RipplePose: failed to load prop GLB "${kind}" (${url}), keeping procedural fallback`,
        err,
      );
      if (templateCache.get(kind) === promise) {
        templateCache.delete(kind);
      }
      return null;
    });

  templateCache.set(kind, promise);
  return promise;
}

/**
 * Tints every cloned material inside `group` in place to `PROP_VARIANT_COLORS[variantIndex]`
 * while preserving each sub-material's relative multi-shade brightness (`userData.baseShade`).
 */
export function applyPropClayVariant(group: THREE.Object3D, variantIndex = 0): void {
  const idx = normalizeVariant(variantIndex);
  _targetColor.set(PROP_VARIANT_COLORS[idx]!);
  const visited = new Set<THREE.Material>();

  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material)
      ? mesh.material
      : mesh.material
        ? [mesh.material]
        : [];
    for (const mat of mats) {
      if (visited.has(mat) || !hasColor(mat)) continue;
      visited.add(mat);
      let shade = mat.userData.baseShade as number | undefined;
      if (typeof shade !== 'number' || !Number.isFinite(shade)) {
        shade = computeBaseShade(mat.color);
        mat.userData.baseShade = shade;
      }
      mat.color.setRGB(
        Math.min(1, _targetColor.r * shade),
        Math.min(1, _targetColor.g * shade),
        Math.min(1, _targetColor.b * shade),
      );
    }
  });
}

/**
 * Clones a cached prop GLB template into a fresh per-instance `THREE.Group` with cloned
 * materials tinted to `variantIndex` and shadow flags enabled. Shared geometries stay owned
 * by the template cache; call `disposePropInstance(group)` on unmount.
 */
export async function instantiatePropGlb(
  kind: PropKind,
  variantIndex = 0,
): Promise<THREE.Group | null> {
  const template = await loadPropGlb(kind);
  if (!template) return null;

  const instance = template.clone(true);
  instance.name = `prop:${kind}`;

  const clonedMaterials = new Map<THREE.Material, THREE.Material>();
  const cloneMat = (src: THREE.Material): THREE.Material => {
    let cloned = clonedMaterials.get(src);
    if (!cloned) {
      cloned = src.clone();
      if (hasColor(src)) {
        cloned.userData.baseShade = computeBaseShade(src.color);
      }
      clonedMaterials.set(src, cloned);
    }
    return cloned;
  };

  instance.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map(cloneMat);
    } else if (mesh.material) {
      mesh.material = cloneMat(mesh.material);
    }
  });

  applyPropClayVariant(instance, variantIndex);
  return instance;
}

/**
 * Disposes ONLY cloned instance materials without touching shared template geometries
 * cached by `loadPropGlb` or shared studio clay materials.
 */
export function disposePropInstance(group: THREE.Object3D): void {
  const disposed = new Set<THREE.Material>();
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material)
      ? mesh.material
      : mesh.material
        ? [mesh.material]
        : [];
    for (const mat of mats) {
      if (disposed.has(mat) || mat.userData?.sharedClay) continue;
      disposed.add(mat);
      mat.dispose();
    }
  });
}
