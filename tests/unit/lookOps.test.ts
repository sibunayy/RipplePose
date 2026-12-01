import { describe, expect, it } from 'vitest';
import { createDefaultDoc, createDefaultLook } from '../../src/doc/defaults';
import { parseLook } from '../../src/doc/schema';
import { LOOK_PRESET_IDS, VIEWPORT_STYLES } from '../../src/doc/types';
import {
  applyCustomLook,
  applyLookPreset,
  resetColorGrade,
  resetLook,
  setViewportStyle,
  updateColorGrade,
  updateLineArt,
  updateLook,
  updatePostEffects,
} from '../../src/look/lookOps';
import {
  cloneLookPreset,
  isDiagnosticStyle,
  isFinishPassActive,
  isGradeNeutral,
  LOOK_PRESETS,
  LOOK_PRESET_LIST,
  needsComposer,
  needsNormalDepthBuffer,
  needsPostFbo,
} from '../../src/look/presets';
import { BLOOM_ALLOWED, COMPOSER_DPR_CAP, LINE_ART_DPR_CAP, SSAO_ALLOWED } from '../../src/platform/quality';

describe('look presets & quality gates', () => {
  it('round-trips all 6 presets through parseLook cleanly', () => {
    expect(LOOK_PRESET_LIST).toHaveLength(LOOK_PRESET_IDS.length);
    for (const id of LOOK_PRESET_IDS) {
      const cloned = cloneLookPreset(id);
      expect(cloned.preset).toBe(id);
      expect(parseLook(cloned)).toEqual(cloned);
      expect(LOOK_PRESETS[id].swatches).toHaveLength(2);
    }
  });

  it('exposes Phase 5 quality budgets', () => {
    expect(SSAO_ALLOWED).toEqual({ low: false, medium: true, high: true, ultra: true });
    expect(BLOOM_ALLOWED).toEqual({ low: false, medium: true, high: true, ultra: true });
    expect(COMPOSER_DPR_CAP).toEqual({ low: 1.0, medium: 1.0, high: 1.5, ultra: 2.0 });
    expect(LINE_ART_DPR_CAP).toEqual({ low: 1.0, medium: 1.25, high: 1.5, ultra: 2.0 });
  });

  it('hits zero-overhead fast path for default look with DOF off', () => {
    const look = createDefaultLook();
    const dofOff = { enabled: false, focusDistance: 3, aperture: 2.8 };
    expect(isGradeNeutral(look.grade)).toBe(true);
    expect(isFinishPassActive(look)).toBe(false);
    expect(needsNormalDepthBuffer(look, 'high')).toBe(false);
    expect(needsComposer(look, dofOff, 'perspective', 'high')).toBe(false);
    expect(needsPostFbo(look, dofOff, 'perspective', 'high')).toBe(false);
  });

  it('evaluates needsComposer, needsPostFbo, and needsNormalDepthBuffer across all 7 styles', () => {
    const dofOff = { enabled: false, focusDistance: 3, aperture: 2.8 };
    const base = createDefaultLook();

    const expected: Record<string, { composer: boolean; fbo: boolean; nd: boolean; diag: boolean }> = {
      shaded: { composer: false, fbo: false, nd: false, diag: false },
      clay: { composer: true, fbo: false, nd: false, diag: false },
      toon: { composer: true, fbo: true, nd: true, diag: false },
      'line-art': { composer: true, fbo: true, nd: true, diag: true },
      silhouette: { composer: true, fbo: false, nd: false, diag: true },
      normals: { composer: true, fbo: false, nd: false, diag: true },
      depth: { composer: true, fbo: true, nd: true, diag: true },
    };

    for (const style of VIEWPORT_STYLES) {
      const look = { ...base, style };
      expect(needsComposer(look, dofOff, 'perspective', 'high')).toBe(expected[style]!.composer);
      expect(needsPostFbo(look, dofOff, 'perspective', 'high')).toBe(expected[style]!.fbo);
      expect(needsNormalDepthBuffer(look, 'high')).toBe(expected[style]!.nd);
      expect(isDiagnosticStyle(style)).toBe(expected[style]!.diag);
    }

    // Toon without edges does not need post FBO or normal-depth buffer when post is off
    const toonNoEdges = { ...base, style: 'toon' as const, toonEdgeStrength: 0 };
    expect(needsPostFbo(toonNoEdges, dofOff, 'perspective', 'high')).toBe(false);
    expect(needsNormalDepthBuffer(toonNoEdges, 'high')).toBe(false);
  });

  it('respects quality level & orthographic projection in pipeline predicates', () => {
    const base = createDefaultLook();
    const dofOn = { enabled: true, focusDistance: 3, aperture: 2.8 };

    // DOF disabled in orthographic or on low quality
    expect(needsComposer(base, dofOn, 'orthographic', 'high')).toBe(false);
    expect(needsComposer(base, dofOn, 'perspective', 'low')).toBe(false);
    expect(needsComposer(base, dofOn, 'perspective', 'medium')).toBe(true);
    expect(needsPostFbo(base, dofOn, 'perspective', 'medium')).toBe(true);

    // Bloom & SSAO gated by quality level
    const withBloomSsao = {
      ...base,
      post: {
        ...base.post,
        bloom: { ...base.post.bloom, enabled: true },
        ssao: { ...base.post.ssao, enabled: true },
      },
    };
    const dofOff = { enabled: false, focusDistance: 3, aperture: 2.8 };
    expect(needsComposer(withBloomSsao, dofOff, 'perspective', 'low')).toBe(false);
    expect(needsNormalDepthBuffer(withBloomSsao, 'low')).toBe(false);
    expect(needsComposer(withBloomSsao, dofOff, 'perspective', 'medium')).toBe(true);
    expect(needsNormalDepthBuffer(withBloomSsao, 'medium')).toBe(true);

    // Finish pass alone activates composer + post FBO even on low quality
    const withVignette = { ...base, post: { ...base.post, vignette: 0.4 } };
    expect(isFinishPassActive(withVignette)).toBe(true);
    expect(needsComposer(withVignette, dofOff, 'perspective', 'low')).toBe(true);
    expect(needsPostFbo(withVignette, dofOff, 'perspective', 'low')).toBe(true);
  });
});

