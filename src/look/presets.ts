import { createDefaultLook } from '../doc/defaults';
import type {
  CameraProjection,
  ColorGradeState,
  DofState,
  LookPresetId,
  LookState,
  ToneMappingMode,
  ViewportStyle,
} from '../doc/types';
import { BLOOM_ALLOWED, DOF_ALLOWED, SSAO_ALLOWED, type Level } from '../platform/quality';

export interface ViewportStyleDef {
  id: ViewportStyle;
  label: string;
  description: string;
}

export const VIEWPORT_STYLE_CATALOG: ViewportStyleDef[] = [
  { id: 'shaded', label: 'Shaded', description: 'Full PBR studio lighting and materials' },
  { id: 'clay', label: 'Clay', description: 'Matte neutral clay to judge form and silhouette' },
  { id: 'toon', label: 'Toon', description: 'Stepped cel shading with optional ink outlines' },
  { id: 'line-art', label: 'Line Art', description: 'Crisp ink contours on clean paper' },
  { id: 'silhouette', label: 'Silhouette', description: 'Flat figure against solid background' },
  { id: 'normals', label: 'Normals', description: 'Surface orientation diagnostic' },
  { id: 'depth', label: 'Depth', description: 'Camera distance grayscale pass' },
];

export interface ToneMappingDef {
  id: ToneMappingMode;
  label: string;
}

export const TONE_MAPPING_CATALOG: ToneMappingDef[] = [
  { id: 'aces', label: 'ACES Filmic' },
  { id: 'agx', label: 'AgX' },
  { id: 'neutral', label: 'Neutral' },
  { id: 'reinhard', label: 'Reinhard' },
];

export interface LookPresetDef {
  id: LookPresetId;
  label: string;
  description: string;
  swatches: [string, string];
  look: LookState;
  dofPatch?: Partial<DofState>;
}

function makePresetLook(
  id: LookPresetId,
  overrides: Partial<Omit<LookState, 'preset' | 'lineArt' | 'grade' | 'post'>> & {
    lineArt?: Partial<LookState['lineArt']>;
    grade?: Partial<LookState['grade']>;
    post?: Partial<Omit<LookState['post'], 'bloom' | 'ssao'>> & {
      bloom?: Partial<LookState['post']['bloom']>;
      ssao?: Partial<LookState['post']['ssao']>;
    };
  } = {},
): LookState {
  const base = createDefaultLook();
  return {
    ...base,
    ...overrides,
    preset: id,
    lineArt: { ...base.lineArt, ...overrides.lineArt },
    grade: { ...base.grade, ...overrides.grade },
    post: {
      ...base.post,
      ...overrides.post,
      bloom: { ...base.post.bloom, ...overrides.post?.bloom },
      ssao: { ...base.post.ssao, ...overrides.post?.ssao },
    },
  };
}

export const LOOK_PRESETS: Record<LookPresetId, LookPresetDef> = {
  default: {
    id: 'default',
    label: 'Studio Clean',
    description: 'Neutral ACES studio look with zero post overhead',
    swatches: ['#e8eaee', '#4b637e'],
    look: makePresetLook('default'),
  },
  cinematic: {
    id: 'cinematic',
    label: 'Cinematic',
    description: 'Filmic AgX contrast with warm highlights, subtle bloom and grain',
    swatches: ['#2b4c57', '#e5a96d'],
    look: makePresetLook('cinematic', {
      style: 'shaded',
      toneMapping: 'agx',
      grade: {
        temperature: 0.12,
        tint: -0.05,
        saturation: 0.94,
        contrast: 1.14,
        lift: -0.02,
        gain: 1.03,
      },
      post: {
        bloom: { enabled: true, strength: 0.22, threshold: 0.85, radius: 0.4 },
        ssao: { enabled: true, intensity: 0.45, radius: 0.3 },
        vignette: 0.32,
        grain: 0.12,
        chromaticAberration: 0.08,
      },
    }),
  },
  noir: {
    id: 'noir',
    label: 'Noir',
    description: 'High-contrast monochrome with deep shadows and film grain',
    swatches: ['#14161a', '#d8dbe0'],
    look: makePresetLook('noir', {
      style: 'shaded',
      toneMapping: 'aces',
      exposure: -0.15,
      grade: {
        saturation: 0,
        contrast: 1.38,
        lift: -0.06,
      },
      post: {
        ssao: { enabled: true, intensity: 0.75, radius: 0.35 },
        vignette: 0.55,
        grain: 0.28,
        sharpen: 0.18,
      },
    }),
  },
  'comic-ink': {
    id: 'comic-ink',
    label: 'Comic Ink',
    description: 'Crisp high-contrast ink line art on warm paper',
    swatches: ['#111216', '#f7f4ec'],
    look: makePresetLook('comic-ink', {
      style: 'line-art',
      lineArt: {
        thickness: 1.45,
        sensitivity: 0.58,
        inkColor: '#111216',
        paperColor: '#f7f4ec',
      },
      post: {
        sharpen: 0.15,
      },
    }),
  },
  'soft-portrait': {
    id: 'soft-portrait',
    label: 'Soft Portrait',
    description: 'Gentle warmth, soft contrast, subtle glow and shallow depth of field',
    swatches: ['#f2cbb6', '#8a6b5e'],
    look: makePresetLook('soft-portrait', {
      style: 'shaded',
      toneMapping: 'agx',
      grade: {
        temperature: 0.14,
        saturation: 1.04,
        contrast: 0.94,
      },
      post: {
        bloom: { enabled: true, strength: 0.28, threshold: 0.78, radius: 0.55 },
        vignette: 0.22,
      },
    }),
    dofPatch: { enabled: true, aperture: 2.2 },
  },
  anime: {
    id: 'anime',
    label: 'Anime Cel',
    description: 'Vibrant cel-shaded look with crisp outlines and clean bloom',
    swatches: ['#ff7b9c', '#4ea8de'],
    look: makePresetLook('anime', {
      style: 'toon',
      toonEdgeStrength: 0.72,
      toneMapping: 'neutral',
      grade: {
        saturation: 1.18,
        contrast: 1.08,
      },
      post: {
        bloom: { enabled: true, strength: 0.26, threshold: 0.82, radius: 0.4 },
        sharpen: 0.12,
      },
    }),
  },
};

