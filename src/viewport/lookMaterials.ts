import * as THREE from 'three';
import type { LookState, ToneMappingMode } from '../doc/types';

export const TONE_MAPPING_THREE: Record<ToneMappingMode, THREE.ToneMapping> = {
  aces: THREE.ACESFilmicToneMapping,
  agx: THREE.AgXToneMapping,
  neutral: THREE.NeutralToneMapping,
  reinhard: THREE.ReinhardToneMapping,
};

export type LookRole = 'subject' | 'backdrop' | 'helper';

/** Walks up the parent chain checking `userData.lookRole`, defaulting to `'subject'`. */
export function getObjectLookRole(obj: THREE.Object3D): LookRole {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    const role = cur.userData?.lookRole;
    if (role === 'subject' || role === 'backdrop' || role === 'helper') {
      return role;
    }
    cur = cur.parent;
  }
  return 'subject';
}

const BACKDROP_CLAY_LUMINANCE = 0.72;

function getMaterialSide(mat: THREE.Material | undefined): THREE.Side {
  return mat ? mat.side : THREE.FrontSide;
}

function getMaterialFlatShading(mat: THREE.Material | undefined): boolean {
  if (!mat) return false;
  return 'flatShading' in mat ? Boolean((mat as THREE.MeshStandardMaterial).flatShading) : false;
}

function getMaterialColorHex(mat: THREE.Material | undefined): number {
  if (mat && 'color' in mat && (mat as { color?: unknown }).color instanceof THREE.Color) {
    return (mat as { color: THREE.Color }).color.getHex();
  }
  return 0xffffff;
}

function getMaterialMap(mat: THREE.Material | undefined): THREE.Texture | null {
  if (mat && 'map' in mat) {
    const m = (mat as { map?: unknown }).map;
    return m instanceof THREE.Texture ? m : null;
  }
  return null;
}

function getMaterialVertexColors(mat: THREE.Material | undefined): boolean {
  return mat ? Boolean(mat.vertexColors) : false;
}

export class LookMaterialCache {
  readonly toonGradient: THREE.DataTexture;

  private readonly claySubjectMaterials = new Map<THREE.Side, THREE.MeshStandardMaterial>();
  private readonly clayBackdropMaterials = new Map<THREE.Side, THREE.MeshStandardMaterial>();
  private readonly toonMaterials = new Map<string, THREE.MeshToonMaterial>();
  private readonly silhouetteMaterials = new Map<THREE.Side, THREE.MeshBasicMaterial>();
  private readonly normalMaterials = new Map<string, THREE.MeshNormalMaterial>();

  constructor() {
    // 4-band cel gradient in RGBAFormat + UnsignedByteType + NearestFilter for universal WebGL2 Safari support
    const data = new Uint8Array([
      60, 60, 60, 255,
      130, 130, 130, 255,
      200, 200, 200, 255,
      255, 255, 255, 255,
    ]);
    const tex = new THREE.DataTexture(data, 4, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    this.toonGradient = tex;
  }

  getClayMaterial(colorHex: string, isBackdrop: boolean, origMat?: THREE.Material): THREE.MeshStandardMaterial {
    const side = getMaterialSide(origMat);
    const pool = isBackdrop ? this.clayBackdropMaterials : this.claySubjectMaterials;
    let mat = pool.get(side);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({
        roughness: 0.88,
        metalness: 0,
        side,
      });
      pool.set(side, mat);
    }
    mat.color.set(colorHex);
    if (isBackdrop) {
      mat.color.multiplyScalar(BACKDROP_CLAY_LUMINANCE);
    }
    return mat;
  }

  getToonMaterial(origMat?: THREE.Material): THREE.MeshToonMaterial {
    const colorHex = getMaterialColorHex(origMat);
    const map = getMaterialMap(origMat);
    const mapUuid = map ? map.uuid : 'none';
    const flatShading = getMaterialFlatShading(origMat);
    const side = getMaterialSide(origMat);
    const vertexColors = getMaterialVertexColors(origMat);
    const key = `${colorHex.toString(16)}|${mapUuid}|${flatShading ? 1 : 0}|${side}|${vertexColors ? 1 : 0}`;

    let mat = this.toonMaterials.get(key);
    if (!mat) {
      mat = new THREE.MeshToonMaterial({
        color: colorHex,
        map,
        gradientMap: this.toonGradient,
        side,
        vertexColors,
      });
      this.toonMaterials.set(key, mat);
    }
    return mat;
  }