describe('lookOps mutations', () => {
  it('applies presets including soft-portrait DOF patch', () => {
    const doc = createDefaultDoc();
    expect(doc.camera.dof.enabled).toBe(false);

    applyLookPreset(doc, 'soft-portrait');
    expect(doc.look.preset).toBe('soft-portrait');
    expect(doc.camera.dof.enabled).toBe(true);
    expect(doc.camera.dof.aperture).toBe(2.2);

    applyLookPreset(doc, 'noir');
    expect(doc.look.preset).toBe('noir');
    expect(doc.look.grade.saturation).toBe(0);
    expect(doc.look.grade.contrast).toBe(1.38);
  });

  it('mutates style, look, lineArt, grade, and post with clamping and sets preset to custom', () => {
    const doc = createDefaultDoc();
    applyLookPreset(doc, 'cinematic');

    setViewportStyle(doc, 'clay');
    expect(doc.look.style).toBe('clay');
    expect(doc.look.preset).toBe('custom');

    updateLineArt(doc, { thickness: 99, inkColor: 'bad' });
    expect(doc.look.lineArt.thickness).toBe(3);
    expect(doc.look.lineArt.inkColor).toBe(createDefaultLook().lineArt.inkColor);

    updateColorGrade(doc, { temperature: 5, contrast: 0.1 });
    expect(doc.look.grade.temperature).toBe(1);
    expect(doc.look.grade.contrast).toBe(0.5);

    updatePostEffects(doc, { bloom: { enabled: true, strength: 10 }, vignette: 2 });
    expect(doc.look.post.bloom.enabled).toBe(true);
    expect(doc.look.post.bloom.strength).toBe(2);
    expect(doc.look.post.vignette).toBe(1);

    updateLook(doc, { depthNear: 8, depthFar: 2 });
    expect(doc.look.depthNear).toBe(8);
    expect(doc.look.depthFar).toBeCloseTo(8.1, 6);

    resetColorGrade(doc);
    expect(isGradeNeutral(doc.look.grade)).toBe(true);

    const custom = cloneLookPreset('anime');
    applyCustomLook(doc, custom);
    expect(doc.look.preset).toBe('custom');
    expect(doc.look.style).toBe('toon');

    resetLook(doc);
    expect(doc.look).toEqual(createDefaultLook());
  });
});
