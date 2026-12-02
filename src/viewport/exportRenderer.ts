import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { FullScreenQuad, type Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { CopyShader } from 'three/examples/jsm/shaders/CopyShader.js';
import type { LookState, SceneDoc } from '../doc/types';
import {
  buildExportZipBlob,
  buildPsdBlob,
  encodeRgbaToImageBlob,
  encodeRgbaToPngBytes,
  trimRgbaToTightBounds,
} from '../export/encoders';
import { buildColourIdMap, buildExportLayerTree, flattenLayerTreeForZip } from '../export/layerStack';
import { computeTileGrid, resolveExportDimensions } from '../export/memoryBudget';
import { makeExportFilename } from '../export/shareFile';
import type {
  ColourIdLegendEntry,
  ExportCallbacks,
  ExportLayerNode,
  ExportOptions,
  ExportPassId,
  ExportProgress,
  ExportResult,
  TileSpec,
  TrimmedRgbaLayer,
} from '../export/types';
import { isDiagnosticStyle } from '../look/presets';
import { detectDevice, type Level } from '../platform/quality';
import { computeLookPipelineState } from './LookComposer';
import { computeViewfinderRect, focalLengthToFovDeg } from './cameraMath';
import { LookMaterialCache, TONE_MAPPING_THREE, getObjectLookRole, withLookOverrides } from './lookMaterials';
import {
  DofShader,
  FinishShader,
  NormalDepthPass,
  SsaoPass,
  StyleEdgeShader,
  pickRenderTargetType,
  type SsaoTileInfo,
} from './lookShaders';

export type ExportCamera = THREE.PerspectiveCamera | THREE.OrthographicCamera;

/**
 * Constructs an ephemeral camera strictly from `doc.camera` (Shot Camera) so exporting
 * while in Free Camera mode always captures the framed Shot Camera cleanly.
 */
export function createShotExportCamera(
  doc: SceneDoc,
  exportWidth: number,
  exportHeight: number,
  viewportCss: { width: number; height: number },
): ExportCamera {
  const cam = doc.camera;
  const vf = computeViewfinderRect(viewportCss, cam.frame);
  const vfRatio = cam.frame.preset === 'free' ? 1 : vf.height / Math.max(1, viewportCss.height);
  const aspect = Math.max(1, exportWidth) / Math.max(1, exportHeight);

  let camera: ExportCamera;
  if (cam.projection === 'orthographic') {
    const exportOrthoHeight = cam.orthoHeight * vfRatio;
    const halfH = exportOrthoHeight / 2;
    const halfW = halfH * aspect;
    camera = new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, -50, 200);
  } else {
    const baseFovRad = THREE.MathUtils.degToRad(focalLengthToFovDeg(cam.focalLengthMm));
    const exportFovDeg = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(baseFovRad / 2) * vfRatio));
    camera = new THREE.PerspectiveCamera(exportFovDeg, aspect, 0.05, 200);
  }

  camera.position.set(cam.position[0], cam.position[1], cam.position[2]);
  camera.lookAt(cam.target[0], cam.target[1], cam.target[2]);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  return camera;
}

/**
 * Configures `camera` to render the exact padded tile sub-frustum of a `fullW × fullH` export.
 */
export function applyTileCameraProjection(
  camera: ExportCamera,
  fullW: number,
  fullH: number,
  tile: TileSpec,
  baseOrthoHalfW: number,
  baseOrthoHalfH: number,
): void {
  if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
    const persp = camera as THREE.PerspectiveCamera;
    persp.setViewOffset(fullW, fullH, tile.paddedX, tile.paddedY, tile.paddedWidth, tile.paddedHeight);
    return;
  }

  const ortho = camera as THREE.OrthographicCamera;
  const safeW = Math.max(1, fullW);
  const safeH = Math.max(1, fullH);
  ortho.left = -baseOrthoHalfW + (tile.paddedX / safeW) * 2 * baseOrthoHalfW;
  ortho.right = -baseOrthoHalfW + ((tile.paddedX + tile.paddedWidth) / safeW) * 2 * baseOrthoHalfW;
  ortho.top = baseOrthoHalfH - (tile.paddedY / safeH) * 2 * baseOrthoHalfH;
  ortho.bottom = baseOrthoHalfH - ((tile.paddedY + tile.paddedHeight) / safeH) * 2 * baseOrthoHalfH;
  ortho.updateProjectionMatrix();
}

const _camPos = new THREE.Vector3();
const _camForward = new THREE.Vector3();
const _box = new THREE.Box3();
const _center = new THREE.Vector3();

/**
 * Computes signed camera-forward depth for every scene root with `userData.sceneObjectId`,
 * enabling accurate front-to-back sorting in `buildExportLayerTree`.
 */
export function computeObjectCameraDepths(scene: THREE.Scene, camera: THREE.Camera): Map<string, number> {
  const depths = new Map<string, number>();
  camera.updateMatrixWorld(true);
  _camPos.setFromMatrixPosition(camera.matrixWorld);
  camera.getWorldDirection(_camForward);

  scene.traverse((obj) => {
    const id = obj.userData?.sceneObjectId;
    if (typeof id !== 'string' || id.length === 0 || depths.has(id)) return;
    _box.setFromObject(obj);
    if (!_box.isEmpty()) {
      _box.getCenter(_center);
    } else {
      obj.getWorldPosition(_center);
    }
    const depth = _center.sub(_camPos).dot(_camForward);
    depths.set(id, depth);
  });

  return depths;
}

