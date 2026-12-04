import { migrateBodyV6 } from './bodyMigration';
import {
  createDefaultCamera,
  createDefaultLighting,
  createDefaultLook,
  DEFAULT_BODY,
  DEFAULT_CLOTHING,
  DEFAULT_POSING,
  DEFAULT_WEARABLES,
  defaultHairForGender,
  IDENTITY_ROTATION,
  UNIT_SCALE,
} from './defaults';
import { fovDegToFocalLength, orthoHeightFromPerspective } from '../viewport/cameraMath';
import type {
  AnimalObject,
  AutoRigMarkers,
  BodyParams,
  BodyStyle,
  CameraBookmark,
  CameraProjection,
  CameraState,
  CharacterObject,
  ExpressionId,
  ClothingBottom,
  ClothingConfig,
  ClothingShoes,
  ClothingOuter,
  ClothingTop,
  CustomCharacterAssetRef,
  CustomPropAssetRef,
  DofState,
  EnvironmentId,
  FramePresetId,
  FrameSpec,
  GroupObject,
  HairConfig,
  HairStyle,
  HdriId,
  HdriState,
  ImportedModelFormat,
  LightingPresetId,
  LightingState,
  LightKind,
  LightRole,
  LightSpec,
  LimbId,
  LookPresetId,
  LookState,
  OverlayState,
  PinEffector,
  PinTarget,
  PosingSettings,
  PropAttachment,
  PropKind,
  PropObject,
  Quat,
  RigSourceKind,
  SceneDoc,
  SceneObject,
  ToneMappingMode,
  Vec3,
  ViewportStyle,
  WearablesConfig,
} from './types';
import { EXPRESSION_IDS } from './types';
import {
  ANIMAL_SPECIES,
  AUTO_RIG_MARKER_IDS,
  CLOTHING_BOTTOMS,
  CLOTHING_OUTERS,
  CLOTHING_TOPS,
  HELD_ITEMS,
  type HeldItem,
  CLOTHING_SHOES,
  ENVIRONMENT_IDS,
  FRAME_PRESET_IDS,
  HAIR_STYLES,
  HDRI_IDS,
  IMPORTED_MODEL_FORMATS,
  LIGHT_KINDS,
  LIGHT_ROLES,
  LIGHTING_PRESET_IDS,
  LOOK_PRESET_IDS,
  PROP_KINDS,
  RIG_SOURCE_KINDS,
  TONE_MAPPING_MODES,
  VIEWPORT_STYLES,
} from './types';
import { HUMAN_BONES, type HumanBone } from '../rig/humanBones';

export const CURRENT_SCHEMA = 7;

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isVec3 = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every(isNum);
const isQuat = (v: unknown): v is Quat =>
  Array.isArray(v) && v.length === 4 && v.every(isNum) && Math.hypot(...(v as number[])) >= 1e-6;

