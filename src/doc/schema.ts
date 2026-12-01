import { createDefaultDoc, DEFAULT_BODY, DEFAULT_POSING, IDENTITY_ROTATION, UNIT_SCALE } from './defaults';
import type {
  AnimalObject,
  BodyParams,
  BodyStyle,
  CameraState,
  CharacterObject,
  EnvironmentId,
  GroupObject,
  LimbId,
  PinEffector,
  PinTarget,
  PosingSettings,
  PropAttachment,
  PropKind,
  PropObject,
  Quat,
  SceneDoc,
  SceneObject,
  Vec3,
} from './types';
import { ANIMAL_SPECIES, ENVIRONMENT_IDS, PROP_KINDS } from './types';
import { HUMAN_BONES, type HumanBone } from '../rig/humanBones';

export const CURRENT_SCHEMA = 3;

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
      return character;
    }
    case 'prop': {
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
      posing: parsePosing(data.posing),
      environment: parseEnvironment(data.environment),
      grid: typeof data.grid === 'boolean' ? data.grid : true,
    },
  };
}
