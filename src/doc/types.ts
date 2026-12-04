import type { HumanBone } from '../rig/humanBones';

export type Vec3 = [number, number, number];
/** Quaternion as x, y, z, w. */
export type Quat = [number, number, number, number];

export type BodyStyle = 'realistic' | 'anime' | 'chibi' | 'heroic';

/** One-piece suits: they replace the bottom as well (they cover the legs). */
export const CLOTHING_SUITS = [
  'heroine-suit-1',
  'heroine-suit-1-black',
  'heroine-suit-7',
  'heroine-suit-7-black',
  'm-suit-01',
  'm-suit-01-black',
] as const;
export const CLOTHING_TOPS = ['none', 'tee', 'sweater', 'jacket', 'polo', 'tank', ...CLOTHING_SUITS] as const;
export type ClothingTop = (typeof CLOTHING_TOPS)[number];

export const CLOTHING_BOTTOMS = ['none', 'shorts', 'pants', 'cargo', 'skirt', 'tiered-skirt'] as const;
export type ClothingBottom = (typeof CLOTHING_BOTTOMS)[number];

export const CLOTHING_SHOES = ['none', 'sneakers', 'dress-shoes', 'boots', 'flats'] as const;
export type ClothingShoes = (typeof CLOTHING_SHOES)[number];

export const CLOTHING_OUTERS = ['none', 'cape'] as const;
export type ClothingOuter = (typeof CLOTHING_OUTERS)[number];

/** Things held in the hand (fitted to the figure's hand and carried with it). */
export const HELD_ITEMS = ['none', 'akm', 'l1a1', 'm1911', 'bow'] as const;
export type HeldItem = (typeof HELD_ITEMS)[number];

export interface ClothingConfig {
  top: ClothingTop;
  bottom: ClothingBottom;
  outer: ClothingOuter;
  color: string;
  /** added in Phase 4 of the MakeHuman port; older saves have none */
  shoes?: ClothingShoes;
  shoesColor?: string;
  /** added with the equipment pack; older saves have none */
  held?: HeldItem;
}

export const HAIR_STYLES = [
  'none',
  'short-messy',
  'straight-bangs',
  'strawberry-cloud',
  'short-wavy',
  'messy-layers',
  'long-straight',
  'side-braid',
  'anime-bob',
  'bob-cut',
  'long-tousled',
] as const;
export type HairStyle = (typeof HAIR_STYLES)[number];

export interface HairConfig {
  style: HairStyle;
  color: string;
}

export interface WearablesConfig {
  glasses: boolean;
  hat: boolean;
  hatColor?: string;
  glassesColor?: string;
}

export interface BodyParams {
  /*
   * MakeHuman macro sliders, MPFB's own 0…1 range (no clamping beyond it). 0.5 is MPFB's default.
   * Race is not stored: it stays at MPFB's default (0.33 each), see docs/makehuman-port.md.
   */
  /** 0 female … 1 male */
  gender: number;
  /** 0 = 1 year, 0.1875 = 11, 0.5 = 25, 1 = 90 (MakeHuman's age curve) */
  age: number;
  /** 0 min … 0.5 average … 1 max muscle */
  muscle: number;
  /** 0 min … 0.5 average … 1 max weight */
  weight: number;
  /** 0 short … 1 tall */
  height: number;
  /** 0 uncommon … 1 ideal proportions */
  proportions: number;
  /** 0 small … 1 large breasts (female side only, like MakeHuman) */
  cupsize: number;
  /** 0 soft … 1 firm breasts */
  firmness: number;
  /**
   * MakeHuman detail modifiers, "<section>/<category>" (plus ":left" / ":right" for one side),
   * each −1…1 for two-way modifiers. Absent = 0.
   */
  details: Record<string, number>;
  /** Stylisation layer on top of the MakeHuman body (bone proportions only). −1…1 → ×0.85…×1.25 */
  headSize: number;
  style: BodyStyle;
  /** 0…1 */
  styleAmount: number;
}

export type PinEffector = 'leftHand' | 'rightHand' | 'leftFoot' | 'rightFoot';
export type LimbId = 'leftArm' | 'rightArm' | 'leftLeg' | 'rightLeg';

