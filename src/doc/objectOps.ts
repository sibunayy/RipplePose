import * as THREE from 'three';
import { DEFAULT_BODY, RELAXED_POSE } from './defaults';
import type {
  AnimalObject,
  AnimalSpecies,
  CharacterObject,
  CustomCharacterAssetRef,
  CustomPropAssetRef,
  EnvironmentId,
  GroupObject,
  PropKind,
  PropObject,
  Quat,
  SceneDoc,
  SceneObject,
  SceneObjectKind,
  Vec3,
} from './types';
import type { HumanBone } from '../rig/humanBones';
import { PROP_LIBRARY } from '../scene/props';
import { socketFor } from '../scene/attachment';

/** Keeps the reference iPad at 60fps and respects the memory rule in PLAN.md. */
export const MAX_CHARACTERS = 6;

/** Id prefix per kind, so ids stay readable in saves and tests. */
const PREFIX: Record<SceneObjectKind, string> = {
  character: 'char',
  prop: 'prop',
  animal: 'animal',
  group: 'group',
};

const KIND_LABEL: Record<SceneObjectKind, string> = {
  character: 'Character',
  prop: 'Prop',
  animal: 'Animal',
  group: 'Group',
};

/** A fresh id that collides with neither the document nor ids already reserved in this edit. */
export function uniqueId(doc: Pick<SceneDoc, 'objects'>, kind: SceneObjectKind, reserved?: ReadonlySet<string>): string {
  const prefix = `${PREFIX[kind]}-`;
  let n = 1;
  while (doc.objects[`${prefix}${n}`] || reserved?.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

export const kindLabel = (kind: SceneObjectKind): string => KIND_LABEL[kind];

/** "Sword copy" from "Sword", and "Sword copy 2" from "Sword copy". */
function copyName(name: string): string {
  const m = /^(.*) copy(?: (\d+))?$/.exec(name);
  if (!m) return `${name} copy`;
  const n = m[2] ? Number(m[2]) + 1 : 2;
  return `${m[1]} copy ${n}`;
}

/** Top-level members first: an id whose ancestor is also selected is reparented by that ancestor. */
function outermostIds(doc: SceneDoc, ids: readonly string[]): string[] {
  const set = new Set(ids);
  return ids.filter((id) => {
    if (!doc.objects[id] || !set.has(id)) return false;
    let cursor = doc.objects[id]!.parentId;
    while (cursor) {
      if (set.has(cursor)) return false;
      cursor = doc.objects[cursor]?.parentId;
    }
    return true;
  });
}

/** The object and every descendant, parents before children. */
export function subtreeIds(doc: SceneDoc, id: string): string[] {
  if (!doc.objects[id]) return [];
  const children = new Map<string, string[]>();
  for (const o of Object.values(doc.objects)) {
    if (!o.parentId) continue;
    const list = children.get(o.parentId) ?? [];
    list.push(o.id);
    children.set(o.parentId, list);
  }
  const out: string[] = [];
  const walk = (cur: string) => {
    out.push(cur);
    for (const child of children.get(cur) ?? []) walk(child);
  };
  walk(id);
  return out;
}

/** Where a newly added character goes: beside the rightmost one, spaced a body-width apart. */
export function nextCharacterPosition(doc: SceneDoc): Vec3 {
  const chars = doc.order.map((id) => doc.objects[id]).filter((o): o is CharacterObject => o?.kind === 'character');
  if (chars.length === 0) return [0, 0, 0];
  const rightmost = chars.reduce((a, b) => (b.position[0] > a.position[0] ? b : a));
  return [Number((rightmost.position[0] + 1.2).toFixed(2)), 0, rightmost.position[2]];
}

export function countCharacters(doc: SceneDoc): number {
  return doc.order.reduce((n, id) => n + (doc.objects[id]?.kind === 'character' ? 1 : 0), 0);
}

export function nextCharacterName(doc: SceneDoc): string {
  let n = 1;
  const taken = new Set(Object.values(doc.objects).map((o) => o.name));
  while (taken.has(`Character ${n}`)) n++;
  return `Character ${n}`;
}

/** Adds a character in its relaxed pose and appends it to the draw order. Returns its id. */
export function addCharacter(doc: SceneDoc, position: Vec3 = nextCharacterPosition(doc)): string {
  const id = uniqueId(doc, 'character');
  const character: CharacterObject = {
    kind: 'character',
    id,
    name: nextCharacterName(doc),
    position: [...position],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    visible: true,
    locked: false,
    body: { ...DEFAULT_BODY },
    pose: { ...RELAXED_POSE },
    poseRootOffset: [0, 0, 0],
    pins: {},
    ikPoles: {},
  };
  doc.objects[id] = character;
  doc.order.push(id);
  return id;
}

/**
 * Adds a custom-imported character (respecting `MAX_CHARACTERS`), placed beside existing
 * characters. Returns its id, or `null` when at the character cap.
 */
export function addCustomCharacter(
  doc: SceneDoc,
  opts: { name?: string; customAsset: CustomCharacterAssetRef },
): string | null {
  if (countCharacters(doc) >= MAX_CHARACTERS) return null;
  const id = uniqueId(doc, 'character');
  const trimmed = opts.name?.trim().slice(0, 60);
  const name = trimmed ? nextLabeledName(doc, trimmed) : nextCharacterName(doc);
  const character: CharacterObject = {
    kind: 'character',
    id,
    name,
    position: nextCharacterPosition(doc),
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    visible: true,
    locked: false,
    body: { ...DEFAULT_BODY },
    pose: { ...RELAXED_POSE },
    poseRootOffset: [0, 0, 0],
    pins: {},
    ikPoles: {},
    customAsset: JSON.parse(JSON.stringify(opts.customAsset)) as CustomCharacterAssetRef,
  };
  doc.objects[id] = character;
  doc.order.push(id);
  return id;
}

/** Deep-copies the object (and a group's descendants) with fresh ids. Returns the new root id. */
export function duplicateObject(doc: SceneDoc, id: string): string | null {
  const src = doc.objects[id];
  if (!src) return null;
  const ids = subtreeIds(doc, id);
  const reserved = new Set<string>();
  const idMap = new Map<string, string>();
  for (const oldId of ids) {
    const obj = doc.objects[oldId]!;
    const newId = uniqueId(doc, obj.kind, reserved);
    reserved.add(newId);
    idMap.set(oldId, newId);
  }

  const newRoot = idMap.get(id)!;
  for (const oldId of ids) {
    // JSON round-trip copies the draft's plain data without touching immer's proxies.
    const copy = JSON.parse(JSON.stringify(doc.objects[oldId])) as SceneObject;
    copy.id = idMap.get(oldId)!;
    copy.name = copyName(copy.name);
    if (copy.parentId) copy.parentId = idMap.get(copy.parentId) ?? copy.parentId;
    if (copy.kind === 'prop' && copy.attachment && idMap.has(copy.attachment.objectId)) {
      copy.attachment.objectId = idMap.get(copy.attachment.objectId)!;
    }
    doc.objects[copy.id] = copy;
  }

  // Duplicates go right after their source in the draw order.
  const at = doc.order.indexOf(id) + 1;
  doc.order.splice(at, 0, newRoot);
  return newRoot;
}

/** Removes the object and its descendants. Returns every removed id. */
export function deleteObject(doc: SceneDoc, id: string): string[] {
  const ids = subtreeIds(doc, id);
  if (ids.length === 0) return [];
  const removedSet = new Set(ids);
  for (const removed of ids) delete doc.objects[removed];
  for (const o of Object.values(doc.objects)) {
    if (o.kind === 'prop' && o.attachment && removedSet.has(o.attachment.objectId)) {
      delete o.attachment;
    }
  }
  doc.order = doc.order.filter((oid) => !removedSet.has(oid));
  return ids;
}

/** Wraps `ids` in a new group at their centroid. Returns the group id, or null if nothing to group. */
export function groupObjects(doc: SceneDoc, ids: readonly string[]): string | null {
  const members = outermostIds(doc, ids);
  if (members.length === 0) return null;
  const groupId = uniqueId(doc, 'group');
  const pts = members.map((id) => doc.objects[id]!.position);
  const centroid: Vec3 = [
    Number((pts.reduce((s, p) => s + p[0], 0) / pts.length).toFixed(4)),
    Number((pts.reduce((s, p) => s + p[1], 0) / pts.length).toFixed(4)),
    Number((pts.reduce((s, p) => s + p[2], 0) / pts.length).toFixed(4)),
  ];
  let n = 1;
  const taken = new Set(Object.values(doc.objects).map((o) => o.name));
  while (taken.has(`Group ${n}`)) n++;
  const group: GroupObject = {
    kind: 'group',
    id: groupId,
    name: `Group ${n}`,
    position: centroid,
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    visible: true,
    locked: false,
  };
  doc.objects[groupId] = group;
  // Children keep their world place: the group sits at their centroid, so offsets are relative.
  for (const id of members) {
    const child = doc.objects[id]!;
    child.position = [
      Number((child.position[0] - centroid[0]).toFixed(4)),
      Number((child.position[1] - centroid[1]).toFixed(4)),
      Number((child.position[2] - centroid[2]).toFixed(4)),
    ];
    child.parentId = groupId;
  }
  const at = Math.max(0, doc.order.indexOf(members[0]!));
  doc.order.splice(at, 0, groupId);
  return groupId;
}

function localMatrix(o: SceneObject, out = new THREE.Matrix4()): THREE.Matrix4 {
  return out.compose(
    new THREE.Vector3(o.position[0], o.position[1], o.position[2]),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rotation[0], o.rotation[1], o.rotation[2], 'XYZ')),
    new THREE.Vector3(o.scale[0], o.scale[1], o.scale[2]),
  );
}

