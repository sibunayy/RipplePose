import { createDefaultLook } from '../doc/defaults';
import { parseLook } from '../doc/schema';
import type {
  BloomSettings,
  ColorGradeState,
  LineArtSettings,
  LookPresetId,
  LookState,
  PostEffectsState,
  SceneDoc,
  SsaoSettings,
  ViewportStyle,
} from '../doc/types';
import { cloneLookPreset, LOOK_PRESETS } from './presets';

export function setViewportStyle(doc: SceneDoc, style: ViewportStyle): void {
  doc.look = parseLook({
    ...doc.look,
    style,
    preset: 'custom',
  });
}

export function applyLookPreset(doc: SceneDoc, presetId: LookPresetId): void {
  doc.look = cloneLookPreset(presetId);
  const dofPatch = LOOK_PRESETS[presetId].dofPatch;
  if (dofPatch) {
    Object.assign(doc.camera.dof, dofPatch);
  }
}

export function applyCustomLook(doc: SceneDoc, look: LookState): void {
  const parsed = parseLook(look);
  parsed.preset = 'custom';
  doc.look = parsed;
}

export function updateLook(doc: SceneDoc, patch: Partial<LookState>): void {
  doc.look = parseLook({
    ...doc.look,
    ...patch,
    lineArt: patch.lineArt ? { ...doc.look.lineArt, ...patch.lineArt } : doc.look.lineArt,
    grade: patch.grade ? { ...doc.look.grade, ...patch.grade } : doc.look.grade,
    post: patch.post
      ? {
          ...doc.look.post,
          ...patch.post,
          bloom: patch.post.bloom ? { ...doc.look.post.bloom, ...patch.post.bloom } : doc.look.post.bloom,
          ssao: patch.post.ssao ? { ...doc.look.post.ssao, ...patch.post.ssao } : doc.look.post.ssao,
        }
      : doc.look.post,
    preset: 'custom',
  });
}

export function updateLineArt(doc: SceneDoc, patch: Partial<LineArtSettings>): void {
  doc.look = parseLook({
    ...doc.look,
    lineArt: { ...doc.look.lineArt, ...patch },
    preset: 'custom',
  });
}

export function updateColorGrade(doc: SceneDoc, patch: Partial<ColorGradeState>): void {
  doc.look = parseLook({
    ...doc.look,
    grade: { ...doc.look.grade, ...patch },
    preset: 'custom',
  });
}

export type PostEffectsPatch = Partial<Omit<PostEffectsState, 'bloom' | 'ssao'>> & {
  bloom?: Partial<BloomSettings>;
  ssao?: Partial<SsaoSettings>;
};

export function updatePostEffects(doc: SceneDoc, patch: PostEffectsPatch): void {
  doc.look = parseLook({
    ...doc.look,
    post: {
      ...doc.look.post,
      ...patch,
      bloom: patch.bloom ? { ...doc.look.post.bloom, ...patch.bloom } : doc.look.post.bloom,
      ssao: patch.ssao ? { ...doc.look.post.ssao, ...patch.ssao } : doc.look.post.ssao,
    },
    preset: 'custom',
  });
}

export function resetLook(doc: SceneDoc): void {
  doc.look = createDefaultLook();
}

export function resetColorGrade(doc: SceneDoc): void {
  doc.look = parseLook({
    ...doc.look,
    grade: createDefaultLook().grade,
    preset: doc.look.preset === 'default' ? 'default' : 'custom',
  });
}