export interface PinTarget {
  position: Vec3;
  rotation?: Quat;
  pinned: boolean;
}

export interface PosingSettings {
  jointLimits: boolean;
  groundContact: boolean;
}

/** Prop library ids. `src/scene/props.ts` builds a mesh for each; the doc only stores the id. */
export const PROP_KINDS = [
  'sword',
  'shield',
  'staff',
  'bow',
  'pistol',
  'hat',
  'glasses',
  'cup',
  'phone',
  'book',
  'bag',
  'umbrella',
  'chair',
  'table',
  'stool',
  'bench',
  'cube',
  'sphere',
  'cylinder',
  'cone',
  'stairs',
  'wall',
] as const;
export type PropKind = (typeof PROP_KINDS)[number];
export type PropRefKind = PropKind | 'custom';

export const IMPORTED_MODEL_FORMATS = ['glb', 'gltf', 'vrm', 'fbx', 'obj', 'dae', 'zip'] as const;
export type ImportedModelFormat = (typeof IMPORTED_MODEL_FORMATS)[number];

export const RIG_SOURCE_KINDS = ['vrm1', 'vrm0', 'mixamo', 'rigify', 'generic', 'autorig'] as const;
export type RigSourceKind = (typeof RIG_SOURCE_KINDS)[number];

export const AUTO_RIG_MARKER_IDS = [
  'chin',
  'neck',
  'groin',
  'leftShoulder',
  'rightShoulder',
  'leftElbow',
  'rightElbow',
  'leftWrist',
  'rightWrist',
  'leftKnee',
  'rightKnee',
  'leftAnkle',
  'rightAnkle',
] as const;
export type AutoRigMarkerId = (typeof AUTO_RIG_MARKER_IDS)[number];
export type AutoRigMarkers = Record<AutoRigMarkerId, Vec3>;

export interface CustomCharacterAssetRef {
  assetId: string;
  format: ImportedModelFormat;
  originalFilename: string;
  rigSource: RigSourceKind;
  weightsAssetId?: string;
  autoRigMarkers?: AutoRigMarkers;
  unitScale?: number;
  facingRotationY?: number;
}

export interface CustomPropAssetRef {
  assetId: string;
  format: ImportedModelFormat;
  originalFilename: string;
  unitScale?: number;
}

export const ANIMAL_SPECIES = ['cat', 'dog', 'bird', 'horse'] as const;
export type AnimalSpecies = (typeof ANIMAL_SPECIES)[number];

export const ENVIRONMENT_IDS = ['none', 'grid', 'studio', 'room', 'street', 'cafe', 'forest', 'rooftop'] as const;
export type EnvironmentId = (typeof ENVIRONMENT_IDS)[number];

export const LIGHT_ROLES = ['key', 'fill', 'rim', 'custom'] as const;
export type LightRole = (typeof LIGHT_ROLES)[number];

export const LIGHT_KINDS = ['directional', 'point', 'spot', 'area'] as const;
export type LightKind = (typeof LIGHT_KINDS)[number];

export const HDRI_IDS = ['none', 'studio', 'golden', 'overcast', 'moonlight', 'warm-room'] as const;
export type HdriId = (typeof HDRI_IDS)[number];

export const LIGHTING_PRESET_IDS = [
  'studio-3point',
  'rembrandt',
  'butterfly',
  'split',
  'loop',
  'rim',
  'noir',
  'golden-hour',
  'overcast',
  'neon',
  'campfire',
  'moonlight',
] as const;
export type LightingPresetId = (typeof LIGHTING_PRESET_IDS)[number];

export interface LightSpec {
  id: string;
  name: string;
  role: LightRole;
  kind: LightKind;
  enabled: boolean;
  /** Color temperature in Kelvin (1800..12000). */
  kelvin: number;
  intensity: number;
  /** Degrees (-180..180). */
  azimuthDeg: number;
  /** Degrees (-45..90). */
  elevationDeg: number;
  /** Metres from subject (0.8..12). */
  distance: number;
  castShadow: boolean;
  /** 0..1 */
  softness: number;
  /** Degrees (10..85) for spotlights. */
  spotAngleDeg: number;
  /** [width, height] in metres (0.3..6) for area lights. */
  areaSize: [number, number];
  /** Optional #rrggbb color override. */
  color?: string;
}

