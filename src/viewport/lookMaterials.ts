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

/** Walks up the parent chain checking `userData.sceneObjectId`, returning `null` if absent. */
export function getObjectSceneId(obj: THREE.Object3D): string | null {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    const id = cur.userData?.sceneObjectId;
    if (typeof id === 'string' && id.length > 0) {
      return id;
    }
    cur = cur.parent;
  }
  return null;
}

/** Walks up the parent chain checking `userData.exportRole`, returning `null` if absent. */
export function getObjectExportRole(obj: THREE.Object3D): string | null {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    const role = cur.userData?.exportRole;
    if (typeof role === 'string' && role.length > 0) {
      return role;
    }
    cur = cur.parent;
  }
  return null;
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
  private readonly holdoutMaterials = new Map<THREE.Side, THREE.MeshBasicMaterial>();
  private readonly lightingMaterials = new Map<THREE.Side, THREE.MeshStandardMaterial>();
  private readonly shadowOnlyMaterials = new Map<THREE.Side, THREE.ShadowMaterial>();
  private readonly colourIdMaterials = new Map<string, THREE.MeshBasicMaterial>();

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

  getHoldoutMaterial(origMat?: THREE.Material): THREE.MeshBasicMaterial {
    const side = getMaterialSide(origMat);
    let mat = this.holdoutMaterials.get(side);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({
        colorWrite: false,
        depthWrite: true,
        depthTest: true,
        side,
      });
      this.holdoutMaterials.set(side, mat);
    }
    return mat;
  }

  getLightingMaterial(origMat?: THREE.Material): THREE.MeshStandardMaterial {
    const side = getMaterialSide(origMat);
    let mat = this.lightingMaterials.get(side);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.9,
        metalness: 0,
        side,
      });
      this.lightingMaterials.set(side, mat);
    }
    return mat;
  }

  getShadowOnlyMaterial(origMat?: THREE.Material): THREE.ShadowMaterial {
    const side = getMaterialSide(origMat);
    let mat = this.shadowOnlyMaterials.get(side);
    if (!mat) {
      mat = new THREE.ShadowMaterial({
        transparent: false,
        depthWrite: true,
        side,
        toneMapped: false,
      });
      mat.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          'gl_FragColor = vec4( color, opacity * ( 1.0 - getShadowMask() ) );',
          'gl_FragColor = vec4( vec3( getShadowMask() ), 1.0 );',
        );
      };
      mat.customProgramCacheKey = () => 'ripplepose-shadow-only-v1';
      this.shadowOnlyMaterials.set(side, mat);
    }
    return mat;
  }

  getColourIdMaterial(hex: string, origMat?: THREE.Material): THREE.MeshBasicMaterial {
    const side = getMaterialSide(origMat);
    const key = `${hex}|${side}`;
    let mat = this.colourIdMaterials.get(key);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({
        color: hex,
        toneMapped: false,
        side,
      });
      this.colourIdMaterials.set(key, mat);
    }
    return mat;
  }

  dispose(): void {
    for (const m of this.claySubjectMaterials.values()) m.dispose();
    for (const m of this.clayBackdropMaterials.values()) m.dispose();
    for (const m of this.toonMaterials.values()) m.dispose();
    for (const m of this.silhouetteMaterials.values()) m.dispose();
    for (const m of this.normalMaterials.values()) m.dispose();
    for (const m of this.holdoutMaterials.values()) m.dispose();
    for (const m of this.lightingMaterials.values()) m.dispose();
    for (const m of this.shadowOnlyMaterials.values()) m.dispose();
    for (const m of this.colourIdMaterials.values()) m.dispose();
    this.claySubjectMaterials.clear();
    this.clayBackdropMaterials.clear();
    this.toonMaterials.clear();
    this.silhouetteMaterials.clear();
    this.normalMaterials.clear();
    this.holdoutMaterials.clear();
    this.lightingMaterials.clear();
    this.shadowOnlyMaterials.clear();
    this.colourIdMaterials.clear();
    this.toonGradient.dispose();
  }
}

export interface LookOverrideOptions {
  hideHelpers?: boolean;
  hideBackdrops?: boolean;
  forceNormalPass?: boolean;
  overrideBackground?: THREE.Color | null | undefined;
  isolateObjectId?: string | null;
  isolation?: 'occluded' | 'full';
  holdoutSubjects?: boolean;
  exportPass?: 'shadows' | 'lighting' | 'colour-id' | null;
  colourIdMap?: Map<string, string>;
}