/** Each entry upgrades a doc from version N to N+1. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const MIGRATIONS: Record<number, (d: any) => any> = {
  1: (d) => {
    const nextObjects: Record<string, unknown> = {};
    if (isObj(d?.objects)) {
      for (const [k, v] of Object.entries(d.objects)) {
        if (isObj(v)) {
          nextObjects[k] = {
            ...v,
            kind: v.kind ?? 'character',
            poseRootOffset: v.poseRootOffset ?? [0, 0, 0],
            pins: isObj(v.pins) ? v.pins : {},
            ikPoles: isObj(v.ikPoles) ? v.ikPoles : {},
          };
        } else {
          nextObjects[k] = v;
        }
      }
    }
    return {
      ...d,
      schemaVersion: 2,
      objects: isObj(d?.objects) ? nextObjects : d?.objects,
      posing: isObj(d?.posing) ? d.posing : { ...DEFAULT_POSING },
    };
  },
  /**
   * v2 → v3: one transform shape for every object (`rotationY` → `rotation` Euler, plus `scale`),
   * outliner flags, and the scene-wide backdrop settings.
   */
  2: (d) => {
    const nextObjects: Record<string, unknown> = {};
    if (isObj(d?.objects)) {
      for (const [k, v] of Object.entries(d.objects)) {
        if (!isObj(v)) {
          nextObjects[k] = v;
          continue;
        }
        const rest: Record<string, unknown> = { ...v };
        const rotationY = isNum(rest.rotationY) ? rest.rotationY : 0;
        delete rest.rotationY;
        nextObjects[k] = {
          ...rest,
          rotation: isVec3(rest.rotation) ? rest.rotation : [0, rotationY, 0],
          scale: isVec3(rest.scale) ? rest.scale : [...UNIT_SCALE],
          visible: typeof rest.visible === 'boolean' ? rest.visible : true,
          locked: typeof rest.locked === 'boolean' ? rest.locked : false,
        };
      }
    }
    return {
      ...d,
      schemaVersion: 3,
      objects: isObj(d?.objects) ? nextObjects : d?.objects,
      environment: typeof d?.environment === 'string' ? d.environment : 'studio',
      grid: typeof d?.grid === 'boolean' ? d.grid : true,
    };
  },
  /**
   * v3 → v4: focalLengthMm replaces fovDeg, adds projection/orthoHeight/frame/dof/overlays/bookmarks
   * on camera, and adds scene-wide lighting state.
   */
  3: (d) => {
    const defCam = createDefaultCamera();
    const rawCam = isObj(d?.camera) ? { ...d.camera } : {};
    const fovDeg = isNum(rawCam.fovDeg) ? rawCam.fovDeg : 40;
    delete rawCam.fovDeg;

    const pos = isVec3(rawCam.position) ? rawCam.position : defCam.position;
    const target = isVec3(rawCam.target) ? rawCam.target : defCam.target;
    const dist = Math.hypot(pos[0] - target[0], pos[1] - target[1], pos[2] - target[2]);
    const focalLengthMm = isNum(rawCam.focalLengthMm) ? rawCam.focalLengthMm : fovDegToFocalLength(fovDeg);
    const orthoHeight = isNum(rawCam.orthoHeight)
      ? rawCam.orthoHeight
      : orthoHeightFromPerspective(dist > 0 ? dist : 3.0, focalLengthMm);

    return {
      ...d,
      schemaVersion: 4,
      camera: {
        ...defCam,
        ...rawCam,
        position: [...pos],
        target: [...target],
        focalLengthMm,
        orthoHeight,
      },
      lighting: isObj(d?.lighting) ? d.lighting : createDefaultLighting(),
    };
  },
  /**
   * v4 → v5: adds scene-wide look state (viewport style, tone mapping, color grade, post effects).
   */
  4: (d) => ({
    ...d,
    schemaVersion: 5,
    look: isObj(d?.look) ? d.look : createDefaultLook(),
  }),
  /**
   * v5 → v6: adds optional customAsset fields for imported characters and custom props.
   */
  5: (d) => ({
    ...d,
    schemaVersion: 6,
  }),
  /**
   * v6 → v7: MakeHuman body sliders (gender, age, muscle, weight, height, proportions, cupsize,
   * firmness, details). See bodyMigration.ts for the mapping.
   */
  6: (d) => {
    if (!isObj(d?.objects)) return { ...d, schemaVersion: 7 };
    const nextObjects: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(d.objects)) {
      nextObjects[k] = isObj(v) && (v.kind ?? 'character') === 'character' ? { ...v, body: migrateBodyV6(v.body) } : v;
    }
    return { ...d, schemaVersion: 7, objects: nextObjects };
  },
};

export type ParseResult =
  | { ok: true; doc: SceneDoc; migrated: boolean }
  | { ok: false; reason: string };

const STYLES: readonly BodyStyle[] = ['realistic', 'anime', 'chibi', 'heroic'];
const BONES = new Set<string>(HUMAN_BONES);
const PIN_EFFECTORS = new Set<string>(['leftHand', 'rightHand', 'leftFoot', 'rightFoot']);
const LIMB_IDS = new Set<string>(['leftArm', 'rightArm', 'leftLeg', 'rightLeg']);
const PROP_KIND_SET = new Set<string>(PROP_KINDS);
const ANIMAL_SET = new Set<string>(ANIMAL_SPECIES);
const ENVIRONMENT_SET = new Set<string>(ENVIRONMENT_IDS);
const LIGHT_ROLE_SET = new Set<string>(LIGHT_ROLES);
const LIGHT_KIND_SET = new Set<string>(LIGHT_KINDS);
const HDRI_SET = new Set<string>(HDRI_IDS);
const LIGHTING_PRESET_SET = new Set<string>(LIGHTING_PRESET_IDS);
const FRAME_PRESET_SET = new Set<string>(FRAME_PRESET_IDS);
const VIEWPORT_STYLE_SET = new Set<string>(VIEWPORT_STYLES);
const TONE_MAPPING_SET = new Set<string>(TONE_MAPPING_MODES);
const LOOK_PRESET_SET = new Set<string>(LOOK_PRESET_IDS);
const IMPORTED_FORMAT_SET = new Set<string>(IMPORTED_MODEL_FORMATS);
const RIG_SOURCE_SET = new Set<string>(RIG_SOURCE_KINDS);
const CLOTHING_TOP_SET = new Set<string>(CLOTHING_TOPS);
const CLOTHING_BOTTOM_SET = new Set<string>(CLOTHING_BOTTOMS);
const CLOTHING_OUTER_SET = new Set<string>(CLOTHING_OUTERS);
const CLOTHING_SHOES_SET = new Set<string>(CLOTHING_SHOES);
const HELD_ITEM_SET = new Set<string>(HELD_ITEMS);
const HAIR_STYLE_SET = new Set<string>(HAIR_STYLES);
/** Hair styles of earlier versions, mapped to the nearest style of the current set. */
const LEGACY_HAIR_STYLES: Record<string, HairStyle> = {
  'short-clean': 'short-wavy',
  'medium-clean': 'messy-layers',
  'medium-messy': 'messy-layers',
  'long-clean': 'straight-bangs',
  'long-messy': 'straight-bangs',
  'ponytail-short': 'messy-layers',
  'ponytail-long': 'messy-layers',
};
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function isSafeAssetId(v: unknown): v is string {
  if (typeof v !== 'string') return false;
  const s = v.trim();
  if (!s || s.length > 128) return false;
  return !s.includes('/') && !s.includes('\\') && !s.includes('..') && !s.includes('\0');
}