export interface HdriState {
  id: HdriId;
  intensity: number;
  rotationDeg: number;
  showBackground: boolean;
}

export interface LightingState {
  preset: LightingPresetId | 'custom';
  lights: LightSpec[];
  hdri: HdriState;
  ambientIntensity: number;
}

export type CameraProjection = 'perspective' | 'orthographic';

export const FRAME_PRESET_IDS = ['free', 'a4-portrait', 'a4-landscape', '16:9', '1:1', 'custom'] as const;
export type FramePresetId = (typeof FRAME_PRESET_IDS)[number];

export interface FrameSpec {
  preset: FramePresetId;
  widthPx: number;
  heightPx: number;
}

export interface DofState {
  enabled: boolean;
  focusDistance: number;
  aperture: number;
  /** 0..1 (0.5 default). Optional in JSON for backwards compatibility with v6 scenes. */
  rolloff?: number;
}

export interface OverlayState {
  thirds: boolean;
  golden: boolean;
  center: boolean;
  safe: boolean;
  horizon: boolean;
}

export interface CameraBookmark {
  id: string;
  name: string;
  position: Vec3;
  target: Vec3;
  focalLengthMm: number;
  projection: CameraProjection;
  orthoHeight: number;
}

export const VIEWPORT_STYLES = ['shaded', 'clay', 'toon', 'line-art', 'silhouette', 'normals', 'depth'] as const;
export type ViewportStyle = (typeof VIEWPORT_STYLES)[number];

export const TONE_MAPPING_MODES = ['aces', 'agx', 'neutral', 'reinhard'] as const;
export type ToneMappingMode = (typeof TONE_MAPPING_MODES)[number];

export const LOOK_PRESET_IDS = ['default', 'cinematic', 'noir', 'comic-ink', 'soft-portrait', 'anime'] as const;
export type LookPresetId = (typeof LOOK_PRESET_IDS)[number];

export interface ColorGradeState {
  /** -1..1 */
  temperature: number;
  /** -1..1 */
  tint: number;
  /** 0..2 */
  saturation: number;
  /** 0.5..1.8 */
  contrast: number;
  /** -0.3..0.3 */
  lift: number;
  /** 0.5..1.5 */
  gain: number;
}

export interface LineArtSettings {
  /** 0.5..3 */
  thickness: number;
  /** 0.1..1 */
  sensitivity: number;
  /** #rrggbb */
  inkColor: string;
  /** #rrggbb */
  paperColor: string;
}

export interface BloomSettings {
  enabled: boolean;
  /** 0..2 */
  strength: number;
  /** 0..1.5 */
  threshold: number;
  /** 0..1 */
  radius: number;
}

export interface SsaoSettings {
  enabled: boolean;
  /** 0..1.5 */
  intensity: number;
  /** 0.05..1 */
  radius: number;
}

export interface PostEffectsState {
  bloom: BloomSettings;
  ssao: SsaoSettings;
  /** 0..1 */
  vignette: number;
  /** 0..1 */
  grain: number;
  /** 0..1 */
  chromaticAberration: number;
  /** 0..1 */
  sharpen: number;
}

export interface LookState {
  preset: LookPresetId | 'custom';
  style: ViewportStyle;
  /** #rrggbb */
  clayColor: string;
  /** 0..1 */
  toonEdgeStrength: number;
  /** #rrggbb */
  silhouetteColor: string;
  /** #rrggbb */
  silhouetteBgColor: string;
  /** 0.05..20 */
  depthNear: number;
  /** 0.5..80 (>= depthNear + 0.1) */
  depthFar: number;
  lineArt: LineArtSettings;
  toneMapping: ToneMappingMode;
  /** -2..2 */
  exposure: number;
  grade: ColorGradeState;
  post: PostEffectsState;
}

/**
 * Everything a scene object shares: identity, transform and the outliner's flags. A group's
 * transform applies to its children through `parentId`, so a group can be moved as one.
 */
export interface SceneObjectBase {
  id: string;
  name: string;
  position: Vec3;
  /** Euler XYZ, radians. */
  rotation: Vec3;
  scale: Vec3;
  visible: boolean;
  /** Locked objects are not pickable and not draggable. */
  locked: boolean;
  /** Parent group. Only a `group` object may be a parent; cycles are rejected by the parser. */
  parentId?: string;
}

