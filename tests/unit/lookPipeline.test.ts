import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { createDefaultLook } from '../../src/doc/defaults';
import { TONE_MAPPING_MODES } from '../../src/doc/types';
import {
  LookMaterialCache,
  TONE_MAPPING_THREE,
  getObjectLookRole,
  withLookOverrides,
} from '../../src/viewport/lookMaterials';
import {
  DofShader,
  FinishShader,
  StyleEdgeShader,
  pickRenderTargetType,
} from '../../src/viewport/lookShaders';

describe('TONE_MAPPING_THREE', () => {
  it('covers all 4 ToneMappingModes', () => {
    expect(Object.keys(TONE_MAPPING_THREE).sort()).toEqual([...TONE_MAPPING_MODES].sort());
    expect(TONE_MAPPING_THREE.aces).toBe(THREE.ACESFilmicToneMapping);
    expect(TONE_MAPPING_THREE.agx).toBe(THREE.AgXToneMapping);
    expect(TONE_MAPPING_THREE.neutral).toBe(THREE.NeutralToneMapping);
    expect(TONE_MAPPING_THREE.reinhard).toBe(THREE.ReinhardToneMapping);
  });
});

describe('getObjectLookRole', () => {
  it('walks up the parent chain and defaults to subject', () => {
    const root = new THREE.Group();
    const helperGroup = new THREE.Group();
    helperGroup.userData.lookRole = 'helper';
    const child = new THREE.Mesh();
    helperGroup.add(child);
    root.add(helperGroup);

    const orphan = new THREE.Mesh();

    expect(getObjectLookRole(child)).toBe('helper');
    expect(getObjectLookRole(helperGroup)).toBe('helper');
    expect(getObjectLookRole(root)).toBe('subject');
    expect(getObjectLookRole(orphan)).toBe('subject');
  });
});

describe('LookMaterialCache', () => {
  it('creates a 4-texel RGBA NearestFilter toon gradient texture', () => {
    const cache = new LookMaterialCache();
    expect(cache.toonGradient).toBeInstanceOf(THREE.DataTexture);
    expect(cache.toonGradient.image.width).toBe(4);
    expect(cache.toonGradient.image.height).toBe(1);
    expect(cache.toonGradient.format).toBe(THREE.RGBAFormat);
    expect(cache.toonGradient.minFilter).toBe(THREE.NearestFilter);
    expect(cache.toonGradient.magFilter).toBe(THREE.NearestFilter);
    expect(cache.toonGradient.generateMipmaps).toBe(false);
    cache.dispose();
  });

  it('caches and reuses toon materials by (color, map, flatShading, side)', () => {
    const cache = new LookMaterialCache();
    const texA = new THREE.Texture();
    const texB = new THREE.Texture();

    const m1 = new THREE.MeshStandardMaterial({ color: 0xff3366, map: texA, side: THREE.DoubleSide });
    const m2 = new THREE.MeshStandardMaterial({ color: 0xff3366, map: texA, side: THREE.DoubleSide });
    const m3 = new THREE.MeshStandardMaterial({ color: 0xff3366, map: texB, side: THREE.DoubleSide });
    const m4 = new THREE.MeshStandardMaterial({ color: 0x3366ff, map: texA, side: THREE.FrontSide });

    const t1 = cache.getToonMaterial(m1);
    const t2 = cache.getToonMaterial(m2);
    const t3 = cache.getToonMaterial(m3);
    const t4 = cache.getToonMaterial(m4);

    expect(t1).toBe(t2);
    expect(t1).not.toBe(t3);
    expect(t1).not.toBe(t4);
    expect(t1.gradientMap).toBe(cache.toonGradient);
    expect(t1.color.getHex()).toBe(0xff3366);
    expect(t1.map).toBe(texA);
    expect(t1.side).toBe(THREE.DoubleSide);

    cache.dispose();
    m1.dispose();
    m2.dispose();
    m3.dispose();
    m4.dispose();
    texA.dispose();
    texB.dispose();
  });

  it('updates clay and silhouette colors and mutes backdrop clay luminance', () => {
    const cache = new LookMaterialCache();
    const subjectClay = cache.getClayMaterial('#ffffff', false);
    const backdropClay = cache.getClayMaterial('#ffffff', true);

    expect(subjectClay.roughness).toBeCloseTo(0.88);
    expect(subjectClay.metalness).toBe(0);
    expect(subjectClay.color.r).toBeCloseTo(1, 3);
    expect(backdropClay.color.r).toBeCloseTo(0.72, 3);

    cache.getClayMaterial('#4080c0', false);
    expect(subjectClay.color.getHexString()).toBe('4080c0');

    const sil = cache.getSilhouetteMaterial('#123456');
    expect(sil.toneMapped).toBe(false);
    expect(sil.color.getHexString()).toBe('123456');

    cache.dispose();
  });

  it('disposes all pooled materials and the shared gradient texture', () => {
    const cache = new LookMaterialCache();
    const clay = cache.getClayMaterial('#cccccc', false);
    const toon = cache.getToonMaterial(new THREE.MeshStandardMaterial({ color: 0x112233 }));
    const sil = cache.getSilhouetteMaterial('#000000');
    const norm = cache.getNormalMaterial();

    const clayDispose = vi.spyOn(clay, 'dispose');
    const toonDispose = vi.spyOn(toon, 'dispose');
    const silDispose = vi.spyOn(sil, 'dispose');
    const normDispose = vi.spyOn(norm, 'dispose');
    const gradDispose = vi.spyOn(cache.toonGradient, 'dispose');

    cache.dispose();

    expect(clayDispose).toHaveBeenCalledTimes(1);
    expect(toonDispose).toHaveBeenCalledTimes(1);
    expect(silDispose).toHaveBeenCalledTimes(1);
    expect(normDispose).toHaveBeenCalledTimes(1);
    expect(gradDispose).toHaveBeenCalledTimes(1);
  });
});