export const LOOK_PRESET_LIST: LookPresetDef[] = [
  LOOK_PRESETS.default,
  LOOK_PRESETS.cinematic,
  LOOK_PRESETS.noir,
  LOOK_PRESETS['comic-ink'],
  LOOK_PRESETS['soft-portrait'],
  LOOK_PRESETS.anime,
];

const EPS = 1e-4;

export function isGradeNeutral(grade: ColorGradeState): boolean {
  return (
    Math.abs(grade.temperature) < EPS &&
    Math.abs(grade.tint) < EPS &&
    Math.abs(grade.saturation - 1) < EPS &&
    Math.abs(grade.contrast - 1) < EPS &&
    Math.abs(grade.lift) < EPS &&
    Math.abs(grade.gain - 1) < EPS
  );
}

export function isDiagnosticStyle(style: ViewportStyle): boolean {
  return style === 'line-art' || style === 'depth' || style === 'normals' || style === 'silhouette';
}

export function isFinishPassActive(look: LookState): boolean {
  return (
    !isGradeNeutral(look.grade) ||
    look.post.vignette > 0.001 ||
    look.post.grain > 0.001 ||
    look.post.chromaticAberration > 0.001 ||
    look.post.sharpen > 0.001
  );
}

export function needsNormalDepthBuffer(look: LookState, level: Level): boolean {
  return (
    look.style === 'line-art' ||
    look.style === 'depth' ||
    (look.style === 'toon' && look.toonEdgeStrength > 0.001) ||
    (look.post.ssao.enabled && SSAO_ALLOWED[level])
  );
}

export function needsComposer(
  look: LookState,
  dof: DofState,
  projection: CameraProjection,
  level: Level,
): boolean {
  if (look.style !== 'shaded') return true;
  const dofActive = dof.enabled && projection === 'perspective' && DOF_ALLOWED[level];
  const bloomActive = look.post.bloom.enabled && BLOOM_ALLOWED[level];
  const ssaoActive = look.post.ssao.enabled && SSAO_ALLOWED[level];
  return dofActive || bloomActive || ssaoActive || isFinishPassActive(look);
}

export function needsPostFbo(
  look: LookState,
  dof: DofState,
  projection: CameraProjection,
  level: Level,
): boolean {
  if (look.style === 'line-art' || look.style === 'depth') return true;
  if (look.style === 'toon' && look.toonEdgeStrength > 0.001) return true;
  const dofActive = dof.enabled && projection === 'perspective' && DOF_ALLOWED[level];
  const bloomActive = look.post.bloom.enabled && BLOOM_ALLOWED[level];
  const ssaoActive = look.post.ssao.enabled && SSAO_ALLOWED[level];
  return dofActive || bloomActive || ssaoActive || isFinishPassActive(look);
}

export function cloneLookPreset(id: LookPresetId): LookState {
  const src = LOOK_PRESETS[id].look;
  return {
    ...src,
    lineArt: { ...src.lineArt },
    grade: { ...src.grade },
    post: {
      ...src.post,
      bloom: { ...src.post.bloom },
      ssao: { ...src.post.ssao },
    },
  };
}