type LayerRenderTask =
  | { kind: 'beauty' }
  | { kind: 'object'; objectId: string }
  | { kind: 'backdrop' }
  | { kind: 'pass'; passId: ExportPassId; targetObjectId?: string; targetBackdrop?: boolean };

type LeafExportNode = Exclude<ExportLayerNode, { kind: 'folder' }>;

function collectLeafNodes(nodes: ExportLayerNode[]): LeafExportNode[] {
  const out: LeafExportNode[] = [];
  for (const node of nodes) {
    if (node.kind === 'folder') {
      out.push(...collectLeafNodes(node.children));
    } else {
      out.push(node);
    }
  }
  return out;
}

function taskForLeaf(node: LeafExportNode): LayerRenderTask {
  switch (node.kind) {
    case 'object':
      return { kind: 'object', objectId: node.objectId };
    case 'backdrop':
      return { kind: 'backdrop' };
    case 'pass':
      return {
        kind: 'pass',
        passId: node.passId,
        targetObjectId: node.targetObjectId,
        targetBackdrop: node.targetBackdrop,
      };
  }
}

function formatLeafProgressLabel(doc: SceneDoc, leaf: LeafExportNode): string {
  if (leaf.kind !== 'pass') return leaf.name;
  if (leaf.targetObjectId) {
    const objName = doc.objects[leaf.targetObjectId]?.name;
    return objName ? `${objName} — ${leaf.name}` : leaf.name;
  }
  if (leaf.targetBackdrop) {
    return `Backdrop — ${leaf.name}`;
  }
  return leaf.name;
}

function yieldFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}

function withSubjectsHidden<T>(scene: THREE.Scene, fn: () => T): T {
  const saved: Array<{ obj: THREE.Object3D; visible: boolean }> = [];
  scene.traverse((obj) => {
    if (getObjectLookRole(obj) === 'subject' && obj.visible) {
      saved.push({ obj, visible: obj.visible });
      obj.visible = false;
    }
  });
  try {
    return fn();
  } finally {
    for (let i = saved.length - 1; i >= 0; i -= 1) {
      const entry = saved[i]!;
      entry.obj.visible = entry.visible;
    }
  }
}

function makeTileInfo(tile: TileSpec, fullHeight: number): SsaoTileInfo {
  return {
    fullUvOffset: tile.fullUvOffset,
    fullUvScale: tile.fullUvScale,
    tilePixelOrigin: [tile.paddedX, fullHeight - tile.paddedY - tile.paddedHeight],
  };
}

function updateStyleEdgeUniformsForExport(
  uniforms: Record<string, THREE.IUniform>,
  look: LookState,
  camera: THREE.Camera,
  normalDepth: NormalDepthPass,
  aoTex: THREE.Texture | null,
  aoIntensity: number,
  pixelW: number,
  pixelH: number,
  mode: number,
  transparent: boolean,
  lineScale: number,
  tDiffuse: THREE.Texture | null = null,
): void {
  const isOrtho = (camera as THREE.OrthographicCamera).isOrthographicCamera ? 1.0 : 0.0;
  const near = (camera as THREE.PerspectiveCamera).near ?? 0.1;
  const far = (camera as THREE.PerspectiveCamera).far ?? 100.0;

  uniforms.tDiffuse!.value = tDiffuse;
  uniforms.tNormal!.value = normalDepth.normalTex;
  uniforms.tDepth!.value = normalDepth.depthTex;
  uniforms.tAo!.value = aoTex;
  (uniforms.uResolution!.value as THREE.Vector2).set(pixelW, pixelH);
  uniforms.uCameraNear!.value = near;
  uniforms.uCameraFar!.value = far;
  uniforms.uIsOrtho!.value = isOrtho;
  uniforms.uMode!.value = mode;
  uniforms.uThickness!.value = Math.max(
    look.lineArt.thickness * lineScale,
    Math.min(look.lineArt.thickness, 0.75),
  );
  uniforms.uSensitivity!.value = look.lineArt.sensitivity;
  (uniforms.uInkColor!.value as THREE.Color).set(look.lineArt.inkColor);
  (uniforms.uPaperColor!.value as THREE.Color).set(look.lineArt.paperColor);
  uniforms.uEdgeStrength!.value = look.toonEdgeStrength;
  uniforms.uAoIntensity!.value = aoIntensity;
  uniforms.uDepthNear!.value = look.depthNear;
  uniforms.uDepthFar!.value = look.depthFar;
  uniforms.uTransparent!.value = transparent ? 1.0 : 0.0;
}

function updateFinishUniformsForExport(
  uniforms: Record<string, THREE.IUniform>,
  look: LookState,
  pixelW: number,
  pixelH: number,
  maskTex: THREE.Texture | null,
  useAlphaMask: boolean,
  tileInfo: SsaoTileInfo,
): void {
  (uniforms.uResolution!.value as THREE.Vector2).set(pixelW, pixelH);
  uniforms.uSharpen!.value = look.post.sharpen;
  uniforms.uChromaticAberration!.value = look.post.chromaticAberration;
  uniforms.uTemperature!.value = look.grade.temperature;
  uniforms.uTint!.value = look.grade.tint;
  uniforms.uSaturation!.value = look.grade.saturation;
  uniforms.uContrast!.value = look.grade.contrast;
  uniforms.uLift!.value = look.grade.lift;
  uniforms.uGain!.value = look.grade.gain;
  uniforms.uVignette!.value = look.post.vignette;
  uniforms.uGrain!.value = look.post.grain;
  uniforms.uTime!.value = 0;
  uniforms.tMask!.value = maskTex;
  uniforms.uUseAlphaMask!.value = useAlphaMask ? 1.0 : 0.0;
  (uniforms.uFullUvOffset!.value as THREE.Vector2).set(tileInfo.fullUvOffset[0], tileInfo.fullUvOffset[1]);
  (uniforms.uFullUvScale!.value as THREE.Vector2).set(tileInfo.fullUvScale[0], tileInfo.fullUvScale[1]);
  (uniforms.uTilePixelOrigin!.value as THREE.Vector2).set(tileInfo.tilePixelOrigin[0], tileInfo.tilePixelOrigin[1]);
}