/** World matrix of an object, walking its `parentId` chain. */
export function worldMatrix(doc: SceneDoc, id: string, out = new THREE.Matrix4()): THREE.Matrix4 | null {
  const chain: SceneObject[] = [];
  let cursor: SceneObject | undefined = doc.objects[id];
  if (!cursor) return null;
  while (cursor) {
    chain.push(cursor);
    cursor = cursor.parentId ? doc.objects[cursor.parentId] : undefined;
  }
  out.identity();
  const tmp = new THREE.Matrix4();
  for (let i = chain.length - 1; i >= 0; i--) out.multiply(localMatrix(chain[i]!, tmp));
  return out;
}

/** Undoes a group: children keep their world place and move up to the group's parent. */
export function ungroupObject(doc: SceneDoc, groupId: string): boolean {
  const group = doc.objects[groupId];
  if (!group || group.kind !== 'group') return false;
  const children = Object.values(doc.objects).filter((o) => o.parentId === groupId);
  const groupLocal = localMatrix(group);
  const parentWorld = group.parentId ? worldMatrix(doc, group.parentId) : new THREE.Matrix4();
  const composed = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const euler = new THREE.Euler();

  for (const child of children) {
    // child-in-parent = group-in-parent × child-in-group; the group then disappears.
    composed.multiplyMatrices(parentWorld ?? new THREE.Matrix4(), groupLocal).multiply(localMatrix(child));
    composed.decompose(pos, quat, scl);
    euler.setFromQuaternion(quat, 'XYZ');
    child.position = [pos.x, pos.y, pos.z];
    child.rotation = [euler.x, euler.y, euler.z];
    child.scale = [scl.x, scl.y, scl.z];
    if (group.parentId) child.parentId = group.parentId;
    else delete child.parentId;
  }
  delete doc.objects[groupId];
  doc.order = doc.order.filter((id) => id !== groupId);
  return true;
}

