import { createDefaultDoc, DEFAULT_BODY, DEFAULT_POSING } from './defaults';
import type {
  BodyParams,
  BodyStyle,
  CameraState,
  CharacterObject,
  LimbId,
  PinEffector,
  PinTarget,
  PosingSettings,
  Quat,
  SceneDoc,
  SceneObject,
  Vec3,
} from './types';
import { HUMAN_BONES, type HumanBone } from '../rig/humanBones';

export const CURRENT_SCHEMA = 2;

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isVec3 = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every(isNum);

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
};

export type ParseResult =
  | { ok: true; doc: SceneDoc; migrated: boolean }
  | { ok: false; reason: string };

const STYLES: readonly BodyStyle[] = ['realistic', 'anime', 'chibi', 'heroic'];
const BONES = new Set<string>(HUMAN_BONES);
const PIN_EFFECTORS = new Set<string>(['leftHand', 'rightHand', 'leftFoot', 'rightFoot']);
const LIMB_IDS = new Set<string>(['leftArm', 'rightArm', 'leftLeg', 'rightLeg']);

function clamp(v: unknown, lo: number, hi: number, fallback: number): number {
  if (!isNum(v)) return fallback;
  return Math.min(hi, Math.max(lo, v));
}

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

function parseBody(raw: unknown): BodyParams {
  const b = isObj(raw) ? raw : {};
  const d = DEFAULT_BODY;
  return {
    sex: clamp(b.sex, 0, 1, d.sex),
    age: clamp(b.age, 0, 1, d.age),
    weight: clamp(b.weight, -1, 1, d.weight),
    muscle: clamp(b.muscle, -1, 1, d.muscle),
    height: clamp(b.height, -1, 1, d.height),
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

function parseCamera(raw: unknown): CameraState {
  const c = isObj(raw) ? raw : {};
  const d = createDefaultDoc().camera;
  let position = vec3(c.position, d.position);
  let target = vec3(c.target, d.target);
  // A camera sitting on its own target cannot look anywhere.
  if (position[0] === target[0] && position[1] === target[1] && position[2] === target[2]) {
    position = [...d.position];
    target = [...d.target];
  }
  return { position, target, fovDeg: clamp(c.fovDeg, 10, 120, d.fovDeg) };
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
    if (!isObj(o) || o.kind !== 'character') return { ok: false, reason: `object ${key} is invalid` };
    const id = typeof o.id === 'string' && o.id ? o.id : key;
    objects[id] = {
      kind: 'character',
      id,
      name: typeof o.name === 'string' ? o.name : id,
      position: vec3(o.position, [0, 0, 0]),
      rotationY: isNum(o.rotationY) ? o.rotationY : 0,
      body: parseBody(o.body),
      pose: parsePose(o.pose),
      poseRootOffset: parseRootOffset(o.poseRootOffset),
      pins: parsePins(o.pins),
      ikPoles: parseIkPoles(o.ikPoles),
    };
  }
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
      posing: parsePosing(data.posing),
    },
  };
}