function parseAutoRigMarkers(raw: unknown): AutoRigMarkers | undefined {
  if (!isObj(raw)) return undefined;
  const out = {} as AutoRigMarkers;
  for (const id of AUTO_RIG_MARKER_IDS) {
    const pt = raw[id];
    if (!isVec3(pt)) return undefined;
    out[id] = [pt[0], pt[1], pt[2]];
  }
  return out;
}

function parseCustomCharacterAsset(raw: unknown): CustomCharacterAssetRef | undefined {
  if (!isObj(raw)) return undefined;
  if (!isSafeAssetId(raw.assetId)) return undefined;
  if (typeof raw.format !== 'string' || !IMPORTED_FORMAT_SET.has(raw.format)) return undefined;
  if (typeof raw.originalFilename !== 'string' || !raw.originalFilename.trim()) return undefined;
  if (typeof raw.rigSource !== 'string' || !RIG_SOURCE_SET.has(raw.rigSource)) return undefined;

  const ref: CustomCharacterAssetRef = {
    assetId: raw.assetId.trim(),
    format: raw.format as ImportedModelFormat,
    originalFilename: raw.originalFilename.trim(),
    rigSource: raw.rigSource as RigSourceKind,
  };
  if (isSafeAssetId(raw.weightsAssetId)) {
    ref.weightsAssetId = raw.weightsAssetId.trim();
  }
  const markers = parseAutoRigMarkers(raw.autoRigMarkers);
  if (markers) {
    ref.autoRigMarkers = markers;
  }
  if (isNum(raw.unitScale) && raw.unitScale > 0) {
    ref.unitScale = raw.unitScale;
  }
  if (isNum(raw.facingRotationY)) {
    ref.facingRotationY = raw.facingRotationY;
  }
  return ref;
}

function parseCustomPropAsset(raw: unknown): CustomPropAssetRef | undefined {
  if (!isObj(raw)) return undefined;
  if (!isSafeAssetId(raw.assetId)) return undefined;
  if (typeof raw.format !== 'string' || !IMPORTED_FORMAT_SET.has(raw.format)) return undefined;
  if (typeof raw.originalFilename !== 'string' || !raw.originalFilename.trim()) return undefined;

  const ref: CustomPropAssetRef = {
    assetId: raw.assetId.trim(),
    format: raw.format as ImportedModelFormat,
    originalFilename: raw.originalFilename.trim(),
  };
  if (isNum(raw.unitScale) && raw.unitScale > 0) {
    ref.unitScale = raw.unitScale;
  }
  return ref;
}

const SCALE_MIN = 0.05;
const SCALE_MAX = 20;

function clamp(v: unknown, lo: number, hi: number, fallback: number): number {
  if (!isNum(v)) return fallback;
  return Math.min(hi, Math.max(lo, v));
}

const clampScale = (n: number): number => Math.min(SCALE_MAX, Math.max(SCALE_MIN, n));

function vec3(v: unknown, fallback: Vec3): Vec3 {
  return isVec3(v) ? [v[0], v[1], v[2]] : [...fallback];
}

function parseRootOffset(v: unknown): Vec3 {
  const out = vec3(v, [0, 0, 0]);
  return [
    Math.min(5, Math.max(-5, out[0])),
    Math.min(5, Math.max(-5, out[1])),
    Math.min(5, Math.max(-5, out[2])),
  ];
}

function normalizeQuat(q: unknown): Quat | undefined {
  if (!Array.isArray(q) || q.length !== 4 || !q.every(isNum)) return undefined;
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  if (len < 1e-6) return undefined;
  if (Math.abs(len - 1) <= 1e-6) return [q[0], q[1], q[2], q[3]];
  return [q[0] / len || 0, q[1] / len || 0, q[2] / len || 0, q[3] / len || 0];
}

function parsePins(raw: unknown): CharacterObject['pins'] {
  const pins: CharacterObject['pins'] = {};
  if (!isObj(raw)) return pins;
  for (const [effector, val] of Object.entries(raw)) {
    if (!PIN_EFFECTORS.has(effector) || !isObj(val)) continue;
    if (!isVec3(val.position)) continue;
    const pin: PinTarget = {
      position: [val.position[0], val.position[1], val.position[2]],
      pinned: typeof val.pinned === 'boolean' ? val.pinned : false,
    };
    const rot = normalizeQuat(val.rotation);
    if (rot) pin.rotation = rot;
    pins[effector as PinEffector] = pin;
  }
  return pins;
}

