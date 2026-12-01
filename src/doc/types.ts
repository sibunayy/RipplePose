import type { HumanBone } from '../rig/humanBones';

export type Vec3 = [number, number, number];
/** Quaternion as x, y, z, w. */
export type Quat = [number, number, number, number];

export type BodyStyle = 'realistic' | 'anime' | 'chibi' | 'heroic';

export interface BodyParams {
  /** 0 female … 1 male */
  sex: number;
  /** 0 child (8y) … 0.4 adult (25y) … 1 elderly (80y) */
  age: number;
  /** -1…1 */
  weight: number;
  /** -1…1 */
  muscle: number;
  /** -1…1 → ±15% */
  height: number;
  /** -1…1 → ×0.85…×1.25 */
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

export interface CharacterObject {
  kind: 'character';
  id: string;
  name: string;
  position: Vec3;
  rotationY: number;
  body: BodyParams;
  /** Local rotations relative to the bind pose; a missing bone means identity. */
  pose: Partial<Record<HumanBone, Quat>>;
  /** Character-root space hips translation for sitting/crouching/lying without mutating stage `position`. */
  poseRootOffset: Vec3;
  /** Pinned IK effectors in character-root local space. */
  pins: Partial<Record<PinEffector, PinTarget>>;
  /** Pole targets per limb in character-root local space. */
  ikPoles: Partial<Record<LimbId, Vec3>>;
}

export type SceneObject = CharacterObject;

export interface CameraState {
  position: Vec3;
  target: Vec3;
  fovDeg: number;
}

export interface SceneDoc {
  schemaVersion: 2;
  objects: Record<string, SceneObject>;
  order: string[];
  camera: CameraState;
  posing: PosingSettings;
}