/**
 * Renders a complete still image, layered PSD, or PNG-layer ZIP from the Shot Camera
 * using memory-bounded tiled WebGL rendering.
 */
export async function renderSceneExport(params: {
  gl: THREE.WebGLRenderer;
  scene: THREE.Scene;
  doc: SceneDoc;
  level: Level;
  viewportCss: { width: number; height: number };
  options: ExportOptions;
  callbacks?: ExportCallbacks;
}): Promise<ExportResult> {
  const { gl, scene, doc, level, viewportCss, options, callbacks } = params;

  const checkReady = () => {
    if (callbacks?.signal?.aborted) {
      throw new DOMException('Export cancelled', 'AbortError');
    }
    if (gl.getContext().isContextLost()) {
      throw new Error('WebGL context was lost during export');
    }
  };

  const reportProgress = (
    phase: ExportProgress['phase'],
    current: number,
    total: number,
    label: string,
  ) => {
    callbacks?.onProgress?.({ phase, current, total, label });
  };

  checkReady();
  reportProgress('preparing', 0, 1, 'Preparing export…');

  const { width, height } = resolveExportDimensions(
    doc.camera.frame,
    viewportCss,
    gl.getPixelRatio(),
    options.scale,
  );
  const vf = computeViewfinderRect(viewportCss, doc.camera.frame);
  const lineScale = height / Math.max(1, vf.height);

  const coarsePointer =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const isMobile =
    typeof navigator !== 'undefined' &&
    (detectDevice(gl.capabilities.maxTextureSize).isMobileUA || coarsePointer);

  const glCtx = gl.getContext();
  const maxRbParam = glCtx.getParameter(glCtx.MAX_RENDERBUFFER_SIZE);
  const maxRb =
    typeof maxRbParam === 'number' && maxRbParam > 0
      ? maxRbParam
      : gl.capabilities.maxTextureSize || 4096;
  const MAX_TILE_PX = Math.max(64, Math.min(isMobile ? 1024 : 1536, Math.floor(maxRb / 2)));

  const look = doc.look;
  const dof = doc.camera.dof;
  const pipeline = computeLookPipelineState(look, dof, doc.camera.projection, level);
  const needsTiling = width > MAX_TILE_PX || height > MAX_TILE_PX;
  const rawPad = pipeline.bloomActive ? 48 : pipeline.dofActive ? 24 : 32;
  const padPx = needsTiling ? Math.min(rawPad, Math.floor(MAX_TILE_PX / 4)) : 0;
  const tiles = computeTileGrid(width, height, MAX_TILE_PX, padPx);

  const exportCamera = createShotExportCamera(doc, width, height, viewportCss);
  const isOrtho = (exportCamera as THREE.OrthographicCamera).isOrthographicCamera;
  const baseOrthoHalfW = isOrtho ? (exportCamera as THREE.OrthographicCamera).right : 0;
  const baseOrthoHalfH = isOrtho ? (exportCamera as THREE.OrthographicCamera).top : 0;

  const objectDepths = computeObjectCameraDepths(scene, exportCamera);

  const needsColourId = options.mode !== 'image' && options.passes.includes('colour-id');
  let colourIdMap: Map<string, string> | undefined;
  let colourIdLegend: ColourIdLegendEntry[] | undefined;
  if (needsColourId) {
    const built = buildColourIdMap(doc);
    colourIdMap = built.map;
    colourIdLegend = built.legend;
  }

  const prevToneMapping = gl.toneMapping;
  const prevToneMappingExposure = gl.toneMappingExposure;
  const prevShadowAutoUpdate = gl.shadowMap.autoUpdate;
  const prevRenderTarget = gl.getRenderTarget();
  const prevClearColor = gl.getClearColor(new THREE.Color());
  const prevClearAlpha = gl.getClearAlpha();
  const prevAutoClear = gl.autoClear;
  const prevViewport = new THREE.Vector4();
  const prevScissor = new THREE.Vector4();
  const prevScissorTest = gl.getScissorTest();
  gl.getViewport(prevViewport);
  gl.getScissor(prevScissor);

  let cache: LookMaterialCache | null = null;

  /** Closures below outlive the nullable declaration, so narrow explicitly. */
  const getCache = (): LookMaterialCache => {
    if (!cache) throw new Error('Look material cache is unavailable');
    return cache;
  };
  const res: {
    tileRT: THREE.WebGLRenderTarget | null;
    hdrRT: THREE.WebGLRenderTarget | null;
    outputPass: OutputPass | null;
    normalDepthPass: NormalDepthPass | null;
    ssaoPass: SsaoPass | null;
    whiteTex: THREE.DataTexture | null;
    fsMaterial: THREE.ShaderMaterial | null;
    fsQuad: FullScreenQuad | null;
    composerBundle: {
      composer: EffectComposer;
      renderTarget: THREE.WebGLRenderTarget;
      renderPass: RenderPass;
      outputPass: OutputPass;
      dofPass: ShaderPass | null;
      styleEdgePass: ShaderPass | null;
      bloomPass: UnrealBloomPass | null;
      finishPass: ShaderPass | null;
      copyMaterial: THREE.ShaderMaterial;
      copyQuad: FullScreenQuad;
      lastW: number;
      lastH: number;
    } | null;
  } = {
    tileRT: null,
    hdrRT: null,
    outputPass: null,
    normalDepthPass: null,
    ssaoPass: null,
    whiteTex: null,
    fsMaterial: null,
    fsQuad: null,
    composerBundle: null,
  };

  const maxUnpaddedW = Math.max(...tiles.map((t) => t.width));
  const maxUnpaddedH = Math.max(...tiles.map((t) => t.height));
  const tileBuf = new Uint8Array(maxUnpaddedW * maxUnpaddedH * 4);

  const applyLookToneMapping = () => {
    if (isDiagnosticStyle(look.style)) {
      gl.toneMapping = THREE.NoToneMapping;
      gl.toneMappingExposure = 1;
    } else {
      gl.toneMapping = TONE_MAPPING_THREE[look.toneMapping];
      gl.toneMappingExposure = Math.pow(2, look.exposure);
    }
  };

  const ensureTileRT = (w: number, h: number): THREE.WebGLRenderTarget => {
    if (!res.tileRT) {
      res.tileRT = new THREE.WebGLRenderTarget(w, h, {
        type: THREE.UnsignedByteType,
        format: THREE.RGBAFormat,
        depthBuffer: true,
        stencilBuffer: true,
      });
    } else if (res.tileRT.width !== w || res.tileRT.height !== h) {
      res.tileRT.setSize(w, h);
    }
    return res.tileRT;
  };

  const ensureHdrRT = (w: number, h: number): THREE.WebGLRenderTarget => {
    if (!res.hdrRT) {
      res.hdrRT = new THREE.WebGLRenderTarget(w, h, {
        type: pickRenderTargetType(gl),
        format: THREE.RGBAFormat,
        depthBuffer: true,
        stencilBuffer: true,
      });
    } else if (res.hdrRT.width !== w || res.hdrRT.height !== h) {
      res.hdrRT.setSize(w, h);
    }
    if (!res.outputPass) {
      res.outputPass = new OutputPass();
    }
    return res.hdrRT;
  };

  const ensureNormalDepth = (w: number, h: number): NormalDepthPass => {
    if (!res.normalDepthPass) {
      res.normalDepthPass = new NormalDepthPass(w, h);
    } else {
      res.normalDepthPass.setSize(w, h);
    }
    return res.normalDepthPass;
  };

  const ensureSsao = (w: number, h: number, fullRes: boolean): SsaoPass => {
    if (!res.ssaoPass) {
      res.ssaoPass = new SsaoPass(w, h, fullRes);
    } else {
      res.ssaoPass.setSize(w, h, fullRes);
    }
    return res.ssaoPass;
  };

  const ensureStyleEdgeQuad = (): { material: THREE.ShaderMaterial; quad: FullScreenQuad; white: THREE.DataTexture } => {
    if (!res.whiteTex) {
      res.whiteTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
      res.whiteTex.needsUpdate = true;
    }
    if (!res.fsMaterial) {
      res.fsMaterial = new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.clone(StyleEdgeShader.uniforms),
        vertexShader: StyleEdgeShader.vertexShader,
        fragmentShader: StyleEdgeShader.fragmentShader,
        depthWrite: false,
        depthTest: false,
      });
    }
    if (!res.fsQuad) {
      res.fsQuad = new FullScreenQuad(res.fsMaterial);
    }
    return { material: res.fsMaterial, quad: res.fsQuad, white: res.whiteTex };
  };

  const ensureComposerBundle = (w: number, h: number, useAlphaMask: boolean) => {
    if (!res.composerBundle) {
      const renderTarget = new THREE.WebGLRenderTarget(w, h, {
        type: pickRenderTargetType(gl),
        format: THREE.RGBAFormat,
        samples: 0,
      });
      const composer = new EffectComposer(gl, renderTarget);
      composer.setPixelRatio(1);
      composer.setSize(w, h);

      const renderPass = new RenderPass(scene, exportCamera);
      const outPass = new OutputPass();

      const dofPass = pipeline.dofActive ? new ShaderPass(DofShader) : null;

      const styleEdgeActive =
        look.style === 'line-art' ||
        look.style === 'depth' ||
        (look.style === 'toon' && look.toonEdgeStrength > 0.001) ||
        pipeline.ssaoActive;
      const styleEdgePass = styleEdgeActive ? new ShaderPass(StyleEdgeShader) : null;

      const bloomPass = pipeline.bloomActive
        ? new UnrealBloomPass(
            new THREE.Vector2(Math.max(1, Math.floor(w / 2)), Math.max(1, Math.floor(h / 2))),
            look.post.bloom.strength,
            look.post.bloom.radius,
            look.post.bloom.threshold,
          )
        : null;

      const finishPass = pipeline.finishActive || useAlphaMask ? new ShaderPass(FinishShader) : null;

      const passes: Pass[] = [renderPass];
      if (styleEdgePass) passes.push(styleEdgePass);
      if (bloomPass) passes.push(bloomPass);
      if (dofPass) passes.push(dofPass);
      passes.push(outPass);
      if (finishPass) passes.push(finishPass);

      composer.passes = passes;
      for (const p of passes) p.setSize(w, h);

      const copyMaterial = new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.clone(CopyShader.uniforms),
        vertexShader: CopyShader.vertexShader,
        fragmentShader: CopyShader.fragmentShader,
        blending: THREE.NoBlending,
        depthTest: false,
        depthWrite: false,
      });
      const copyQuad = new FullScreenQuad(copyMaterial);

      res.composerBundle = {
        composer,
        renderTarget,
        renderPass,
        outputPass: outPass,
        dofPass,
        styleEdgePass,
        bloomPass,
        finishPass,
        copyMaterial,
        copyQuad,
        lastW: w,
        lastH: h,
      };
    } else if (res.composerBundle.lastW !== w || res.composerBundle.lastH !== h) {
      res.composerBundle.composer.setSize(w, h);
      res.composerBundle.lastW = w;
      res.composerBundle.lastH = h;
    }
    return res.composerBundle;
  };

  const renderBeautyDirect = (
    target: THREE.WebGLRenderTarget,
    tileW: number,
    tileH: number,
    overrideOpts: {
      hideBackdrops: boolean;
      isolateObjectId?: string | null;
      isolation?: 'occluded' | 'full';
    },
  ) => {
    const hdr = ensureHdrRT(tileW, tileH);
    const transparent = overrideOpts.hideBackdrops;
    const overrideBackground = transparent
      ? null
      : look.style === 'silhouette'
        ? new THREE.Color(look.silhouetteBgColor)
        : undefined;

    gl.setRenderTarget(hdr);
    gl.autoClear = true;
    gl.setClearColor(0x000000, transparent ? 0 : 1);
    gl.clear(true, true, true);

    withLookOverrides(
      scene,
      look,
      getCache(),
      {
        hideHelpers: true,
        hideBackdrops: transparent,
        isolateObjectId: overrideOpts.isolateObjectId,
        isolation: overrideOpts.isolation,
        overrideBackground,
      },
      () => {
        gl.render(scene, exportCamera);
      },
    );

    res.outputPass!.renderToScreen = false;
    res.outputPass!.render(gl, target, hdr, 0, false);
  };

  const renderBeautyComposer = (
    target: THREE.WebGLRenderTarget,
    tile: TileSpec,
    tileW: number,
    tileH: number,
    overrideOpts: {
      hideBackdrops: boolean;
      isolateObjectId?: string | null;
      isolation?: 'occluded' | 'full';
    },
  ) => {
    const transparent = overrideOpts.hideBackdrops;
    const needsAlphaMask = transparent && (pipeline.bloomActive || pipeline.dofActive);
    const bundle = ensureComposerBundle(tileW, tileH, needsAlphaMask);
    const tileInfo = makeTileInfo(tile, height);

    let ndPass: NormalDepthPass | null = null;
    if (pipeline.normalDepthActive || needsAlphaMask) {
      ndPass = ensureNormalDepth(tileW, tileH);
      ndPass.render(gl, scene, exportCamera, getCache(), look, {
        hideBackdrops: transparent,
        isolateObjectId: overrideOpts.isolateObjectId,
        isolation: overrideOpts.isolation,
      });
    }

    let aoTex: THREE.Texture | null = null;
    if (pipeline.ssaoActive && ndPass) {
      const ssao = ensureSsao(tileW, tileH, false);
      aoTex = ssao.render(gl, ndPass, exportCamera, look.post.ssao, tileInfo);
    }

    bundle.renderPass.camera = exportCamera;
    bundle.renderPass.enabled = !(look.style === 'line-art' || look.style === 'depth');

    if (bundle.dofPass) {
      if (pipeline.dofActive && ndPass) {
        bundle.dofPass.enabled = true;
        const u = bundle.dofPass.uniforms as Record<string, THREE.IUniform>;
        const fStop = THREE.MathUtils.clamp(dof.aperture, 1.4, 16);
        const persp = exportCamera as THREE.PerspectiveCamera;
        u.tDepth!.value = ndPass.depthTex;
        (u.uResolution!.value as THREE.Vector2).set(tileW, tileH);
        u.uCameraNear!.value = persp.near ?? 0.1;
        u.uCameraFar!.value = persp.far ?? 100.0;
        u.uIsOrtho!.value = isOrtho ? 1.0 : 0.0;
        u.uFocusDistance!.value = dof.focusDistance;
        u.uAperture!.value = Math.min(0.05, 0.045 / fStop);
        u.uRolloff!.value = THREE.MathUtils.clamp(dof.rolloff ?? 0.5, 0.0, 1.0);
        u.uMaxBlur!.value = 12.0 * (height / 720.0);
      } else {
        bundle.dofPass.enabled = false;
      }
    }

    if (bundle.styleEdgePass && ndPass) {
      let mode = 0;
      if (look.style === 'line-art') mode = 1;
      else if (look.style === 'toon' && look.toonEdgeStrength > 0.001) mode = 2;
      else if (look.style === 'depth') mode = 3;
      updateStyleEdgeUniformsForExport(
        bundle.styleEdgePass.uniforms as Record<string, THREE.IUniform>,
        look,
        exportCamera,
        ndPass,
        aoTex,
        pipeline.ssaoActive ? look.post.ssao.intensity : 0,
        tileW,
        tileH,
        mode,
        transparent,
        lineScale,
      );
    }

    if (bundle.bloomPass && pipeline.bloomActive) {
      bundle.bloomPass.strength = look.post.bloom.strength;
      bundle.bloomPass.radius = look.post.bloom.radius;
      bundle.bloomPass.threshold = look.post.bloom.threshold;
    }

    if (bundle.finishPass) {
      updateFinishUniformsForExport(
        bundle.finishPass.uniforms as Record<string, THREE.IUniform>,
        look,
        tileW,
        tileH,
        needsAlphaMask && ndPass ? ndPass.normalTex : null,
        needsAlphaMask,
        tileInfo,
      );
    }

    if (transparent) {
      gl.setClearColor(0x000000, 0);
      bundle.renderPass.clearColor = new THREE.Color(0, 0, 0);
      bundle.renderPass.clearAlpha = 0;
    }

    bundle.composer.renderToScreen = false;
    const overrideBackground = transparent
      ? null
      : look.style === 'silhouette'
        ? new THREE.Color(look.silhouetteBgColor)
        : undefined;

    withLookOverrides(
      scene,
      look,
      getCache(),
      {
        hideHelpers: true,
        hideBackdrops: transparent,
        isolateObjectId: overrideOpts.isolateObjectId,
        isolation: overrideOpts.isolation,
        overrideBackground,
      },
      () => {
        bundle.composer.render();
      },
    );

    bundle.copyMaterial.uniforms.tDiffuse!.value = bundle.composer.readBuffer.texture;
    gl.setRenderTarget(target);
    gl.autoClear = true;
    gl.setClearColor(0x000000, transparent ? 0 : 1);
    gl.clear(true, true, true);
    bundle.copyQuad.render(gl);
  };

  const renderTileTask = (task: LayerRenderTask, tile: TileSpec, rt: THREE.WebGLRenderTarget) => {
    const tileW = tile.paddedWidth;
    const tileH = tile.paddedHeight;
    applyTileCameraProjection(exportCamera, width, height, tile, baseOrthoHalfW, baseOrthoHalfH);

    if (task.kind === 'beauty' || task.kind === 'object') {
      applyLookToneMapping();
      const overrideOpts = {
        hideBackdrops: options.transparent || task.kind === 'object',
        isolateObjectId: task.kind === 'object' ? task.objectId : null,
        isolation: task.kind === 'object' ? options.isolation : undefined,
      };
      if (pipeline.postFboActive) {
        renderBeautyComposer(rt, tile, tileW, tileH, overrideOpts);
      } else {
        renderBeautyDirect(rt, tileW, tileH, overrideOpts);
      }
      return;
    }

    if (task.kind === 'backdrop') {
      applyLookToneMapping();
      withSubjectsHidden(scene, () => {
        if (pipeline.postFboActive) {
          renderBeautyComposer(rt, tile, tileW, tileH, { hideBackdrops: false });
        } else {
          renderBeautyDirect(rt, tileW, tileH, { hideBackdrops: false });
        }
      });
      return;
    }

    // Extra passes
    const transparent = options.transparent;
    const tileInfo = makeTileInfo(tile, height);
    const isolateObjectId = task.targetObjectId ?? null;
    const isIsolatedObject = isolateObjectId !== null;
    const isBackdropPass = Boolean(task.targetBackdrop);
    const isolation = isIsolatedObject ? options.isolation : undefined;
    const hideBackdrops = isIsolatedObject ? true : isBackdropPass ? false : transparent;

    switch (task.passId) {
      case 'line-art': {
        gl.toneMapping = THREE.NoToneMapping;
        gl.toneMappingExposure = 1;
        const ndPass = ensureNormalDepth(tileW, tileH);
        ndPass.render(gl, scene, exportCamera, getCache(), look, {
          hideBackdrops,
          isolateObjectId,
          isolation,
        });
        const { material, quad } = ensureStyleEdgeQuad();
        updateStyleEdgeUniformsForExport(
          material.uniforms,
          look,
          exportCamera,
          ndPass,
          null,
          0,
          tileW,
          tileH,
          1,
          true,
          lineScale,
        );
        gl.setRenderTarget(rt);
        gl.autoClear = true;
        gl.setClearColor(0x000000, 0);
        gl.clear(true, true, true);
        quad.render(gl);
        break;
      }
      case 'shadows': {
        gl.toneMapping = THREE.NoToneMapping;
        gl.toneMappingExposure = 1;
        const passTransparent = isIsolatedObject ? true : isBackdropPass ? false : transparent;
        gl.setRenderTarget(rt);
        gl.autoClear = true;
        gl.setClearColor(0xffffff, passTransparent ? 0 : 1);
        gl.clear(true, true, true);
        const runShadows = () => {
          withLookOverrides(
            scene,
            look,
            getCache(),
            {
              hideHelpers: true,
              hideBackdrops,
              exportPass: 'shadows',
              isolateObjectId,
              isolation,
              overrideBackground: passTransparent ? null : new THREE.Color(0xffffff),
            },
            () => {
              gl.render(scene, exportCamera);
            },
          );
        };
        if (isBackdropPass) {
          withSubjectsHidden(scene, runShadows);
        } else {
          runShadows();
        }
        break;
      }
      case 'ao': {
        gl.toneMapping = THREE.NoToneMapping;
        gl.toneMappingExposure = 1;
        const passTransparent = isIsolatedObject ? true : isBackdropPass ? false : false;
        const ndPass = ensureNormalDepth(tileW, tileH);
        ndPass.render(gl, scene, exportCamera, getCache(), look, {
          hideBackdrops,
          isolateObjectId,
          isolation,
          holdoutSubjects: isBackdropPass,
        });
        const ssao = ensureSsao(tileW, tileH, true);
        const aoSettings = {
          enabled: true,
          intensity: look.post.ssao.enabled ? look.post.ssao.intensity : 0.85,
          radius: look.post.ssao.enabled ? look.post.ssao.radius : 0.35,
        };
        const aoTex = ssao.render(gl, ndPass, exportCamera, aoSettings, tileInfo);
        const { material, quad, white } = ensureStyleEdgeQuad();
        updateStyleEdgeUniformsForExport(
          material.uniforms,
          look,
          exportCamera,
          ndPass,
          aoTex,
          aoSettings.intensity,
          tileW,
          tileH,
          0,
          passTransparent,
          lineScale,
          white,
        );
        gl.setRenderTarget(rt);
        gl.autoClear = true;
        gl.setClearColor(0xffffff, passTransparent ? 0 : 1);
        gl.clear(true, true, true);
        quad.render(gl);
        break;
      }
      case 'lighting': {
        applyLookToneMapping();
        const passTransparent = isIsolatedObject ? true : isBackdropPass ? false : transparent;
        const hdr = ensureHdrRT(tileW, tileH);
        gl.setRenderTarget(hdr);
        gl.autoClear = true;
        gl.setClearColor(0x000000, passTransparent ? 0 : 1);
        gl.clear(true, true, true);
        const runLighting = () => {
          withLookOverrides(
            scene,
            look,
            getCache(),
            {
              hideHelpers: true,
              hideBackdrops,
              exportPass: 'lighting',
              isolateObjectId,
              isolation,
              overrideBackground: passTransparent ? null : undefined,
            },
            () => {
              gl.render(scene, exportCamera);
            },
          );
        };
        if (isBackdropPass) {
          withSubjectsHidden(scene, runLighting);
        } else {
          runLighting();
        }
        res.outputPass!.renderToScreen = false;
        res.outputPass!.render(gl, rt, hdr, 0, false);
        break;
      }
      case 'depth': {
        gl.toneMapping = THREE.NoToneMapping;
        gl.toneMappingExposure = 1;
        const passTransparent = isIsolatedObject ? true : isBackdropPass ? false : transparent;
        const ndPass = ensureNormalDepth(tileW, tileH);
        if (isBackdropPass) {
          withSubjectsHidden(scene, () => {
            ndPass.render(gl, scene, exportCamera, getCache(), look, { hideBackdrops: false });
          });
        } else {
          ndPass.render(gl, scene, exportCamera, getCache(), look, {
            hideBackdrops,
            isolateObjectId,
            isolation,
          });
        }
        const { material, quad } = ensureStyleEdgeQuad();
        updateStyleEdgeUniformsForExport(
          material.uniforms,
          look,
          exportCamera,
          ndPass,
          null,
          0,
          tileW,
          tileH,
          3,
          passTransparent,
          lineScale,
        );
        gl.setRenderTarget(rt);
        gl.autoClear = true;
        gl.setClearColor(0x000000, passTransparent ? 0 : 1);
        gl.clear(true, true, true);
        quad.render(gl);
        break;
      }
      case 'normals': {
        gl.toneMapping = THREE.NoToneMapping;
        gl.toneMappingExposure = 1;
        const passTransparent = isIsolatedObject ? true : isBackdropPass ? false : transparent;
        gl.setRenderTarget(rt);
        gl.autoClear = true;
        gl.setClearColor(new THREE.Color(0.5, 0.5, 1.0), passTransparent ? 0 : 1);
        gl.clear(true, true, true);
        const runNormals = () => {
          withLookOverrides(
            scene,
            look,
            getCache(),
            {
              hideHelpers: true,
              hideBackdrops,
              forceNormalPass: true,
              isolateObjectId,
              isolation,
              overrideBackground: null,
            },
            () => {
              gl.render(scene, exportCamera);
            },
          );
        };
        if (isBackdropPass) {
          withSubjectsHidden(scene, runNormals);
        } else {
          runNormals();
        }
        break;
      }
      case 'colour-id': {
        gl.toneMapping = THREE.NoToneMapping;
        gl.toneMappingExposure = 1;
        const passTransparent = isIsolatedObject ? true : transparent;
        gl.setRenderTarget(rt);
        gl.autoClear = true;
        gl.setClearColor(passTransparent ? 0x000000 : 0x1a1a1a, passTransparent ? 0 : 1);
        gl.clear(true, true, true);
        withLookOverrides(
          scene,
          look,
          getCache(),
          {
            hideHelpers: true,
            hideBackdrops,
            exportPass: 'colour-id',
            colourIdMap,
            isolateObjectId,
            isolation,
            overrideBackground: passTransparent ? null : new THREE.Color('#1a1a1a'),
          },
          () => {
            gl.render(scene, exportCamera);
          },
        );
        break;
      }
    }
  };

  const renderTiledRgba = async (task: LayerRenderTask): Promise<Uint8Array> => {
    const dst = new Uint8Array(width * height * 4);
    for (let tIdx = 0; tIdx < tiles.length; tIdx += 1) {
      checkReady();
      const tile = tiles[tIdx]!;
      const rt = ensureTileRT(tile.paddedWidth, tile.paddedHeight);
      renderTileTask(task, tile, rt);

      gl.readRenderTargetPixels(rt, tile.padLeft, tile.padBottom, tile.width, tile.height, tileBuf);
      const rowBytes = tile.width * 4;
      for (let row = 0; row < tile.height; row += 1) {
        const srcOffset = row * rowBytes;
        const dstY = tile.y + (tile.height - 1 - row);
        const dstOffset = (dstY * width + tile.x) * 4;
        dst.set(tileBuf.subarray(srcOffset, srcOffset + rowBytes), dstOffset);
      }

      if (tiles.length > 1) {
        await yieldFrame();
      }
    }
    return dst;
  };

  try {
    cache = new LookMaterialCache();
    // Refresh shadow maps once upfront with full scene visible, then freeze for all layers.
    gl.shadowMap.autoUpdate = false;
    if (gl.shadowMap.enabled) {
      gl.shadowMap.needsUpdate = true;
      const warmupRT = ensureTileRT(1, 1);
      gl.setRenderTarget(warmupRT);
      withLookOverrides(scene, look, cache, { hideHelpers: true }, () => {
        gl.render(scene, exportCamera);
      });
    }

    if (options.mode === 'image') {
      reportProgress('rendering', 1, 1, 'Rendering image…');
      const rgba = await renderTiledRgba({ kind: 'beauty' });
      checkReady();
      reportProgress('encoding', 1, 1, `Encoding ${options.format.toUpperCase()}…`);
      const blob = await encodeRgbaToImageBlob(rgba, width, height, options.format, options.jpgQuality);
      reportProgress('done', 1, 1, 'Export complete');
      return {
        blob,
        filename: makeExportFilename(options.format, options.projectName),
        mimeType: options.format === 'jpg' ? 'image/jpeg' : 'image/png',
        width,
        height,
        layerCount: 1,
      };
    }

    const tree = buildExportLayerTree(doc, {
      transparent: options.transparent,
      passes: options.passes,
      objectDepths,
    });

    if (options.mode === 'psd') {
      const leaves = collectLeafNodes(tree);
      const layerData = new Map<string, TrimmedRgbaLayer>();

      for (let i = 0; i < leaves.length; i += 1) {
        checkReady();
        const leaf = leaves[i]!;
        reportProgress('rendering', i + 1, leaves.length, formatLeafProgressLabel(doc, leaf));
        let rgba: Uint8Array | null = await renderTiledRgba(taskForLeaf(leaf));
        const trimmed = trimRgbaToTightBounds(rgba, width, height);
        rgba = null;
        layerData.set(leaf.id, trimmed);
        await yieldFrame();
      }

      checkReady();
      reportProgress('encoding', leaves.length, leaves.length, 'Building PSD…');
      const blob = await buildPsdBlob({ width, height, tree, layerData });
      reportProgress('done', leaves.length, leaves.length, 'Export complete');
      return {
        blob,
        filename: makeExportFilename('psd', options.projectName),
        mimeType: 'image/vnd.adobe.photoshop',
        width,
        height,
        layerCount: leaves.length,
        ...(colourIdLegend ? { colourIdLegend } : {}),
      };
    }

    // options.mode === 'zip'
    const flat = flattenLayerTreeForZip(tree);
    const entries: Array<{ path: string; bytes: Uint8Array }> = [];

    for (let i = 0; i < flat.length; i += 1) {
      checkReady();
      const item = flat[i]!;
      reportProgress('rendering', i + 1, flat.length, formatLeafProgressLabel(doc, item.node));
      let rgba: Uint8Array | null = await renderTiledRgba(taskForLeaf(item.node));
      const bytes = await encodeRgbaToPngBytes(rgba, width, height);
      rgba = null;
      entries.push({ path: item.zipPath, bytes });
      await yieldFrame();
    }

    checkReady();
    reportProgress('packaging', flat.length, flat.length, 'Packaging ZIP…');
    const manifestJson = {
      version: 1,
      projectName: options.projectName ?? 'Untitled Scene',
      width,
      height,
      transparent: options.transparent,
      isolation: options.isolation,
      layers: flat.map((f) => ({
        path: f.zipPath,
        id: f.node.id,
        name: f.node.name,
        kind: f.node.kind,
      })),
      ...(colourIdLegend ? { colourIdLegend } : {}),
    };
    const blob = await buildExportZipBlob({ entries, manifestJson });
    reportProgress('done', flat.length, flat.length, 'Export complete');
    return {
      blob,
      filename: makeExportFilename('zip', options.projectName),
      mimeType: 'application/zip',
      width,
      height,
      layerCount: flat.length,
      ...(colourIdLegend ? { colourIdLegend } : {}),
    };
  } finally {
    if (res.composerBundle) {
      const b = res.composerBundle;
      b.dofPass?.dispose();
      b.styleEdgePass?.dispose();
      b.bloomPass?.dispose();
      b.finishPass?.dispose();
      b.renderPass.dispose();
      b.outputPass.dispose();
      b.composer.dispose();
      b.renderTarget.dispose();
      b.copyQuad.dispose();
      b.copyMaterial.dispose();
    }
    res.fsQuad?.dispose();
    res.fsMaterial?.dispose();
    res.whiteTex?.dispose();
    res.ssaoPass?.dispose();
    res.normalDepthPass?.dispose();
    res.outputPass?.dispose();
    res.hdrRT?.dispose();
    res.tileRT?.dispose();
    cache?.dispose();

    gl.toneMapping = prevToneMapping;
    gl.toneMappingExposure = prevToneMappingExposure;
    gl.shadowMap.autoUpdate = prevShadowAutoUpdate;
    gl.setRenderTarget(prevRenderTarget);
    gl.setClearColor(prevClearColor, prevClearAlpha);
    gl.autoClear = prevAutoClear;
    gl.setViewport(prevViewport);
    gl.setScissor(prevScissor);
    gl.setScissorTest(prevScissorTest);
  }
}