/** World-space position of an object, following its parent chain. */
export function worldPosition(doc: SceneDoc, id: string): Vec3 | null {
  const m = worldMatrix(doc, id);
  if (!m) return null;
  const p = new THREE.Vector3().setFromMatrixPosition(m);
  return [p.x, p.y, p.z];
}

/** Outliner rows in draw order, children nested under their parent. */
export interface TreeRow {
  id: string;
  kind: SceneObjectKind;
  name: string;
  depth: number;
  visible: boolean;
  locked: boolean;
  parentId?: string;
}

export function treeRows(doc: SceneDoc): TreeRow[] {
  const children = new Map<string, string[]>();
  for (const id of doc.order) {
    const parent = doc.objects[id]?.parentId;
    if (!parent) continue;
    const list = children.get(parent) ?? [];
    list.push(id);
    children.set(parent, list);
  }
  const rows: TreeRow[] = [];
  const walk = (id: string, depth: number) => {
    const o = doc.objects[id];
    if (!o) return;
    rows.push({ id, kind: o.kind, name: o.name, depth, visible: o.visible, locked: o.locked, parentId: o.parentId });
    for (const child of children.get(id) ?? []) walk(child, depth + 1);
  };
  for (const id of doc.order) {
    const o = doc.objects[id];
    if (!o || o.parentId) continue;
    walk(id, 0);
  }
  return rows;
}