function parseIkPoles(raw: unknown): CharacterObject['ikPoles'] {
  const poles: CharacterObject['ikPoles'] = {};
  if (!isObj(raw)) return poles;
  for (const [limb, val] of Object.entries(raw)) {
    if (!LIMB_IDS.has(limb) || !isVec3(val)) continue;
    poles[limb as LimbId] = [val[0], val[1], val[2]];
  }
  return poles;
}

function parsePosing(raw: unknown): PosingSettings {
  const p = isObj(raw) ? raw : {};
  return {
    jointLimits: typeof p.jointLimits === 'boolean' ? p.jointLimits : DEFAULT_POSING.jointLimits,
    groundContact: typeof p.groundContact === 'boolean' ? p.groundContact : DEFAULT_POSING.groundContact,
  };
}

/** "<section>/<category>" with an optional ":left" / ":right". */
export const DETAIL_KEY = /^[a-z0-9-]+\/[a-z0-9-]+(?::(?:left|right))?$/;

function parseBody(raw: unknown): BodyParams {
  const b = isObj(raw) ? raw : {};
  const d = DEFAULT_BODY;
  const details: Record<string, number> = {};
  if (isObj(b.details)) {
    for (const [k, v] of Object.entries(b.details)) {
      if (DETAIL_KEY.test(k) && isNum(v) && v !== 0) details[k] = Math.min(1, Math.max(-1, v));
    }
  }
  return {
    gender: clamp(b.gender, 0, 1, d.gender),
    age: clamp(b.age, 0, 1, d.age),
    muscle: clamp(b.muscle, 0, 1, d.muscle),
    weight: clamp(b.weight, 0, 1, d.weight),
    height: clamp(b.height, 0, 1, d.height),
    proportions: clamp(b.proportions, 0, 1, d.proportions),
    cupsize: clamp(b.cupsize, 0, 1, d.cupsize),
    firmness: clamp(b.firmness, 0, 1, d.firmness),
    details,
    headSize: clamp(b.headSize, -1, 1, d.headSize),
    style: STYLES.includes(b.style as BodyStyle) ? (b.style as BodyStyle) : d.style,
    styleAmount: clamp(b.styleAmount, 0, 1, d.styleAmount),
  };
}

function parsePose(raw: unknown): CharacterObject['pose'] {
  const pose: CharacterObject['pose'] = {};
  if (!isObj(raw)) return pose;
  for (const [bone, q] of Object.entries(raw)) {
    if (!BONES.has(bone)) continue;
    // A (near-)zero quaternion has no direction; drop it so the bone stays at rest.
    if (Array.isArray(q) && q.length === 4 && q.every(isNum) && Math.hypot(q[0], q[1], q[2], q[3]) >= 1e-6) {
      pose[bone as HumanBone] = [q[0], q[1], q[2], q[3]] as Quat;
    }
  }
  return pose;
}

/** Animal bones are per-species manifest data, so any finite unit-ish quat under a string key is kept. */
function parseAnimalPose(raw: unknown): AnimalObject['pose'] {
  const pose: AnimalObject['pose'] = {};
  if (!isObj(raw)) return pose;
  for (const [bone, q] of Object.entries(raw)) {
    if (isQuat(q)) pose[bone] = [q[0], q[1], q[2], q[3]];
  }
  return pose;
}

/** A prop's bone attachment; bad data drops the attachment so the prop stays free-placed. */
function parseAttachment(raw: unknown): PropAttachment | undefined {
  if (!isObj(raw)) return undefined;
  if (typeof raw.objectId !== 'string' || !raw.objectId) return undefined;
  if (typeof raw.bone !== 'string' || !BONES.has(raw.bone)) return undefined;
  if (!isVec3(raw.localPosition)) return undefined;
  return {
    objectId: raw.objectId,
    bone: raw.bone as HumanBone,
    localPosition: [raw.localPosition[0], raw.localPosition[1], raw.localPosition[2]],
    localQuat: normalizeQuat(raw.localQuat) ?? [0, 0, 0, 1],
  };
}

function parseProjection(raw: unknown, fallback: CameraProjection): CameraProjection {
  return raw === 'perspective' || raw === 'orthographic' ? raw : fallback;
}

function parseFrame(raw: unknown, fallback: FrameSpec): FrameSpec {
  const f = isObj(raw) ? raw : {};
  return {
    preset: typeof f.preset === 'string' && FRAME_PRESET_SET.has(f.preset) ? (f.preset as FramePresetId) : fallback.preset,
    widthPx: Math.round(clamp(f.widthPx, 256, 8192, fallback.widthPx)),
    heightPx: Math.round(clamp(f.heightPx, 256, 8192, fallback.heightPx)),
  };
}

function parseDof(raw: unknown, fallback: DofState): DofState {
  const d = isObj(raw) ? raw : {};
  return {
    enabled: typeof d.enabled === 'boolean' ? d.enabled : fallback.enabled,
    focusDistance: clamp(d.focusDistance, 0.2, 30, fallback.focusDistance),
    aperture: clamp(d.aperture, 1.4, 16, fallback.aperture),
    rolloff: clamp(d.rolloff, 0, 1, fallback.rolloff ?? 0.5),
  };
}

