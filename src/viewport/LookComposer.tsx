import { useCallback, useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { FullScreenQuad, type Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { CopyShader } from 'three/examples/jsm/shaders/CopyShader.js';
import type { CameraProjection, DofState, LookState } from '../doc/types';
import {
  isDiagnosticStyle,
  isFinishPassActive,
  needsComposer,
  needsNormalDepthBuffer,
  needsPostFbo,
} from '../look/presets';
import {
  BLOOM_ALLOWED,
  COMPOSER_DPR_CAP,
  DOF_ALLOWED,
  LINE_ART_DPR_CAP,
  SSAO_ALLOWED,
  useQuality,
  type Level,
} from '../platform/quality';
import { useScene } from '../store/sceneStore';
import { LookMaterialCache, TONE_MAPPING_THREE, withLookOverrides } from './lookMaterials';
import {
  FinishShader,
  NormalDepthPass,
  SsaoPass,
  StyleEdgeShader,
  pickRenderTargetType,
} from './lookShaders';
import type { LookPipelineState } from './viewportBridge';

export interface LookRenderOptions {
  targetRT?: THREE.WebGLRenderTarget | null;
  hideHelpers?: boolean;
  transparent?: boolean;
}

export type LookRenderHook = (opts?: LookRenderOptions) => void;

/** Computes the exact Look pipeline flags for the current look, camera, and quality level. */
export function computeLookPipelineState(
  look: LookState,
  dof: DofState,
  projection: CameraProjection,
  level: Level,
): LookPipelineState {
  const composerActive = needsComposer(look, dof, projection, level);
  const postFboActive = composerActive && needsPostFbo(look, dof, projection, level);
  const diagnostic = isDiagnosticStyle(look.style);
  const normalDepthActive = postFboActive && needsNormalDepthBuffer(look, level);
  const ssaoActive = postFboActive && look.post.ssao.enabled && SSAO_ALLOWED[level] && !diagnostic;
  const bloomActive = postFboActive && look.post.bloom.enabled && BLOOM_ALLOWED[level] && !diagnostic;
  const dofActive = postFboActive && dof.enabled && projection === 'perspective' && DOF_ALLOWED[level] && !diagnostic;
  const finishActive = postFboActive && isFinishPassActive(look);

  return {
    composerActive,
    postFboActive,
    normalDepthActive,
    ssaoActive,
    bloomActive,
    dofActive,
    finishActive,
  };
}

/**
 * Keeps `gl.toneMapping` and `gl.toneMappingExposure` synchronized with `doc.look` even when
 * `LookComposer` is unmounted (default Studio Clean look).
 */
export function ToneMappingSync() {
  const gl = useThree((s) => s.gl);
  const toneMapping = useScene((s) => s.doc.look.toneMapping);
  const exposure = useScene((s) => s.doc.look.exposure);
  const style = useScene((s) => s.doc.look.style);

  useEffect(() => {
    if (isDiagnosticStyle(style)) {
      gl.toneMapping = THREE.NoToneMapping;
      gl.toneMappingExposure = 1;
    } else {
      gl.toneMapping = TONE_MAPPING_THREE[toneMapping];
      gl.toneMappingExposure = Math.pow(2, exposure);
    }
  }, [gl, toneMapping, exposure, style]);

  return null;
}

/**
 * Direct-render path (zero EffectComposer FBOs) for `clay`, `silhouette`, `normals` without post,
 * and for offscreen PNG export when `composerActive` is false.
 */
export function renderDirectLookFrame(
  gl: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  look: LookState,
  cache: LookMaterialCache,
  opts?: LookRenderOptions,
): void {
  const targetRT = opts?.targetRT ?? null;
  const transparent = Boolean(opts?.transparent);
  const hideHelpers = Boolean(opts?.hideHelpers);
  const overrideBackground = transparent
    ? null
    : look.style === 'silhouette'
      ? new THREE.Color(look.silhouetteBgColor)
      : undefined;

  const prevTarget = gl.getRenderTarget();
  const prevClearColor = gl.getClearColor(new THREE.Color());
  const prevClearAlpha = gl.getClearAlpha();
  const prevAutoClear = gl.autoClear;

  if (!targetRT) {
    try {
      if (transparent) {
        gl.setClearColor(0x000000, 0);
        gl.clear(true, true, true);
      }
      withLookOverrides(
        scene,
        look,
        cache,
        {
          hideHelpers,
          hideBackdrops: transparent,
          overrideBackground,
        },
        () => {
          gl.render(scene, camera);
        },
      );
    } finally {
      gl.setClearColor(prevClearColor, prevClearAlpha);
      gl.autoClear = prevAutoClear;
    }
    return;
  }

  const hdrRT = new THREE.WebGLRenderTarget(targetRT.width, targetRT.height, {
    type: pickRenderTargetType(gl),
    format: THREE.RGBAFormat,
    depthBuffer: true,
    stencilBuffer: true,
  });
  const outputPass = new OutputPass();

  try {
    gl.setRenderTarget(hdrRT);
    gl.autoClear = true;
    gl.setClearColor(0x000000, transparent ? 0 : 1);
    gl.clear(true, true, true);

    withLookOverrides(
      scene,
      look,
      cache,
      {
        hideHelpers,
        hideBackdrops: transparent,
        overrideBackground,
      },
      () => {
        gl.render(scene, camera);
      },
    );

    outputPass.renderToScreen = false;
    outputPass.render(gl, targetRT, hdrRT, 0, false);
  } finally {
    outputPass.dispose();
    hdrRT.dispose();
    gl.setRenderTarget(prevTarget);
    gl.setClearColor(prevClearColor, prevClearAlpha);
    gl.autoClear = prevAutoClear;
  }
}

interface ComposerBundle {
  composer: EffectComposer;
  renderTarget: THREE.WebGLRenderTarget;
  renderPass: RenderPass;
  outputPass: OutputPass;
  normalDepthPass: NormalDepthPass | null;
  ssaoPass: SsaoPass | null;
  bokehPass: BokehPass | null;
  styleEdgePass: ShaderPass | null;
  bloomPass: UnrealBloomPass | null;
  finishPass: ShaderPass | null;
  copyMaterial: THREE.ShaderMaterial;
  copyQuad: FullScreenQuad;
  lastWidth: number;
  lastHeight: number;
  lastDpr: number;
}

function disposeComposerBundle(bundle: ComposerBundle): void {
  bundle.normalDepthPass?.dispose();
  bundle.ssaoPass?.dispose();
  bundle.bokehPass?.dispose();
  bundle.styleEdgePass?.dispose();
  bundle.bloomPass?.dispose();
  bundle.finishPass?.dispose();
  bundle.renderPass.dispose();
  bundle.outputPass.dispose();
  bundle.composer.dispose();
  bundle.renderTarget.dispose();
  bundle.copyQuad.dispose();
  bundle.copyMaterial.dispose();
}

function updateBokehUniforms(
  bokehPass: BokehPass,
  camera: THREE.Camera,
  dof: DofState,
  width: number,
  height: number,
): void {
  bokehPass.camera = camera;
  const uniforms = bokehPass.uniforms as Record<string, THREE.IUniform>;
  if (uniforms.focus) uniforms.focus.value = dof.focusDistance;
  if (uniforms.aperture) {
    uniforms.aperture.value = 0.008 / THREE.MathUtils.clamp(dof.aperture, 1.4, 16);
  }
  if (uniforms.maxblur) uniforms.maxblur.value = 0.012;
  if (uniforms.aspect) uniforms.aspect.value = width / Math.max(1, height);

  const persp = camera as THREE.PerspectiveCamera;
  if (uniforms.nearClip && typeof persp.near === 'number') uniforms.nearClip.value = persp.near;
  if (uniforms.farClip && typeof persp.far === 'number') uniforms.farClip.value = persp.far;
}

function updateStyleEdgeUniforms(
  styleEdgePass: ShaderPass,
  look: LookState,
  camera: THREE.Camera,
  normalDepth: NormalDepthPass,
  aoTex: THREE.Texture | null,
  ssaoActive: boolean,
  pixelW: number,
  pixelH: number,
  transparent: boolean,
): void {
  const u = styleEdgePass.uniforms as Record<string, THREE.IUniform>;
  const isOrtho = (camera as THREE.OrthographicCamera).isOrthographicCamera ? 1.0 : 0.0;
  const near = (camera as THREE.PerspectiveCamera).near ?? 0.1;
  const far = (camera as THREE.PerspectiveCamera).far ?? 100.0;

  let mode = 0;
  if (look.style === 'line-art') mode = 1;
  else if (look.style === 'toon' && look.toonEdgeStrength > 0.001) mode = 2;
  else if (look.style === 'depth') mode = 3;

  u.tNormal!.value = normalDepth.normalTex;
  u.tDepth!.value = normalDepth.depthTex;
  u.tAo!.value = aoTex;
  (u.uResolution!.value as THREE.Vector2).set(pixelW, pixelH);
  u.uCameraNear!.value = near;
  u.uCameraFar!.value = far;
  u.uIsOrtho!.value = isOrtho;
  u.uMode!.value = mode;
  u.uThickness!.value = look.lineArt.thickness;
  u.uSensitivity!.value = look.lineArt.sensitivity;
  (u.uInkColor!.value as THREE.Color).set(look.lineArt.inkColor);
  (u.uPaperColor!.value as THREE.Color).set(look.lineArt.paperColor);
  u.uEdgeStrength!.value = look.toonEdgeStrength;
  u.uAoIntensity!.value = ssaoActive ? look.post.ssao.intensity : 0.0;
  u.uDepthNear!.value = look.depthNear;
  u.uDepthFar!.value = look.depthFar;
  u.uTransparent!.value = transparent ? 1.0 : 0.0;
}

function updateFinishUniforms(
  finishPass: ShaderPass,
  look: LookState,
  pixelW: number,
  pixelH: number,
  maskTex: THREE.Texture | null,
  useAlphaMask: boolean,
): void {
  const u = finishPass.uniforms as Record<string, THREE.IUniform>;
  (u.uResolution!.value as THREE.Vector2).set(pixelW, pixelH);
  u.uSharpen!.value = look.post.sharpen;
  u.uChromaticAberration!.value = look.post.chromaticAberration;
  u.uTemperature!.value = look.grade.temperature;
  u.uTint!.value = look.grade.tint;
  u.uSaturation!.value = look.grade.saturation;
  u.uContrast!.value = look.grade.contrast;
  u.uLift!.value = look.grade.lift;
  u.uGain!.value = look.grade.gain;
  u.uVignette!.value = look.post.vignette;
  u.uGrain!.value = look.post.grain;
  u.uTime!.value = typeof performance !== 'undefined' ? (performance.now() * 0.001) % 1000 : 0;
  u.tMask!.value = maskTex;
  u.uUseAlphaMask!.value = useAlphaMask ? 1.0 : 0.0;
}

/**
 * Synchronous frame runner for both live `useFrame` and offscreen PNG/thumbnail/pixel-count
 * captures through the exact active Look pipeline.
 */
export function renderLookFrame(
  gl: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  size: { width: number; height: number },
  level: Level,
  cache: LookMaterialCache,
  bundle: ComposerBundle | null,
  opts?: LookRenderOptions,
): void {
  const doc = useScene.getState().doc;
  const look = doc.look;
  const dof = doc.camera.dof;
  const pipeline = computeLookPipelineState(look, dof, doc.camera.projection, level);

  if (!pipeline.postFboActive || !bundle) {
    renderDirectLookFrame(gl, scene, camera, look, cache, opts);
    return;
  }

  const targetRT = opts?.targetRT ?? null;
  const transparent = Boolean(opts?.transparent);
  const hideHelpers = Boolean(opts?.hideHelpers);

  const savedWidth = bundle.lastWidth;
  const savedHeight = bundle.lastHeight;
  const savedDpr = bundle.lastDpr;

  const dprCap = look.style === 'line-art' ? LINE_ART_DPR_CAP[level] : COMPOSER_DPR_CAP[level];
  const liveDpr = Math.min(gl.getPixelRatio(), dprCap);

  const targetCssW = targetRT ? targetRT.width : size.width;
  const targetCssH = targetRT ? targetRT.height : size.height;
  const targetDpr = targetRT ? 1 : liveDpr;
  const pixelW = Math.max(1, Math.floor(targetCssW * targetDpr));
  const pixelH = Math.max(1, Math.floor(targetCssH * targetDpr));

  const sizeChanged =
    bundle.lastWidth !== targetCssW ||
    bundle.lastHeight !== targetCssH ||
    bundle.lastDpr !== targetDpr;

  if (sizeChanged) {
    bundle.composer.setPixelRatio(targetDpr);
    bundle.composer.setSize(targetCssW, targetCssH);
    bundle.lastWidth = targetCssW;
    bundle.lastHeight = targetCssH;
    bundle.lastDpr = targetDpr;
  }

  const needsAlphaMask = transparent && (pipeline.bloomActive || pipeline.dofActive);
  let ephemeralNormalDepth: NormalDepthPass | null = null;
  let ephemeralFinish: ShaderPass | null = null;
  let appendedEphemeralFinish = false;

  const activeNormalDepth =
    bundle.normalDepthPass ??
    (needsAlphaMask ? (ephemeralNormalDepth = new NormalDepthPass(pixelW, pixelH)) : null);

  const activeFinish =
    bundle.finishPass ??
    (needsAlphaMask ? (ephemeralFinish = new ShaderPass(FinishShader)) : null);

  if (ephemeralFinish) {
    bundle.composer.passes.push(ephemeralFinish);
    appendedEphemeralFinish = true;
  }

  const prevTarget = gl.getRenderTarget();
  const prevClearColor = gl.getClearColor(new THREE.Color());
  const prevClearAlpha = gl.getClearAlpha();
  const prevAutoClear = gl.autoClear;
  const prevRenderPassClearColor = bundle.renderPass.clearColor;
  const prevRenderPassClearAlpha = bundle.renderPass.clearAlpha;
  const prevRenderToScreen = bundle.composer.renderToScreen;

  try {
    if (activeNormalDepth) {
      activeNormalDepth.setSize(pixelW, pixelH);
      activeNormalDepth.render(gl, scene, camera, cache, look, { hideBackdrops: transparent });
    }

    let aoTex: THREE.Texture | null = null;
    if (pipeline.ssaoActive && bundle.ssaoPass && activeNormalDepth) {
      bundle.ssaoPass.setSize(pixelW, pixelH);
      aoTex = bundle.ssaoPass.render(gl, activeNormalDepth, camera, look.post.ssao);
    }

    bundle.renderPass.camera = camera;
    bundle.renderPass.enabled = !(look.style === 'line-art' || look.style === 'depth');

    if (bundle.bokehPass && pipeline.dofActive) {
      updateBokehUniforms(bundle.bokehPass, camera, dof, targetCssW, targetCssH);
    }

    if (bundle.styleEdgePass && activeNormalDepth) {
      updateStyleEdgeUniforms(
        bundle.styleEdgePass,
        look,
        camera,
        activeNormalDepth,
        aoTex,
        pipeline.ssaoActive,
        pixelW,
        pixelH,
        transparent,
      );
    }

    if (bundle.bloomPass && pipeline.bloomActive) {
      bundle.bloomPass.strength = look.post.bloom.strength;
      bundle.bloomPass.radius = look.post.bloom.radius;
      bundle.bloomPass.threshold = look.post.bloom.threshold;
    }

    if (activeFinish) {
      updateFinishUniforms(
        activeFinish,
        look,
        pixelW,
        pixelH,
        needsAlphaMask && activeNormalDepth ? activeNormalDepth.normalTex : null,
        needsAlphaMask,
      );
    }

    if (transparent) {
      gl.setClearColor(0x000000, 0);
      bundle.renderPass.clearColor = new THREE.Color(0, 0, 0);
      bundle.renderPass.clearAlpha = 0;
    }

    bundle.composer.renderToScreen = targetRT === null;

    const overrideBackground = transparent
      ? null
      : look.style === 'silhouette'
        ? new THREE.Color(look.silhouetteBgColor)
        : undefined;

    withLookOverrides(
      scene,
      look,
      cache,
      {
        hideHelpers,
        hideBackdrops: transparent,
        overrideBackground,
      },
      () => {
        bundle.composer.render();
      },
    );

    if (targetRT) {
      bundle.copyMaterial.uniforms.tDiffuse!.value = bundle.composer.readBuffer.texture;
      gl.setRenderTarget(targetRT);
      gl.autoClear = true;
      gl.setClearColor(0x000000, transparent ? 0 : 1);
      gl.clear(true, true, true);
      bundle.copyQuad.render(gl);
    }
  } finally {
    bundle.renderPass.clearColor = prevRenderPassClearColor;
    bundle.renderPass.clearAlpha = prevRenderPassClearAlpha;
    bundle.composer.renderToScreen = prevRenderToScreen;

    if (appendedEphemeralFinish && ephemeralFinish) {
      const idx = bundle.composer.passes.indexOf(ephemeralFinish);
      if (idx !== -1) bundle.composer.passes.splice(idx, 1);
    }
    ephemeralFinish?.dispose();
    ephemeralNormalDepth?.dispose();

    if (targetRT && sizeChanged) {
      bundle.composer.setPixelRatio(savedDpr);
      bundle.composer.setSize(savedWidth, savedHeight);
      bundle.lastWidth = savedWidth;
      bundle.lastHeight = savedHeight;
      bundle.lastDpr = savedDpr;
      const restoreW = Math.max(1, Math.floor(savedWidth * savedDpr));
      const restoreH = Math.max(1, Math.floor(savedHeight * savedDpr));
      bundle.normalDepthPass?.setSize(restoreW, restoreH);
      bundle.ssaoPass?.setSize(restoreW, restoreH);
    }

    gl.setRenderTarget(prevTarget);
    gl.setClearColor(prevClearColor, prevClearAlpha);
    gl.autoClear = prevAutoClear;
  }
}

export interface LookComposerProps {
  onRegisterRenderHook?: (hook: LookRenderHook | null) => void;
}

/**
 * Unified Look & post-processing pipeline.
 * Mounted conditionally by `Viewport.tsx` ONLY when `needsComposer(look, dof, projection, level)` is true.
 * Uses direct rendering (zero FBOs) for `clay`/`silhouette`/`normals` without post, or a lazy
 * `EffectComposer` chain when any FBO-based pass is active.
 */
export function LookComposer({ onRegisterRenderHook }: LookComposerProps) {
  const { gl, scene, camera, size } = useThree();
  const level = useQuality((s) => s.level);

  const look = useScene((s) => s.doc.look);
  const dof = useScene((s) => s.doc.camera.dof);
  const projection = useScene((s) => s.doc.camera.projection);

  const pipeline = computeLookPipelineState(look, dof, projection, level);
  const { postFboActive, normalDepthActive, ssaoActive, dofActive, bloomActive, finishActive } = pipeline;
  const styleEdgeActive =
    postFboActive &&
    (look.style === 'line-art' ||
      look.style === 'depth' ||
      (look.style === 'toon' && look.toonEdgeStrength > 0.001) ||
      ssaoActive);

  const cacheRef = useRef<LookMaterialCache | null>(null);
  if (!cacheRef.current) {
    cacheRef.current = new LookMaterialCache();
  }
  useEffect(() => {
    const cache = cacheRef.current!;
    return () => {
      cache.dispose();
      cacheRef.current = null;
    };
  }, []);

  const bundleRef = useRef<ComposerBundle | null>(null);

  // Allocate or dispose the EffectComposer bundle when `postFboActive` toggles or `gl`/`scene` changes.
  useEffect(() => {
    if (!postFboActive) {
      if (bundleRef.current) {
        disposeComposerBundle(bundleRef.current);
        bundleRef.current = null;
      }
      return;
    }

    const curLook = useScene.getState().doc.look;
    const dprCap = curLook.style === 'line-art' ? LINE_ART_DPR_CAP[level] : COMPOSER_DPR_CAP[level];
    const dpr = Math.min(gl.getPixelRatio(), dprCap);
    const w = Math.max(1, Math.floor(size.width * dpr));
    const h = Math.max(1, Math.floor(size.height * dpr));

    const renderTarget = new THREE.WebGLRenderTarget(w, h, {
      type: pickRenderTargetType(gl),
      format: THREE.RGBAFormat,
      samples: 0,
    });
    const composer = new EffectComposer(gl, renderTarget);
    composer.setPixelRatio(dpr);
    composer.setSize(size.width, size.height);

    const renderPass = new RenderPass(scene, camera);
    const outputPass = new OutputPass();
    composer.addPass(renderPass);
    composer.addPass(outputPass);

    const copyMaterial = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(CopyShader.uniforms),
      vertexShader: CopyShader.vertexShader,
      fragmentShader: CopyShader.fragmentShader,
      blending: THREE.NoBlending,
      depthTest: false,
      depthWrite: false,
    });
    const copyQuad = new FullScreenQuad(copyMaterial);

    const bundle: ComposerBundle = {
      composer,
      renderTarget,
      renderPass,
      outputPass,
      normalDepthPass: null,
      ssaoPass: null,
      bokehPass: null,
      styleEdgePass: null,
      bloomPass: null,
      finishPass: null,
      copyMaterial,
      copyQuad,
      lastWidth: size.width,
      lastHeight: size.height,
      lastDpr: dpr,
    };
    bundleRef.current = bundle;

    return () => {
      bundleRef.current = null;
      disposeComposerBundle(bundle);
    };
    // Size/camera/sub-passes are synced in dedicated effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl, scene, postFboActive]);

  // Lazy sub-pass allocation & immediate disposal when toggled off.
  useEffect(() => {
    const bundle = bundleRef.current;
    if (!bundle || !postFboActive) return;

    const pixelW = Math.max(1, Math.floor(bundle.lastWidth * bundle.lastDpr));
    const pixelH = Math.max(1, Math.floor(bundle.lastHeight * bundle.lastDpr));

    if (normalDepthActive && !bundle.normalDepthPass) {
      bundle.normalDepthPass = new NormalDepthPass(pixelW, pixelH);
    } else if (!normalDepthActive && bundle.normalDepthPass) {
      bundle.normalDepthPass.dispose();
      bundle.normalDepthPass = null;
    }

    if (ssaoActive && !bundle.ssaoPass) {
      bundle.ssaoPass = new SsaoPass(pixelW, pixelH);
    } else if (!ssaoActive && bundle.ssaoPass) {
      bundle.ssaoPass.dispose();
      bundle.ssaoPass = null;
    }

    if (dofActive && !bundle.bokehPass) {
      const curDof = useScene.getState().doc.camera.dof;
      bundle.bokehPass = new BokehPass(scene, camera, {
        focus: curDof.focusDistance,
        aperture: 0.008 / THREE.MathUtils.clamp(curDof.aperture, 1.4, 16),
        maxblur: 0.012,
      });
    } else if (!dofActive && bundle.bokehPass) {
      bundle.bokehPass.dispose();
      bundle.bokehPass = null;
    }

    if (styleEdgeActive && !bundle.styleEdgePass) {
      bundle.styleEdgePass = new ShaderPass(StyleEdgeShader);
    } else if (!styleEdgeActive && bundle.styleEdgePass) {
      bundle.styleEdgePass.dispose();
      bundle.styleEdgePass = null;
    }

    if (bloomActive && !bundle.bloomPass) {
      const curBloom = useScene.getState().doc.look.post.bloom;
      bundle.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, Math.floor(pixelW / 2)), Math.max(1, Math.floor(pixelH / 2))),
        curBloom.strength,
        curBloom.radius,
        curBloom.threshold,
      );
    } else if (!bloomActive && bundle.bloomPass) {
      bundle.bloomPass.dispose();
      bundle.bloomPass = null;
    }

    if (finishActive && !bundle.finishPass) {
      bundle.finishPass = new ShaderPass(FinishShader);
    } else if (!finishActive && bundle.finishPass) {
      bundle.finishPass.dispose();
      bundle.finishPass = null;
    }

    const passes: Pass[] = [bundle.renderPass];
    if (bundle.bokehPass) passes.push(bundle.bokehPass);
    if (bundle.styleEdgePass) passes.push(bundle.styleEdgePass);
    if (bundle.bloomPass) passes.push(bundle.bloomPass);
    passes.push(bundle.outputPass);
    if (bundle.finishPass) passes.push(bundle.finishPass);

    bundle.composer.passes = passes;
    for (const p of passes) {
      p.setSize(pixelW, pixelH);
    }
  }, [
    postFboActive,
    normalDepthActive,
    ssaoActive,
    dofActive,
    styleEdgeActive,
    bloomActive,
    finishActive,
    scene,
    camera,
  ]);

  // Keep composer size synced with viewport size & style-specific DPR cap.
  useEffect(() => {
    const bundle = bundleRef.current;
    if (!bundle) return;
    const dprCap = look.style === 'line-art' ? LINE_ART_DPR_CAP[level] : COMPOSER_DPR_CAP[level];
    const dpr = Math.min(gl.getPixelRatio(), dprCap);
    bundle.composer.setPixelRatio(dpr);
    bundle.composer.setSize(size.width, size.height);
    bundle.lastWidth = size.width;
    bundle.lastHeight = size.height;
    bundle.lastDpr = dpr;
    const pixelW = Math.max(1, Math.floor(size.width * dpr));
    const pixelH = Math.max(1, Math.floor(size.height * dpr));
    bundle.normalDepthPass?.setSize(pixelW, pixelH);
    bundle.ssaoPass?.setSize(pixelW, pixelH);
  }, [gl, size.width, size.height, level, look.style]);

  const renderNow = useCallback<LookRenderHook>(
    (opts) => {
      const cache = cacheRef.current;
      if (!cache) return;
      renderLookFrame(gl, scene, camera, size, level, cache, bundleRef.current, opts);
    },
    [gl, scene, camera, size, level],
  );

  useEffect(() => {
    onRegisterRenderHook?.(renderNow);
    return () => {
      onRegisterRenderHook?.(null);
    };
  }, [onRegisterRenderHook, renderNow]);

  useFrame((_, _dt) => {
    renderNow();
  }, 1);

  return null;
}