export function setVisible(doc: SceneDoc, id: string, visible: boolean): void {
  const o = doc.objects[id];
  if (o) o.visible = visible;
}

export function setLocked(doc: SceneDoc, id: string, locked: boolean): void {
  const o = doc.objects[id];
  if (o) o.locked = locked;
}

export function renameObject(doc: SceneDoc, id: string, name: string): void {
  const o = doc.objects[id];
  const trimmed = name.trim().slice(0, 60);
  if (o && trimmed) o.name = trimmed;
}

/** True when the object or any ancestor is hidden. */
export function isEffectivelyHidden(doc: SceneDoc, id: string): boolean {
  let cursor: SceneObject | undefined = doc.objects[id];
  while (cursor) {
    if (!cursor.visible) return true;
    cursor = cursor.parentId ? doc.objects[cursor.parentId] : undefined;
  }
  return false;
}

/** True when the object or any ancestor is locked. */
export function isEffectivelyLocked(doc: SceneDoc, id: string): boolean {
  let cursor: SceneObject | undefined = doc.objects[id];
  while (cursor) {
    if (cursor.locked) return true;
    cursor = cursor.parentId ? doc.objects[cursor.parentId] : undefined;
  }
  return false;
}

const SCALE_MIN = 0.05;
const SCALE_MAX = 20;

const ANIMAL_LABEL: Record<AnimalSpecies, string> = {
  cat: 'Cat',
  dog: 'Dog',
  bird: 'Bird',
  horse: 'Horse',
};