  getSilhouetteMaterial(colorHex: string, origMat?: THREE.Material): THREE.MeshBasicMaterial {
    const side = getMaterialSide(origMat);
    let mat = this.silhouetteMaterials.get(side);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({
        toneMapped: false,
        side,
      });
      this.silhouetteMaterials.set(side, mat);
    }
    mat.color.set(colorHex);
    return mat;
  }

  getNormalMaterial(origMat?: THREE.Material): THREE.MeshNormalMaterial {
    const side = getMaterialSide(origMat);
    const flatShading = getMaterialFlatShading(origMat);
    const key = `${side}|${flatShading ? 1 : 0}`;
    let mat = this.normalMaterials.get(key);
    if (!mat) {
      mat = new THREE.MeshNormalMaterial({
        side,
        flatShading,
      });
      this.normalMaterials.set(key, mat);
    }
    return mat;
  }

  dispose(): void {
    for (const m of this.claySubjectMaterials.values()) m.dispose();
    for (const m of this.clayBackdropMaterials.values()) m.dispose();
    for (const m of this.toonMaterials.values()) m.dispose();
    for (const m of this.silhouetteMaterials.values()) m.dispose();
    for (const m of this.normalMaterials.values()) m.dispose();
    this.claySubjectMaterials.clear();
    this.clayBackdropMaterials.clear();
    this.toonMaterials.clear();
    this.silhouetteMaterials.clear();
    this.normalMaterials.clear();
    this.toonGradient.dispose();
  }
}

export interface LookOverrideOptions {
  hideHelpers?: boolean;
  hideBackdrops?: boolean;
  forceNormalPass?: boolean;
  overrideBackground?: THREE.Color | null | undefined;
}

function resolveOverrideMaterial(
  origMat: THREE.Material,
  role: LookRole,
  look: LookState,
  cache: LookMaterialCache,
  forceNormalPass: boolean,
): THREE.Material {
  if (forceNormalPass || look.style === 'normals') {
    return cache.getNormalMaterial(origMat);
  }
  if (look.style === 'clay') {
    return cache.getClayMaterial(look.clayColor, role === 'backdrop', origMat);
  }
  if (look.style === 'toon') {
    return cache.getToonMaterial(origMat);
  }
  if (look.style === 'silhouette') {
    return cache.getSilhouetteMaterial(look.silhouetteColor, origMat);
  }
  return origMat;
}

export function withLookOverrides<T>(
  scene: THREE.Scene,
  look: LookState,
  cache: LookMaterialCache,
  opts: LookOverrideOptions,
  fn: () => T,
): T {
  const forceNormalPass = Boolean(opts.forceNormalPass);
  const hideHelpers = Boolean(
    opts.hideHelpers ||
      forceNormalPass ||
      look.style === 'line-art' ||
      look.style === 'silhouette' ||
      look.style === 'normals' ||
      look.style === 'depth',
  );
  const hideBackdrops = Boolean(opts.hideBackdrops || look.style === 'silhouette');
  const shouldSwapMaterial =
    forceNormalPass ||
    look.style === 'normals' ||
    look.style === 'clay' ||
    look.style === 'toon' ||
    look.style === 'silhouette';

  const savedVisibility: Array<{ obj: THREE.Object3D; visible: boolean }> = [];
  const savedMaterials: Array<{ mesh: THREE.Mesh; material: THREE.Material | THREE.Material[] }> = [];
  const hasBgOverride = opts.overrideBackground !== undefined;
  const prevBackground = scene.background;

  scene.traverse((obj) => {
    const role = getObjectLookRole(obj);
    if ((role === 'helper' && hideHelpers) || (role === 'backdrop' && hideBackdrops)) {
      if (obj.visible) {
        savedVisibility.push({ obj, visible: obj.visible });
        obj.visible = false;
      }
      return;
    }

    if (shouldSwapMaterial && obj.visible && (obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      const orig = mesh.material;
      if (Array.isArray(orig)) {
        savedMaterials.push({ mesh, material: orig });
        mesh.material = orig.map((m) => resolveOverrideMaterial(m, role, look, cache, forceNormalPass));
      } else if (orig) {
        savedMaterials.push({ mesh, material: orig });
        mesh.material = resolveOverrideMaterial(orig, role, look, cache, forceNormalPass);
      }
    }
  });

  if (hasBgOverride) {
    scene.background = opts.overrideBackground ?? null;
  }

  try {
    return fn();
  } finally {
    if (hasBgOverride) {
      scene.background = prevBackground;
    }
    for (let i = savedMaterials.length - 1; i >= 0; i -= 1) {
      const entry = savedMaterials[i]!;
      entry.mesh.material = entry.material;
    }
    for (let i = savedVisibility.length - 1; i >= 0; i -= 1) {
      const entry = savedVisibility[i]!;
      entry.obj.visible = entry.visible;
    }
  }
}