function parseOverlays(raw: unknown, fallback: OverlayState): OverlayState {
  const o = isObj(raw) ? raw : {};
  return {
    thirds: typeof o.thirds === 'boolean' ? o.thirds : fallback.thirds,
    golden: typeof o.golden === 'boolean' ? o.golden : fallback.golden,
    center: typeof o.center === 'boolean' ? o.center : fallback.center,
    safe: typeof o.safe === 'boolean' ? o.safe : fallback.safe,
    horizon: typeof o.horizon === 'boolean' ? o.horizon : fallback.horizon,
  };
}

function parseBookmarks(raw: unknown): CameraBookmark[] {
  if (!Array.isArray(raw)) return [];
  const out: CameraBookmark[] = [];
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();
  for (const item of raw) {
    if (out.length >= 12) break;
    if (!isObj(item)) continue;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    if (!id || !name || seenIds.has(id) || seenNames.has(name)) continue;
    if (!isVec3(item.position) || !isVec3(item.target)) continue;
    seenIds.add(id);
    seenNames.add(name);
    out.push({
      id,
      name,
      position: [item.position[0], item.position[1], item.position[2]],
      target: [item.target[0], item.target[1], item.target[2]],
      focalLengthMm: clamp(item.focalLengthMm, 14, 200, 33),
      projection: parseProjection(item.projection, 'perspective'),
      orthoHeight: clamp(item.orthoHeight, 0.3, 30, 2.18),
    });
  }
  return out;
}

function parseCamera(raw: unknown): CameraState {
  const c = isObj(raw) ? raw : {};
  const d = createDefaultCamera();
  let position = vec3(c.position, d.position);
  let target = vec3(c.target, d.target);
  // A camera sitting on its own target cannot look anywhere.
  if (position[0] === target[0] && position[1] === target[1] && position[2] === target[2]) {
    position = [...d.position];
    target = [...d.target];
  }
  return {
    position,
    target,
    focalLengthMm: clamp(c.focalLengthMm, 14, 200, d.focalLengthMm),
    projection: parseProjection(c.projection, d.projection),
    orthoHeight: clamp(c.orthoHeight, 0.3, 30, d.orthoHeight),
    frame: parseFrame(c.frame, d.frame),
    dof: parseDof(c.dof, d.dof),
    overlays: parseOverlays(c.overlays, d.overlays),
    bookmarks: parseBookmarks(c.bookmarks),
  };
}

function wrapAzimuth(v: unknown, fallback: number): number {
  if (!isNum(v)) return fallback;
  if (v >= -180 && v <= 180) return v;
  const wrapped = ((((v + 180) % 360) + 360) % 360) - 180;
  return wrapped === -180 && v > 0 ? 180 : wrapped;
}

function wrapDeg360(v: unknown, fallback: number): number {
  if (!isNum(v)) return fallback;
  return ((v % 360) + 360) % 360;
}

function parseLight(raw: unknown, seenIds: Set<string>): LightSpec | null {
  if (!isObj(raw)) return null;
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : '';
  if (!id || seenIds.has(id)) return null;
  seenIds.add(id);
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : id;
  const areaRaw = Array.isArray(raw.areaSize) && raw.areaSize.length === 2 ? raw.areaSize : [1.5, 1.5];
  const spec: LightSpec = {
    id,
    name,
    role: typeof raw.role === 'string' && LIGHT_ROLE_SET.has(raw.role) ? (raw.role as LightRole) : 'custom',
    kind: typeof raw.kind === 'string' && LIGHT_KIND_SET.has(raw.kind) ? (raw.kind as LightKind) : 'directional',
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : true,
    kelvin: clamp(raw.kelvin, 1800, 12000, 5500),
    intensity: clamp(raw.intensity, 0, 10, 1),
    azimuthDeg: wrapAzimuth(raw.azimuthDeg, 0),
    elevationDeg: clamp(raw.elevationDeg, -45, 90, 35),
    distance: clamp(raw.distance, 0.8, 12, 6),
    castShadow: typeof raw.castShadow === 'boolean' ? raw.castShadow : false,
    softness: clamp(raw.softness, 0, 1, 0.5),
    spotAngleDeg: clamp(raw.spotAngleDeg, 10, 85, 35),
    areaSize: [clamp(areaRaw[0], 0.3, 6, 1.5), clamp(areaRaw[1], 0.3, 6, 1.5)],
  };
  if (typeof raw.color === 'string' && HEX_COLOR_RE.test(raw.color)) {
    spec.color = raw.color;
  }
  return spec;
}

function parseHdri(raw: unknown, fallback: HdriState): HdriState {
  const h = isObj(raw) ? raw : {};
  return {
    id: typeof h.id === 'string' && HDRI_SET.has(h.id) ? (h.id as HdriId) : fallback.id,
    intensity: clamp(h.intensity, 0, 3, fallback.intensity),
    rotationDeg: wrapDeg360(h.rotationDeg, fallback.rotationDeg),
    showBackground: typeof h.showBackground === 'boolean' ? h.showBackground : fallback.showBackground,
  };
}

