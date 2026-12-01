import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { useScene } from '../store/sceneStore';

interface ComposerBundle {
  composer: EffectComposer;
  renderTarget: THREE.WebGLRenderTarget;
  renderPass: RenderPass;
  bokehPass: BokehPass;
  outputPass: OutputPass;
}

/**
 * Post-processing depth-of-field pass for perspective shots.
 * Mounted conditionally by `Viewport.tsx` when `dof.enabled && projection === 'perspective' && DOF_ALLOWED[level]`.
 * Priority-1 `useFrame` takes over R3F's default render while mounted; unmounting resumes direct rendering.
 */
export function DofComposer() {
  const { gl, scene, camera, size } = useThree();
  const bundleRef = useRef<ComposerBundle | null>(null);
  const lastSizeRef = useRef({ width: 0, height: 0, dpr: 0 });

  useEffect(() => {
    const dofDpr = Math.min(gl.getPixelRatio(), 1);
    const w = Math.max(1, Math.floor(size.width * dofDpr));
    const h = Math.max(1, Math.floor(size.height * dofDpr));

    const renderTarget = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      samples: 0,
    });

    const composer = new EffectComposer(gl, renderTarget);
    composer.setPixelRatio(dofDpr);
    composer.setSize(size.width, size.height);

    const renderPass = new RenderPass(scene, camera);
    const dof = useScene.getState().doc.camera.dof;
    const bokehPass = new BokehPass(scene, camera, {
      focus: dof.focusDistance,
      aperture: 0.008 / THREE.MathUtils.clamp(dof.aperture, 1.4, 16),
      maxblur: 0.012,
    });
    const outputPass = new OutputPass();

    composer.addPass(renderPass);
    composer.addPass(bokehPass);
    composer.addPass(outputPass);

    bundleRef.current = { composer, renderTarget, renderPass, bokehPass, outputPass };
    lastSizeRef.current = { width: size.width, height: size.height, dpr: dofDpr };

    return () => {
      bundleRef.current = null;
      renderPass.dispose();
      bokehPass.dispose();
      outputPass.dispose();
      composer.dispose();
      renderTarget.dispose();
    };
    // Recreate only when renderer or scene changes; size/camera/uniforms are synced below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl, scene]);

  useEffect(() => {
    const bundle = bundleRef.current;
    if (!bundle) return;
    const dofDpr = Math.min(gl.getPixelRatio(), 1);
    bundle.composer.setPixelRatio(dofDpr);
    bundle.composer.setSize(size.width, size.height);
    lastSizeRef.current = { width: size.width, height: size.height, dpr: dofDpr };
  }, [gl, size.width, size.height]);

  useFrame((_, _dt) => {
    const bundle = bundleRef.current;
    if (!bundle) return;

    const dofDpr = Math.min(gl.getPixelRatio(), 1);
    const last = lastSizeRef.current;
    if (last.width !== size.width || last.height !== size.height || last.dpr !== dofDpr) {
      bundle.composer.setPixelRatio(dofDpr);
      bundle.composer.setSize(size.width, size.height);
      lastSizeRef.current = { width: size.width, height: size.height, dpr: dofDpr };
    }

    bundle.renderPass.camera = camera;
    bundle.bokehPass.camera = camera;

    const dof = useScene.getState().doc.camera.dof;
    const uniforms = bundle.bokehPass.uniforms as Record<string, THREE.IUniform>;
    if (uniforms.focus) uniforms.focus.value = dof.focusDistance;
    if (uniforms.aperture) {
      uniforms.aperture.value = 0.008 / THREE.MathUtils.clamp(dof.aperture, 1.4, 16);
    }
    if (uniforms.maxblur) uniforms.maxblur.value = 0.012;
    if (uniforms.aspect) uniforms.aspect.value = size.width / Math.max(1, size.height);

    const persp = camera as THREE.PerspectiveCamera;
    if (uniforms.nearClip && typeof persp.near === 'number') uniforms.nearClip.value = persp.near;
    if (uniforms.farClip && typeof persp.far === 'number') uniforms.farClip.value = persp.far;

    bundle.composer.render();
  }, 1);

  return null;
}