function resolveOverrideMaterial(
  origMat: THREE.Material,
  role: LookRole,
  exportRole: string | null,
  sceneId: string | null,
  look: LookState,
  cache: LookMaterialCache,
  forceNormalPass: boolean,
  isOccluder: boolean,
  exportPass: 'shadows' | 'lighting' | 'colour-id' | null,
  colourIdMap: Map<string, string> | undefined,
): THREE.Material {
  if (isOccluder) {
    return cache.getHoldoutMaterial(origMat);
  }
  if (forceNormalPass || look.style === 'normals') {
    return cache.getNormalMaterial(origMat);
  }
  if (exportPass === 'shadows') {
    if (role === 'subject' || role === 'backdrop' || exportRole === 'shadowCatcher') {
      return cache.getShadowOnlyMaterial(origMat);
    }
    return origMat;
  }
  if (exportPass === 'lighting') {
    if (role === 'subject' || role === 'backdrop') {
      return cache.getLightingMaterial(origMat);
    }
    return origMat;
  }
  if (exportPass === 'colour-id') {
    if (role === 'subject') {
      const hex = (sceneId && colourIdMap?.get(sceneId)) ?? '#000000';
      return cache.getColourIdMaterial(hex, origMat);
    }
    if (role === 'backdrop') {
      return cache.getColourIdMaterial('#1a1a1a', origMat);
    }
    return origMat;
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
  const isolateObjectId = opts.isolateObjectId ?? null;
  const isolation = opts.isolation ?? 'full';
  const holdoutSubjects = Boolean(opts.holdoutSubjects);
  const exportPass = opts.exportPass ?? null;
  const colourIdMap = opts.colourIdMap;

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
    holdoutSubjects ||
    exportPass !== null ||
    (isolateObjectId !== null && isolation === 'occluded') ||
    look.style === 'normals' ||
    look.style === 'clay' ||
    look.style === 'toon' ||
    look.style === 'silhouette';

  const savedVisibility: Array<{ obj: THREE.Object3D; visible: boolean }> = [];
  const savedMaterials: Array<{ mesh: THREE.Mesh; material: THREE.Material | THREE.Material[] }> = [];
  const savedRenderOrders: Array<{ obj: THREE.Object3D; renderOrder: number }> = [];
  const hasBgOverride = opts.overrideBackground !== undefined;
  const prevBackground = scene.background;

  scene.traverse((obj) => {
    const role = getObjectLookRole(obj);
    const exportRole = getObjectExportRole(obj);

    if (exportPass === 'shadows' && exportRole === 'shadowCatcher' && !isolateObjectId) {
      if (!obj.visible) {
        savedVisibility.push({ obj, visible: obj.visible });
        obj.visible = true;
      }
    } else if ((role === 'helper' && hideHelpers) || (role === 'backdrop' && hideBackdrops)) {
      if (obj.visible) {
        savedVisibility.push({ obj, visible: obj.visible });
        obj.visible = false;
      }
      return;
    }

    const sceneId = role === 'subject' ? getObjectSceneId(obj) : null;
    // Only objects tagged with a real, different sceneObjectId count as "other subjects".
    // Untagged objects (the scene root itself, plain groups) must never be hidden or
    // swapped to holdout — getObjectLookRole defaults to 'subject' for them.
    const isOtherSubject = Boolean(
      isolateObjectId && role === 'subject' && sceneId !== null && sceneId !== isolateObjectId,
    );

    if (isOtherSubject && isolation === 'full') {
      if (obj.visible) {
        savedVisibility.push({ obj, visible: obj.visible });
        obj.visible = false;
      }
      return;
    }

    const isOccluder =
      (isOtherSubject && isolation === 'occluded') ||
      (holdoutSubjects && role === 'subject');

    if (shouldSwapMaterial && obj.visible && (obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      const orig = mesh.material;
      const isWeightPaintActive =
        !isOccluder &&
        !forceNormalPass &&
        exportPass === null &&
        (mesh.userData?.weightPaintActive === true ||
          (Array.isArray(orig)
            ? orig.some((m) => m?.userData?.weightPaintActive === true)
            : orig?.userData?.weightPaintActive === true));
      if (isWeightPaintActive) {
        return;
      }
      if (isOccluder) {
        savedRenderOrders.push({ obj: mesh, renderOrder: mesh.renderOrder });
        mesh.renderOrder = -1;
      }
      if (Array.isArray(orig)) {
        const next = orig.map((m) =>
          resolveOverrideMaterial(
            m,
            role,
            exportRole,
            sceneId,
            look,
            cache,
            forceNormalPass,
            isOccluder,
            exportPass,
            colourIdMap,
          ),
        );
        if (next.some((m, idx) => m !== orig[idx])) {
          savedMaterials.push({ mesh, material: orig });
          mesh.material = next;
        }
      } else if (orig) {
        const next = resolveOverrideMaterial(
          orig,
          role,
          exportRole,
          sceneId,
          look,
          cache,
          forceNormalPass,
          isOccluder,
          exportPass,
          colourIdMap,
        );
        if (next !== orig) {
          savedMaterials.push({ mesh, material: orig });
          mesh.material = next;
        }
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
    for (let i = savedRenderOrders.length - 1; i >= 0; i -= 1) {
      const entry = savedRenderOrders[i]!;
      entry.obj.renderOrder = entry.renderOrder;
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