function parseLighting(raw: unknown): LightingState {
  const d = createDefaultLighting();
  if (!isObj(raw)) return d;
  const preset: LightingPresetId | 'custom' =
    typeof raw.preset === 'string' && (raw.preset === 'custom' || LIGHTING_PRESET_SET.has(raw.preset))
      ? (raw.preset as LightingPresetId | 'custom')
      : d.preset;
  let lights: LightSpec[];
  if (Array.isArray(raw.lights)) {
    lights = [];
    const seenIds = new Set<string>();
    for (const item of raw.lights) {
      if (lights.length >= 8) break;
      const parsed = parseLight(item, seenIds);
      if (parsed) lights.push(parsed);
    }
  } else {
    lights = d.lights;
  }
  return {
    preset,
    lights,
    hdri: parseHdri(raw.hdri, d.hdri),
    ambientIntensity: clamp(raw.ambientIntensity, 0, 2, d.ambientIntensity),
  };
}

function parseHexColor(raw: unknown, fallback: string): string {
  return typeof raw === 'string' && HEX_COLOR_RE.test(raw) ? raw : fallback;
}

function parseClothing(raw: unknown): ClothingConfig {
  const c = isObj(raw) ? raw : {};
  // Map legacy Phase 9 'hoodie' cleanly onto the 'sweater'.
  const rawTop = c.top === 'hoodie' ? 'sweater' : c.top;
  return {
    top: typeof rawTop === 'string' && CLOTHING_TOP_SET.has(rawTop) ? (rawTop as ClothingTop) : DEFAULT_CLOTHING.top,
    bottom:
      typeof c.bottom === 'string' && CLOTHING_BOTTOM_SET.has(c.bottom)
        ? (c.bottom as ClothingBottom)
        : DEFAULT_CLOTHING.bottom,
    outer:
      typeof c.outer === 'string' && CLOTHING_OUTER_SET.has(c.outer)
        ? (c.outer as ClothingOuter)
        : DEFAULT_CLOTHING.outer,
    color: parseHexColor(c.color, DEFAULT_CLOTHING.color),
    shoes: typeof c.shoes === 'string' && CLOTHING_SHOES_SET.has(c.shoes) ? (c.shoes as ClothingShoes) : DEFAULT_CLOTHING.shoes,
    shoesColor: parseHexColor(c.shoesColor, DEFAULT_CLOTHING.shoesColor!),
    ...(typeof c.held === 'string' && c.held !== 'none' && HELD_ITEM_SET.has(c.held) ? { held: c.held as HeldItem } : {}),
  };
}

function parseHair(raw: unknown, sex: number): HairConfig {
  const fallback = defaultHairForGender(sex);
  const h = isObj(raw) ? raw : {};
  return {
    style:
      typeof h.style === 'string' && HAIR_STYLE_SET.has(h.style)
        ? (h.style as HairStyle)
        : typeof h.style === 'string' && h.style in LEGACY_HAIR_STYLES
          ? LEGACY_HAIR_STYLES[h.style]!
          : fallback.style,
    color: parseHexColor(h.color, fallback.color),
  };
}

function parseWearables(raw: unknown): WearablesConfig {
  const w = isObj(raw) ? raw : {};
  const out: WearablesConfig = {
    glasses: typeof w.glasses === 'boolean' ? w.glasses : DEFAULT_WEARABLES.glasses,
    hat: typeof w.hat === 'boolean' ? w.hat : DEFAULT_WEARABLES.hat,
  };
  if (w.hatColor !== undefined) {
    out.hatColor = parseHexColor(w.hatColor, DEFAULT_WEARABLES.hatColor!);
  }
  if (w.glassesColor !== undefined) {
    out.glassesColor = parseHexColor(w.glassesColor, DEFAULT_WEARABLES.glassesColor!);
  }
  return out;
}