function nextLabeledName(doc: SceneDoc, base: string): string {
  const taken = new Set(Object.values(doc.objects).map((o) => o.name));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

function nextNumberedName(doc: SceneDoc, base: string): string {
  const taken = new Set(Object.values(doc.objects).map((o) => o.name));
  let n = 1;
  while (taken.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

function nextFloorPosition(doc: SceneDoc, stepX: number, baseY = 0): Vec3 {
  const placed = doc.order
    .map((id) => doc.objects[id])
    .filter((o): o is SceneObject => !!o && !(o.kind === 'prop' && o.attachment));
  if (placed.length === 0) return [0, baseY, 0];
  const rightmost = placed.reduce((a, b) => (b.position[0] > a.position[0] ? b : a));
  return [Number((rightmost.position[0] + stepX).toFixed(2)), baseY, rightmost.position[2]];
}

function finiteVec3(next: Vec3, fallback: Vec3): Vec3 {
  return [
    Number.isFinite(next[0]) ? next[0] : fallback[0],
    Number.isFinite(next[1]) ? next[1] : fallback[1],
    Number.isFinite(next[2]) ? next[2] : fallback[2],
  ];
}

function clampScale(n: number): number {
  return Math.min(SCALE_MAX, Math.max(SCALE_MIN, n));
}

/** Adds a prop of kind `prop` to the scene (auto-named and placed on the floor) and returns it. */
export function addProp(doc: SceneDoc, prop: PropKind, position?: Vec3): PropObject {
  const spec = PROP_LIBRARY[prop];
  const id = uniqueId(doc, 'prop');
  const pos: Vec3 = position
    ? finiteVec3(position, spec.defaultPosition)
    : nextFloorPosition(doc, 0.7, spec.defaultPosition[1]);
  const obj: PropObject = {
    kind: 'prop',
    id,
    name: nextLabeledName(doc, spec.label),
    prop,
    variant: 0,
    position: pos,
    rotation: [0, 0, 0],
    scale: [...spec.defaultScale],
    visible: true,
    locked: false,
  };
  doc.objects[id] = obj;
  doc.order.push(id);
  return obj;
}

/** Adds an imported custom prop (`prop: 'custom'`) to the scene and returns its id. */
export function addCustomProp(
  doc: SceneDoc,
  opts: { name?: string; customAsset: CustomPropAssetRef },
): string {
  const id = uniqueId(doc, 'prop');
  const trimmed = opts.name?.trim().slice(0, 60);
  const name = nextLabeledName(doc, trimmed || 'Custom Prop');
  const obj: PropObject = {
    kind: 'prop',
    id,
    name,
    prop: 'custom',
    variant: 0,
    position: nextFloorPosition(doc, 0.7, 0),
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    visible: true,
    locked: false,
    customAsset: JSON.parse(JSON.stringify(opts.customAsset)) as CustomPropAssetRef,
  };
  doc.objects[id] = obj;
  doc.order.push(id);
  return id;
}

/** Adds an animal of `species` to the scene and returns it. */
export function addAnimal(doc: SceneDoc, species: AnimalSpecies, position?: Vec3): AnimalObject {
  const id = uniqueId(doc, 'animal');
  const pos: Vec3 = position ? finiteVec3(position, [0, 0, 0]) : nextFloorPosition(doc, 0.9, 0);
  const obj: AnimalObject = {
    kind: 'animal',
    id,
    name: nextLabeledName(doc, ANIMAL_LABEL[species]),
    species,
    position: pos,
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    visible: true,
    locked: false,
    pose: {},
  };
  doc.objects[id] = obj;
  doc.order.push(id);
  return obj;
}

/** Adds an empty group to the scene and returns it. */
export function addGroup(doc: SceneDoc, name?: string): GroupObject {
  const id = uniqueId(doc, 'group');
  const trimmed = name?.trim().slice(0, 60);
  const group: GroupObject = {
    kind: 'group',
    id,
    name: trimmed || nextNumberedName(doc, 'Group'),
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    visible: true,
    locked: false,
  };
  doc.objects[id] = group;
  doc.order.push(id);
  return group;
}

/**
 * Updates an object's position, rotation, and/or scale.
 * Refuses when effectively locked, clamps scale to `[0.05, 20]`, and ensures finite numbers.
 */
export function setObjectTransform(
  doc: SceneDoc,
  id: string,
  patch: { position?: Vec3; rotation?: Vec3; scale?: Vec3 },
): boolean {
  const o = doc.objects[id];
  if (!o || isEffectivelyLocked(doc, id)) return false;
  if (patch.position) o.position = finiteVec3(patch.position, o.position);
  if (patch.rotation) o.rotation = finiteVec3(patch.rotation, o.rotation);
  if (patch.scale) {
    const s = finiteVec3(patch.scale, o.scale);
    o.scale = [clampScale(s[0]), clampScale(s[1]), clampScale(s[2])];
  }
  return true;
}

/**
 * Attaches a prop to a character's `bone`, snapping via `overrideLocal` or `socketFor`.
 * Clears `parentId` so group transforms do not double-apply with bone attachment.
 */
export function attachPropToBone(
  doc: SceneDoc,
  propId: string,
  characterId: string,
  bone: HumanBone,
  overrideLocal?: { localPosition: Vec3; localQuat: Quat },
): boolean {
  const prop = doc.objects[propId];
  const target = doc.objects[characterId];
  if (!prop || prop.kind !== 'prop' || !target || target.kind !== 'character') return false;
  const socket = overrideLocal ?? socketFor(prop.prop, bone);
  prop.attachment = {
    objectId: characterId,
    bone,
    localPosition: [...socket.localPosition],
    localQuat: [...socket.localQuat],
  };
  if (prop.parentId) delete prop.parentId;
  return true;
}

/**
 * Detaches a prop from its bone, optionally writing `worldTransform` into its `position`/`rotation`
 * so it stays at the exact world pose where it appeared.
 */
export function detachProp(
  doc: SceneDoc,
  propId: string,
  worldTransform?: { position: Vec3; rotation: Vec3 },
): boolean {
  const prop = doc.objects[propId];
  if (!prop || prop.kind !== 'prop' || !prop.attachment) return false;
  delete prop.attachment;
  if (worldTransform) {
    prop.position = finiteVec3(worldTransform.position, prop.position);
    prop.rotation = finiteVec3(worldTransform.rotation, prop.rotation);
  }
  return true;
}

export function setEnvironment(doc: SceneDoc, environment: EnvironmentId): void {
  doc.environment = environment;
}

export function setGridVisible(doc: SceneDoc, grid: boolean): void {
  doc.grid = grid;
}