describe('withLookOverrides', () => {
  function buildTestScene() {
    const scene = new THREE.Scene();
    const origBg = new THREE.Color('#222428');
    scene.background = origBg;

    const subjectMat = new THREE.MeshStandardMaterial({ color: 0xaa4422 });
    const subject = new THREE.Mesh(new THREE.BoxGeometry(), subjectMat);
    subject.userData.lookRole = 'subject';

    const backdropMat = new THREE.MeshStandardMaterial({ color: 0x888888 });
    const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(), backdropMat);
    backdrop.userData.lookRole = 'backdrop';

    const helperMat = new THREE.MeshBasicMaterial({ color: 0x00ff00 });
    const helper = new THREE.Mesh(new THREE.SphereGeometry(), helperMat);
    helper.userData.lookRole = 'helper';

    scene.add(subject, backdrop, helper);
    return { scene, origBg, subject, subjectMat, backdrop, backdropMat, helper, helperMat };
  }

  it('hides helpers/backdrops and swaps materials for clay, toon, silhouette, normals', () => {
    const { scene, origBg, subject, subjectMat, backdrop, backdropMat, helper } = buildTestScene();
    const cache = new LookMaterialCache();

    // Clay: hides helpers if requested, swaps subject & muted backdrop clay
    const clayLook = { ...createDefaultLook(), style: 'clay' as const, clayColor: '#d0d0d0' };
    withLookOverrides(scene, clayLook, cache, { hideHelpers: true }, () => {
      expect(helper.visible).toBe(false);
      expect(backdrop.visible).toBe(true);
      expect(subject.material).not.toBe(subjectMat);
      expect((subject.material as THREE.MeshStandardMaterial).isMeshStandardMaterial).toBe(true);
      expect(backdrop.material).not.toBe(backdropMat);
      expect((backdrop.material as THREE.MeshStandardMaterial).color.r).toBeLessThan(
        (subject.material as THREE.MeshStandardMaterial).color.r,
      );
    });
    expect(helper.visible).toBe(true);
    expect(subject.material).toBe(subjectMat);
    expect(backdrop.material).toBe(backdropMat);

    // Toon: swaps to MeshToonMaterial preserving original color
    const toonLook = { ...createDefaultLook(), style: 'toon' as const };
    withLookOverrides(scene, toonLook, cache, {}, () => {
      expect(subject.material).toBeInstanceOf(THREE.MeshToonMaterial);
      expect((subject.material as unknown as THREE.MeshToonMaterial).color.getHex()).toBe(0xaa4422);
    });
    expect(subject.material).toBe(subjectMat);

    // Silhouette: always hides helpers & backdrops, overrides background when provided
    const silLook = { ...createDefaultLook(), style: 'silhouette' as const, silhouetteColor: '#050505' };
    const silBg = new THREE.Color('#ffffff');
    withLookOverrides(scene, silLook, cache, { overrideBackground: silBg }, () => {
      expect(helper.visible).toBe(false);
      expect(backdrop.visible).toBe(false);
      expect(subject.material).toBeInstanceOf(THREE.MeshBasicMaterial);
      expect(scene.background).toBe(silBg);
    });
    expect(helper.visible).toBe(true);
    expect(backdrop.visible).toBe(true);
    expect(subject.material).toBe(subjectMat);
    expect(scene.background).toBe(origBg);

    // Normals: always hides helpers, swaps to MeshNormalMaterial
    const normLook = { ...createDefaultLook(), style: 'normals' as const };
    withLookOverrides(scene, normLook, cache, {}, () => {
      expect(helper.visible).toBe(false);
      expect(subject.material).toBeInstanceOf(THREE.MeshNormalMaterial);
    });
    expect(helper.visible).toBe(true);
    expect(subject.material).toBe(subjectMat);

    cache.dispose();
  });

  it('restores 100% of materials, visibility, and background even when fn() throws', () => {
    const { scene, origBg, subject, subjectMat, backdrop, backdropMat, helper } = buildTestScene();
    const cache = new LookMaterialCache();
    const look = { ...createDefaultLook(), style: 'clay' as const };

    expect(() =>
      withLookOverrides(
        scene,
        look,
        cache,
        { hideHelpers: true, hideBackdrops: true, overrideBackground: null },
        () => {
          expect(helper.visible).toBe(false);
          expect(backdrop.visible).toBe(false);
          expect(subject.material).not.toBe(subjectMat);
          expect(scene.background).toBeNull();
          throw new Error('render boom');
        },
      ),
    ).toThrow('render boom');

    expect(helper.visible).toBe(true);
    expect(backdrop.visible).toBe(true);
    expect(subject.material).toBe(subjectMat);
    expect(backdrop.material).toBe(backdropMat);
    expect(scene.background).toBe(origBg);

    cache.dispose();
  });
});