export function parseLook(raw: unknown): LookState {
  const d = createDefaultLook();
  if (!isObj(raw)) return d;
  const la = isObj(raw.lineArt) ? raw.lineArt : {};
  const g = isObj(raw.grade) ? raw.grade : {};
  const p = isObj(raw.post) ? raw.post : {};
  const bl = isObj(p.bloom) ? p.bloom : {};
  const ss = isObj(p.ssao) ? p.ssao : {};

  const depthNear = clamp(raw.depthNear, 0.05, 20, d.depthNear);
  const depthFar = Math.max(depthNear + 0.1, clamp(raw.depthFar, 0.5, 80, d.depthFar));

  return {
    preset:
      typeof raw.preset === 'string' && (raw.preset === 'custom' || LOOK_PRESET_SET.has(raw.preset))
        ? (raw.preset as LookPresetId | 'custom')
        : d.preset,
    style:
      typeof raw.style === 'string' && VIEWPORT_STYLE_SET.has(raw.style)
        ? (raw.style as ViewportStyle)
        : d.style,
    clayColor: parseHexColor(raw.clayColor, d.clayColor),
    toonEdgeStrength: clamp(raw.toonEdgeStrength, 0, 1, d.toonEdgeStrength),
    silhouetteColor: parseHexColor(raw.silhouetteColor, d.silhouetteColor),
    silhouetteBgColor: parseHexColor(raw.silhouetteBgColor, d.silhouetteBgColor),
    depthNear,
    depthFar,
    lineArt: {
      thickness: clamp(la.thickness, 0.5, 3, d.lineArt.thickness),
      sensitivity: clamp(la.sensitivity, 0.1, 1, d.lineArt.sensitivity),
      inkColor: parseHexColor(la.inkColor, d.lineArt.inkColor),
      paperColor: parseHexColor(la.paperColor, d.lineArt.paperColor),
    },
    toneMapping:
      typeof raw.toneMapping === 'string' && TONE_MAPPING_SET.has(raw.toneMapping)
        ? (raw.toneMapping as ToneMappingMode)
        : d.toneMapping,
    exposure: clamp(raw.exposure, -2, 2, d.exposure),
    grade: {
      temperature: clamp(g.temperature, -1, 1, d.grade.temperature),
      tint: clamp(g.tint, -1, 1, d.grade.tint),
      saturation: clamp(g.saturation, 0, 2, d.grade.saturation),
      contrast: clamp(g.contrast, 0.5, 1.8, d.grade.contrast),
      lift: clamp(g.lift, -0.3, 0.3, d.grade.lift),
      gain: clamp(g.gain, 0.5, 1.5, d.grade.gain),
    },
    post: {
      bloom: {
        enabled: typeof bl.enabled === 'boolean' ? bl.enabled : d.post.bloom.enabled,
        strength: clamp(bl.strength, 0, 2, d.post.bloom.strength),
        threshold: clamp(bl.threshold, 0, 1.5, d.post.bloom.threshold),
        radius: clamp(bl.radius, 0, 1, d.post.bloom.radius),
      },
      ssao: {
        enabled: typeof ss.enabled === 'boolean' ? ss.enabled : d.post.ssao.enabled,
        intensity: clamp(ss.intensity, 0, 1.5, d.post.ssao.intensity),
        radius: clamp(ss.radius, 0.05, 1, d.post.ssao.radius),
      },
      vignette: clamp(p.vignette, 0, 1, d.post.vignette),
      grain: clamp(p.grain, 0, 1, d.post.grain),
      chromaticAberration: clamp(p.chromaticAberration, 0, 1, d.post.chromaticAberration),
      sharpen: clamp(p.sharpen, 0, 1, d.post.sharpen),
    },
  };
}

interface BaseFields {
  id: string;
  name: string;
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
  visible: boolean;
  locked: boolean;
  parentId?: string;
}

function parseBase(key: string, o: Record<string, unknown>): BaseFields {
  const id = typeof o.id === 'string' && o.id ? o.id : key;
  const scale = vec3(o.scale, UNIT_SCALE);
  const base: BaseFields = {
    id,
    name: typeof o.name === 'string' ? o.name : id,
    position: vec3(o.position, [0, 0, 0]),
    rotation: vec3(o.rotation, IDENTITY_ROTATION),
    scale: [clampScale(scale[0]), clampScale(scale[1]), clampScale(scale[2])],
    visible: typeof o.visible === 'boolean' ? o.visible : true,
    locked: typeof o.locked === 'boolean' ? o.locked : false,
  };
  if (typeof o.parentId === 'string' && o.parentId) base.parentId = o.parentId;
  return base;
}