/** A prop held in a bone's local space, so it follows the pose. */
export interface PropAttachment {
  objectId: string;
  bone: HumanBone;
  localPosition: Vec3;
  localQuat: Quat;
}

export interface CharacterObject extends SceneObjectBase {
  kind: 'character';
  body: BodyParams;
  /** Local rotations relative to the bind pose; a missing bone means identity. */
  pose: Partial<Record<HumanBone, Quat>>;
  /** Character-root space hips translation for sitting/crouching/lying without mutating stage `position`. */
  poseRootOffset: Vec3;
  /** Pinned IK effectors in character-root local space. */
  pins: Partial<Record<PinEffector, PinTarget>>;
  /** Pole targets per limb in character-root local space. */
  ikPoles: Partial<Record<LimbId, Vec3>>;
  /** Present when this character uses an imported custom model instead of the built-in mannequin. */
  customAsset?: CustomCharacterAssetRef;
  /** Optional draped clothing worn by the mannequin. */
  clothing?: ClothingConfig;
  /** Optional MakeHuman hair worn by the mannequin (defaults to defaultHairForGender when omitted). */
  hair?: HairConfig;
  /** Optional wearables (glasses, hat) worn by the mannequin. */
  wearables?: WearablesConfig;
  /** Facial expression (MakeHuman face units, src/makehuman/face.ts); absent = neutral. */
  expression?: CharacterExpression;
}

export type ExpressionId = 'neutral' | 'smile' | 'frown' | 'surprised' | 'eyesClosed';
export const EXPRESSION_IDS: readonly ExpressionId[] = ['neutral', 'smile', 'frown', 'surprised', 'eyesClosed'];

export interface CharacterExpression {
  preset: ExpressionId;
  /** 0..1: how strongly the preset shows */
  amount: number;
}

export interface PropObject extends SceneObjectBase {
  kind: 'prop';
  prop: PropRefKind;
  /** Palette / shape variant within the prop kind. */
  variant: number;
  attachment?: PropAttachment;
  /** Present when `prop === 'custom'`. */
  customAsset?: CustomPropAssetRef;
}

export interface AnimalObject extends SceneObjectBase {
  kind: 'animal';
  species: AnimalSpecies;
  /** Bone names come from the species' own rig manifest, not the humanoid set. */
  pose: Partial<Record<string, Quat>>;
}

export interface GroupObject extends SceneObjectBase {
  kind: 'group';
}

export type SceneObject = CharacterObject | PropObject | AnimalObject | GroupObject;
export type SceneObjectKind = SceneObject['kind'];

export interface CameraState {
  position: Vec3;
  target: Vec3;
  focalLengthMm: number;
  projection: CameraProjection;
  orthoHeight: number;
  frame: FrameSpec;
  dof: DofState;
  overlays: OverlayState;
  bookmarks: CameraBookmark[];
}

export interface SceneDoc {
  schemaVersion: 7;
  objects: Record<string, SceneObject>;
  order: string[];
  camera: CameraState;
  lighting: LightingState;
  look: LookState;
  posing: PosingSettings;
  /** One backdrop at a time: a setting, not an object you group or duplicate. */
  environment: EnvironmentId;
  grid: boolean;
}

/** Narrowing helpers used all over the UI and viewport. */
export const isCharacter = (o: SceneObject | undefined): o is CharacterObject => o?.kind === 'character';
export const isProp = (o: SceneObject | undefined): o is PropObject => o?.kind === 'prop';
export const isAnimal = (o: SceneObject | undefined): o is AnimalObject => o?.kind === 'animal';
export const isGroup = (o: SceneObject | undefined): o is GroupObject => o?.kind === 'group';

/**
 * The character at `id`, or undefined when the id is missing or names another kind. Pose, body and
 * IK code goes through this so a prop or group id can never be treated as a character.
 */
export function characterIn(doc: Pick<SceneDoc, 'objects'>, id: string | undefined | null): CharacterObject | undefined {
  if (!id) return undefined;
  const o = doc.objects[id];
  return o?.kind === 'character' ? o : undefined;
}