describe('lookShaders', () => {
  it('pickRenderTargetType selects HalfFloatType when float/half-float FBO extensions exist', () => {
    const mockFloat = {
      extensions: { has: (ext: string) => ext === 'EXT_color_buffer_half_float' },
    } as unknown as THREE.WebGLRenderer;
    const mockNone = {
      extensions: { has: () => false },
    } as unknown as THREE.WebGLRenderer;

    expect(pickRenderTargetType(mockFloat)).toBe(THREE.HalfFloatType);
    expect(pickRenderTargetType(mockNone)).toBe(THREE.UnsignedByteType);
  });

  it('StyleEdgeShader has all required uniforms and non-empty GLSL', () => {
    const requiredUniforms = [
      'tDiffuse',
      'tNormal',
      'tDepth',
      'tAo',
      'uResolution',
      'uCameraNear',
      'uCameraFar',
      'uIsOrtho',
      'uMode',
      'uThickness',
      'uSensitivity',
      'uInkColor',
      'uPaperColor',
      'uEdgeStrength',
      'uAoIntensity',
      'uDepthNear',
      'uDepthFar',
      'uTransparent',
    ];
    for (const key of requiredUniforms) {
      expect(StyleEdgeShader.uniforms).toHaveProperty(key);
    }
    expect(StyleEdgeShader.vertexShader.trim().length).toBeGreaterThan(20);
    expect(StyleEdgeShader.fragmentShader.trim().length).toBeGreaterThan(100);
    expect(StyleEdgeShader.fragmentShader).toContain('gl_FragColor');
  });

  it('FinishShader has all required uniforms and non-empty GLSL', () => {
    const requiredUniforms = [
      'tDiffuse',
      'tMask',
      'uResolution',
      'uSharpen',
      'uChromaticAberration',
      'uTemperature',
      'uTint',
      'uSaturation',
      'uContrast',
      'uLift',
      'uGain',
      'uVignette',
      'uGrain',
      'uTime',
      'uUseAlphaMask',
    ];
    for (const key of requiredUniforms) {
      expect(FinishShader.uniforms).toHaveProperty(key);
    }
    expect(FinishShader.vertexShader.trim().length).toBeGreaterThan(20);
    expect(FinishShader.fragmentShader.trim().length).toBeGreaterThan(100);
    expect(FinishShader.fragmentShader).toContain('gl_FragColor');
  });

  it('DofShader has all required uniforms with valid defaults and non-empty GLSL', () => {
    const requiredUniforms = [
      'tDiffuse',
      'tDepth',
      'uResolution',
      'uCameraNear',
      'uCameraFar',
      'uIsOrtho',
      'uFocusDistance',
      'uAperture',
      'uRolloff',
      'uMaxBlur',
    ];
    for (const key of requiredUniforms) {
      expect(DofShader.uniforms).toHaveProperty(key);
    }
    expect(DofShader.uniforms.uIsOrtho.value).toBe(0);
    expect(DofShader.uniforms.uFocusDistance.value).toBeGreaterThan(0);
    expect(DofShader.uniforms.uAperture.value).toBeGreaterThan(0);
    expect(DofShader.uniforms.uRolloff.value).toBe(0.5);
    expect(DofShader.uniforms.uMaxBlur.value).toBeGreaterThan(0);
    expect(DofShader.vertexShader.trim().length).toBeGreaterThan(20);
    expect(DofShader.fragmentShader.trim().length).toBeGreaterThan(100);
    expect(DofShader.fragmentShader).toContain('gl_FragColor');
  });
});