/** One object of any kind, or null when it is too malformed to keep. */
function parseObject(key: string, o: Record<string, unknown>): SceneObject | null {
  if (typeof o.kind !== 'string') return null;
  const base = parseBase(key, o);
  switch (o.kind) {
    case 'character': {
      const character: CharacterObject = {
        ...base,
        kind: 'character',
        body: parseBody(o.body),
        pose: parsePose(o.pose),
        poseRootOffset: parseRootOffset(o.poseRootOffset),
        pins: parsePins(o.pins),
        ikPoles: parseIkPoles(o.ikPoles),
      };
      if (o.customAsset !== undefined) {
        const customAsset = parseCustomCharacterAsset(o.customAsset);
        if (customAsset) character.customAsset = customAsset;
      }
      if (o.clothing !== undefined) {
        character.clothing = parseClothing(o.clothing);
      }
      if (o.hair !== undefined) {
        character.hair = parseHair(o.hair, character.body.gender);
      } else if (!character.customAsset) {
        character.hair = defaultHairForGender(character.body.gender);
      }
      if (o.wearables !== undefined) {
        character.wearables = parseWearables(o.wearables);
      }
      if (isObj(o.expression) && EXPRESSION_IDS.includes(o.expression.preset as ExpressionId)) {
        character.expression = { preset: o.expression.preset as ExpressionId, amount: clamp(o.expression.amount, 0, 1, 1) };
      }
      return character;
    }
    case 'prop': {
      if (o.prop === 'custom') {
        const customAsset = parseCustomPropAsset(o.customAsset);
        if (!customAsset) return null;
        const prop: PropObject = {
          ...base,
          kind: 'prop',
          prop: 'custom',
          variant: Math.round(clamp(o.variant, 0, 15, 0)),
          customAsset,
        };
        const attachment = parseAttachment(o.attachment);
        if (attachment) prop.attachment = attachment;
        return prop;
      }
      if (typeof o.prop !== 'string' || !PROP_KIND_SET.has(o.prop)) return null;
      const prop: PropObject = {
        ...base,
        kind: 'prop',
        prop: o.prop as PropKind,
        variant: Math.round(clamp(o.variant, 0, 15, 0)),
      };
      const attachment = parseAttachment(o.attachment);
      if (attachment) prop.attachment = attachment;
      return prop;
    }
    case 'animal': {
      if (typeof o.species !== 'string' || !ANIMAL_SET.has(o.species)) return null;
      return { ...base, kind: 'animal', species: o.species as AnimalObject['species'], pose: parseAnimalPose(o.pose) };
    }
    case 'group': {
      const group: GroupObject = { ...base, kind: 'group' };
      return group;
    }
    default:
      return null;
  }
}

/**
 * Drops a `parentId` that points at something that cannot be a parent (missing, not a group, or a
 * cycle). An object with a broken parent is re-rooted rather than discarded.
 */
function repairParents(objects: Record<string, SceneObject>): void {
  for (const o of Object.values(objects)) {
    if (!o.parentId) continue;
    const parent = objects[o.parentId];
    let bad = !parent || parent.kind !== 'group' || parent.id === o.id;
    if (!bad) {
      // Walk up; reaching `o` again means the chain is circular.
      let cursor: SceneObject | undefined = parent;
      const seen = new Set<string>([o.id]);
      while (cursor) {
        if (seen.has(cursor.id)) {
          bad = true;
          break;
        }
        seen.add(cursor.id);
        cursor = cursor.parentId ? objects[cursor.parentId] : undefined;
      }
    }
    if (bad) delete o.parentId;
  }
}

/** Attachments may only target a character that is actually in the document. */
function repairAttachments(objects: Record<string, SceneObject>): void {
  for (const o of Object.values(objects)) {
    if (o.kind !== 'prop' || !o.attachment) continue;
    const target = objects[o.attachment.objectId];
    if (!target || target.kind !== 'character') delete o.attachment;
  }
}

function parseEnvironment(raw: unknown): EnvironmentId {
  return typeof raw === 'string' && ENVIRONMENT_SET.has(raw) ? (raw as EnvironmentId) : 'studio';
}

export function parseSceneDoc(raw: unknown): ParseResult {
  if (!isObj(raw)) return { ok: false, reason: 'not an object' };
  let version = raw.schemaVersion;
  if (!Number.isInteger(version) || (version as number) < 1) {
    return { ok: false, reason: 'missing or invalid schemaVersion' };
  }
  if ((version as number) > CURRENT_SCHEMA) {
    return { ok: false, reason: `schemaVersion ${String(version)} is newer than supported ${CURRENT_SCHEMA}` };
  }
  let data: unknown = raw;
  let migrated = false;
  while ((version as number) < CURRENT_SCHEMA) {
    const step = MIGRATIONS[version as number];
    if (!step) return { ok: false, reason: `no migration from schemaVersion ${String(version)}` };
    try {
      data = step(data);
    } catch (e) {
      return { ok: false, reason: `migration failed: ${String(e)}` };
    }
    version = (version as number) + 1;
    migrated = true;
  }
  if (!isObj(data)) return { ok: false, reason: 'migration produced a non-object' };

  if (!isObj(data.objects)) return { ok: false, reason: 'objects missing' };
  const objects: Record<string, SceneObject> = {};
  for (const [key, o] of Object.entries(data.objects)) {
    if (!isObj(o)) return { ok: false, reason: `object ${key} is invalid` };
    const parsed = parseObject(key, o);
    if (!parsed) return { ok: false, reason: `object ${key} is invalid` };
    objects[parsed.id] = parsed;
  }
  repairParents(objects);
  repairAttachments(objects);

  const order = (Array.isArray(data.order) ? data.order : []).filter(
    (id): id is string => typeof id === 'string' && id in objects,
  );
  for (const id of Object.keys(objects)) if (!order.includes(id)) order.push(id);

  return {
    ok: true,
    migrated,
    doc: {
      schemaVersion: CURRENT_SCHEMA,
      objects,
      order,
      camera: parseCamera(data.camera),
      lighting: parseLighting(data.lighting),
      look: parseLook(data.look),
      posing: parsePosing(data.posing),
      environment: parseEnvironment(data.environment),
      grid: typeof data.grid === 'boolean' ? data.grid : true,
    },
  };
}
