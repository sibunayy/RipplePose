import type {
  AnimalSpecies,
  EnvironmentId,
  LimbId,
  PinEffector,
  PinTarget,
  PropKind,
  Quat,
  Vec3,
} from '../doc/types';
import { characterIn } from '../doc/types';
import type { HumanBone } from '../rig/humanBones';
import { clampPose } from '../rig/jointLimits';
import {
  applyHandPose,
  mirrorPose,
  mirrorQuat,
  resetFullPose,
  resetJoint,
  resetLimb,
} from '../rig/poseOps';
import { attachmentWorldPose } from '../scene/attachment';
import { PROP_LIBRARY } from '../scene/props';
import { useScene } from '../store/sceneStore';
import { getViewportBridge } from '../viewport/viewportBridge';
import { notify } from './notify';
import { useUi } from './uiStore';
import {
  MAX_CHARACTERS,
  addAnimal,
  addCharacter,
  addProp,
  attachPropToBone,
  countCharacters,
  deleteObject,
  detachProp,
  duplicateObject,
  groupObjects,
  renameObject,
  setEnvironment,
  setGridVisible,
  setLocked,
  setVisible,
  subtreeIds,
  ungroupObject,
} from '../doc/objectOps';

/** Shared by the tool rail, bottom toolbar and keyboard shortcuts. */
export const frameCharacter = (): boolean => getViewportBridge()?.frame() ?? false;
/** Frames every figure at once (F when nothing is selected would otherwise frame one). */
export const frameAll = (): boolean => getViewportBridge()?.frameAll() ?? false;
export const undo = () => useScene.getState().undo();
export const redo = () => useScene.getState().redo();

/** Frames as soon as the new figure is mounted (a store update mounts the mannequin a tick later). */
function frameWhenMounted(tries = 10): void {
  if (frameAll() || tries <= 0) return;
  requestAnimationFrame(() => frameWhenMounted(tries - 1));
}

/** Adds a figure, selects it for the panels and frames the stage. Null when the scene is full. */
export function addCharacterToScene(): string | null {
  const s = useScene.getState();
  if (countCharacters(s.doc) >= MAX_CHARACTERS) {
    notify(`A scene holds up to ${MAX_CHARACTERS} characters`);
    return null;
  }
  const created: string[] = [];
  s.edit((d) => {
    created.push(addCharacter(d));
  });
  const id = created[0] ?? null;
  if (!id) return null;
  useScene.getState().setActiveObject(id);
  requestAnimationFrame(() => frameWhenMounted());
  return id;
}

/** Copies the figure the panels are acting on, in one undo step. */
export function duplicateActiveCharacter(): string | null {
  const s = useScene.getState();
  const source = characterIn(s.doc, s.selection?.objectId ?? s.activeObjectId ?? s.doc.order[0]);
  if (!source) return null;
  if (countCharacters(s.doc) >= MAX_CHARACTERS) {
    notify(`A scene holds up to ${MAX_CHARACTERS} characters`);
    return null;
  }
  const created: string[] = [];
  s.edit((d) => {
    const copy = duplicateObject(d, source.id);
    if (copy) created.push(copy);
  });
  const id = created[0] ?? null;
  if (id) useScene.getState().setActiveObject(id);
  return id;
}

/**
 * Deletes the figure the panels are acting on (and, later, whatever it groups). The last figure
 * stays: an empty stage has nothing to pose and no panel target.
 */
export function deleteActiveCharacter(): boolean {
  const s = useScene.getState();
  const target = characterIn(s.doc, s.selection?.objectId ?? s.activeObjectId ?? s.doc.order[0]);
  if (!target) return false;
  if (countCharacters(s.doc) <= 1) {
    notify('Keep at least one figure in the scene');
    return false;
  }
  s.edit((d) => {
    deleteObject(d, target.id);
  });
  const next = useScene.getState();
  next.select(null);
  if (next.activeObjectId === target.id) {
    next.setActiveObject(next.doc.order.find((id) => characterIn(next.doc, id)) ?? null);
  }
  return true;
}

const isApple = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);
/** Shortcut hint for tooltips, e.g. mod('Z') → "⌘Z" or "Ctrl+Z". */
export const mod = (key: string, shift = false) =>
  isApple ? `${shift ? '⇧' : ''}⌘${key}` : `Ctrl+${shift ? 'Shift+' : ''}${key}`;

const cleanZero = (n: number): number => (n === 0 ? 0 : n);

const MIRROR_PIN: Record<PinEffector, PinEffector> = {
  leftHand: 'rightHand',
  rightHand: 'leftHand',
  leftFoot: 'rightFoot',
  rightFoot: 'leftFoot',
};

const MIRROR_LIMB: Record<LimbId, LimbId> = {
  leftArm: 'rightArm',
  rightArm: 'leftArm',
  leftLeg: 'rightLeg',
  rightLeg: 'leftLeg',
};

function resolveCharacterId(objectId?: string): string | undefined {
  const s = useScene.getState();
  if (objectId && characterIn(s.doc, objectId)) return objectId;
  const selected = s.selection?.objectId;
  if (selected && characterIn(s.doc, selected)) return selected;
  if (s.activeObjectId && characterIn(s.doc, s.activeObjectId)) return s.activeObjectId;
  return s.doc.order.find((id) => characterIn(s.doc, id));
}

/** Mirrors pose, root offset, pins, and IK poles across X=0 in a single undo step. */
export function mirrorCharacterPose(objectId?: string): void {
  const id = resolveCharacterId(objectId);
  if (!id) return;
  useScene.getState().edit((d) => {
    const o = characterIn(d, id);
    if (!o) return;
    const mirrored = mirrorPose(o.pose, o.poseRootOffset);
    o.pose = mirrored.pose;
    o.poseRootOffset = mirrored.rootOffset;

    const nextPins: Partial<Record<PinEffector, PinTarget>> = {};
    for (const eff of ['leftHand', 'rightHand', 'leftFoot', 'rightFoot'] as const) {
      const p = o.pins[eff];
      if (!p) continue;
      nextPins[MIRROR_PIN[eff]] = {
        position: [cleanZero(-p.position[0]), cleanZero(p.position[1]), cleanZero(p.position[2])],
        ...(p.rotation ? { rotation: mirrorQuat(p.rotation) } : {}),
        pinned: p.pinned,
      };
    }
    o.pins = nextPins;

    const nextPoles: Partial<Record<LimbId, Vec3>> = {};
    for (const limb of ['leftArm', 'rightArm', 'leftLeg', 'rightLeg'] as const) {
      const v = o.ikPoles[limb];
      if (!v) continue;
      nextPoles[MIRROR_LIMB[limb]] = [cleanZero(-v[0]), cleanZero(v[1]), cleanZero(v[2])];
    }
    o.ikPoles = nextPoles;
  });
}

/** Copies the active character's pose and root offset into memory. */
export function copyCharacterPose(objectId?: string): void {
  const id = resolveCharacterId(objectId);
  if (!id) return;
  const o = characterIn(useScene.getState().doc, id);
  if (!o) return;
  const pose: Partial<Record<HumanBone, Quat>> = {};
  for (const [bone, q] of Object.entries(o.pose) as [HumanBone, Quat | undefined][]) {
    if (q) pose[bone] = [q[0], q[1], q[2], q[3]];
  }
  useUi.getState().setCopiedPose({
    pose,
    rootOffset: [o.poseRootOffset[0], o.poseRootOffset[1], o.poseRootOffset[2]],
  });
  notify('Pose copied');
}

/** Pastes the copied pose onto the active character in a single undo step. */
export function pasteCharacterPose(objectId?: string): void {
  const copied = useUi.getState().copiedPose;
  if (!copied) return;
  const id = resolveCharacterId(objectId);
  if (!id) return;
  useScene.getState().edit((d) => {
    const o = characterIn(d, id);
    if (!o) return;
    const cloned: Partial<Record<HumanBone, Quat>> = {};
    for (const [bone, q] of Object.entries(copied.pose) as [HumanBone, Quat | undefined][]) {
      if (q) cloned[bone] = [q[0], q[1], q[2], q[3]];
    }
    o.pose = d.posing.jointLimits ? clampPose(cloned) : cloned;
    o.poseRootOffset = [copied.rootOffset[0], copied.rootOffset[1], copied.rootOffset[2]];
  });
  notify('Pose pasted');
}

/** Resets a single joint back to the relaxed starting pose in a single undo step. */
export function resetCharacterJoint(objectId: string, bone: HumanBone): void {
  useScene.getState().edit((d) => {
    const o = characterIn(d, objectId);
    if (!o) return;
    o.pose = resetJoint(o.pose, bone);
  });
}

/** Resets all joints in `bone`'s limb back to the relaxed starting pose in a single undo step. */
export function resetCharacterLimb(objectId: string, bone: HumanBone): void {
  useScene.getState().edit((d) => {
    const o = characterIn(d, objectId);
    if (!o) return;
    o.pose = resetLimb(o.pose, bone);
  });
}

/** Resets the full pose, root offset, pins, and IK poles in a single undo step. */
export function resetCharacterPose(objectId?: string): void {
  const id = resolveCharacterId(objectId);
  if (!id) return;
  useScene.getState().edit((d) => {
    const o = characterIn(d, id);
    if (!o) return;
    const { pose, rootOffset } = resetFullPose();
    o.pose = pose;
    o.poseRootOffset = rootOffset;
    o.pins = {};
    o.ikPoles = {};
  });
}

/** Toggles anatomical joint limits in a single undo step. */
export function toggleJointLimits(): void {
  useScene.getState().edit((d) => {
    d.posing.jointLimits = !d.posing.jointLimits;
  });
}

/** Toggles floor contact in a single undo step. */
export function toggleGroundContact(): void {
  useScene.getState().edit((d) => {
    d.posing.groundContact = !d.posing.groundContact;
  });
}

/** Applies a canonical `left*` finger pose map to the left, right, or both hands in a single undo step. */
export function applyHandPresetToCharacter(
  leftFingers: Partial<Record<HumanBone, Quat>>,
  side: 'left' | 'right' | 'both',
  objectId?: string,
): void {
  const id = resolveCharacterId(objectId);
  if (!id) return;
  useScene.getState().edit((d) => {
    const o = characterIn(d, id);
    if (!o) return;
    o.pose = applyHandPose(o.pose, leftFingers, side);
  });
}

/* ---------- Phase 3 scene actions (all single-undo-step) ---------- */

/** Adds a prop to the stage, selects it, and shows a confirmation toast. */
export function addPropToScene(prop: PropKind): string | null {
  const s = useScene.getState();
  let createdId: string | null = null;
  let createdName = '';
  s.edit((d) => {
    const obj = addProp(d, prop);
    createdId = obj.id;
    createdName = obj.name;
  });
  if (!createdId) return null;
  const next = useScene.getState();
  next.select(null);
  next.setActiveObject(createdId);
  notify(`Added ${createdName}`);
  return createdId;
}

/** Adds an animal to the stage, selects it, and shows a confirmation toast. */
export function addAnimalToScene(species: AnimalSpecies): string | null {
  const s = useScene.getState();
  let createdId: string | null = null;
  let createdName = '';
  s.edit((d) => {
    const obj = addAnimal(d, species);
    createdId = obj.id;
    createdName = obj.name;
  });
  if (!createdId) return null;
  const next = useScene.getState();
  next.select(null);
  next.setActiveObject(createdId);
  notify(`Added ${createdName}`);
  return createdId;
}

/** Duplicates any scene object (respecting the character cap) in a single undo step. */
export function duplicateObjectById(id: string): string | null {
  const s = useScene.getState();
  const src = s.doc.objects[id];
  if (!src) return null;
  const addedChars = subtreeIds(s.doc, id).filter((oid) => s.doc.objects[oid]?.kind === 'character').length;
  if (addedChars > 0 && countCharacters(s.doc) + addedChars > MAX_CHARACTERS) {
    notify(`A scene holds up to ${MAX_CHARACTERS} characters`);
    return null;
  }
  let copyId: string | null = null;
  s.edit((d) => {
    copyId = duplicateObject(d, id);
  });
  if (!copyId) return null;
  const next = useScene.getState();
  next.select(null);
  next.setActiveObject(copyId);
  return copyId;
}

/** Deletes an object (or group subtree) while keeping at least one character in the scene. */
export function deleteObjectById(id: string): boolean {
  const s = useScene.getState();
  if (!s.doc.objects[id]) return false;
  const sub = subtreeIds(s.doc, id);
  const removedChars = sub.filter((oid) => s.doc.objects[oid]?.kind === 'character').length;
  if (removedChars > 0 && countCharacters(s.doc) - removedChars < 1) {
    notify('Keep at least one figure in the scene');
    return false;
  }
  const removedSet = new Set(sub);
  const prevIdx = s.doc.order.indexOf(id);

  const bridge = getViewportBridge();
  const preservedPoses = new Map<string, { position: Vec3; rotation: Vec3 }>();
  if (bridge) {
    for (const o of Object.values(s.doc.objects)) {
      if (o.kind === 'prop' && !removedSet.has(o.id) && o.attachment && removedSet.has(o.attachment.objectId)) {
        const mat = bridge.getBoneWorldMatrix(o.attachment.objectId, o.attachment.bone);
        if (mat) {
          preservedPoses.set(o.id, attachmentWorldPose(mat, o.attachment));
        }
      }
    }
  }

  s.edit((d) => {
    for (const [propId, worldPose] of preservedPoses) {
      detachProp(d, propId, worldPose);
    }
    deleteObject(d, id);
  });

  const ui = useUi.getState();
  if (ui.attachingPropId && removedSet.has(ui.attachingPropId)) {
    ui.setAttachingPropId(null);
  }
  if (ui.selectedIds.some((sid) => removedSet.has(sid))) {
    useUi.setState({ selectedIds: ui.selectedIds.filter((sid) => !removedSet.has(sid)) });
  }
  if (ui.menu && removedSet.has(ui.menu.objectId)) {
    ui.closeMenu();
  }

  const next = useScene.getState();
  if (next.selection && removedSet.has(next.selection.objectId)) {
    next.select(null);
  }
  if (!next.activeObjectId || removedSet.has(next.activeObjectId) || !next.doc.objects[next.activeObjectId]) {
    const remaining = next.doc.order.filter((oid) => Boolean(next.doc.objects[oid]));
    const fallback =
      (prevIdx >= 0 ? remaining[Math.min(prevIdx, remaining.length - 1)] : undefined) ??
      remaining[0] ??
      null;
    next.setActiveObject(fallback);
  }
  return true;
}

/** Toggles an object's visibility in a single undo step. */
export function toggleObjectVisible(id: string): void {
  const s = useScene.getState();
  const obj = s.doc.objects[id];
  if (!obj) return;
  s.edit((d) => {
    const cur = d.objects[id];
    if (cur) setVisible(d, id, !cur.visible);
  });
}

/** Toggles an object's lock state in a single undo step and clears bone selection when locking. */
export function toggleObjectLocked(id: string): void {
  const s = useScene.getState();
  const obj = s.doc.objects[id];
  if (!obj) return;
  const nextLocked = !obj.locked;
  const sub = new Set(subtreeIds(s.doc, id));
  s.edit((d) => {
    const cur = d.objects[id];
    if (cur) setLocked(d, id, !cur.locked);
  });
  if (nextLocked) {
    const next = useScene.getState();
    if (next.selection && sub.has(next.selection.objectId)) {
      next.select(null);
    }
    const ui = useUi.getState();
    if (ui.menu && sub.has(ui.menu.objectId)) {
      ui.closeMenu();
    }
  }
}

/** Renames an object in a single undo step. */
export function renameObjectById(id: string, name: string): void {
  useScene.getState().edit((d) => {
    renameObject(d, id, name);
  });
}

/** Groups >= 2 selected objects into a new GroupObject in a single undo step. */
export function groupSelectedObjects(ids: string[]): string | null {
  const s = useScene.getState();
  const valid = [...new Set(ids)].filter((id) => Boolean(s.doc.objects[id]));
  if (valid.length < 2) return null;
  let groupId: string | null = null;
  s.edit((d) => {
    groupId = groupObjects(d, valid);
  });
  if (!groupId) return null;
  useUi.getState().clearSelectedIds();
  const next = useScene.getState();
  next.select(null);
  next.setActiveObject(groupId);
  notify(`Grouped ${valid.length} items`);
  return groupId;
}

/** Ungroups a GroupObject in a single undo step and selects its first child if any. */
export function ungroupSelectedObject(groupId: string): boolean {
  const s = useScene.getState();
  const group = s.doc.objects[groupId];
  if (!group || group.kind !== 'group') return false;
  const firstChildId = s.doc.order.find((id) => s.doc.objects[id]?.parentId === groupId) ?? null;
  let ok = false;
  s.edit((d) => {
    ok = ungroupObject(d, groupId);
  });
  if (!ok) return false;
  const ui = useUi.getState();
  if (ui.selectedIds.includes(groupId)) {
    useUi.setState({ selectedIds: ui.selectedIds.filter((sid) => sid !== groupId) });
  }
  const next = useScene.getState();
  next.select(null);
  next.setActiveObject(firstChildId ?? next.doc.order[0] ?? null);
  notify('Ungrouped');
  return true;
}

/** Enters tap-a-joint attachment mode for `propId`. */
export function beginAttachProp(propId: string): void {
  const prop = useScene.getState().doc.objects[propId];
  if (!prop || prop.kind !== 'prop') return;
  useUi.getState().setAttachingPropId(propId);
  notify('Tap any joint on a figure to attach');
}

/** Attaches `propId` to its preferred grip bone on `characterId` (or the active character) in one undo step. */
export function quickAttachPropToPreferredBone(propId: string, characterId?: string): boolean {
  const s = useScene.getState();
  const prop = s.doc.objects[propId];
  if (!prop || prop.kind !== 'prop') return false;
  const charId = resolveCharacterId(characterId);
  if (!charId) {
    notify('No figure available to attach to');
    return false;
  }
  const bone: HumanBone = PROP_LIBRARY[prop.prop].grip?.preferredBone ?? 'rightHand';
  let ok = false;
  s.edit((d) => {
    ok = attachPropToBone(d, propId, charId, bone);
  });
  if (!ok) return false;
  useUi.getState().setAttachingPropId(null);
  const next = useScene.getState();
  next.select(null);
  next.setActiveObject(propId);
  notify(`Attached to ${bone}`);
  return true;
}

/** Detaches `propId` while keeping its live world-space position and orientation. */
export function detachPropById(propId: string): boolean {
  const s = useScene.getState();
  const prop = s.doc.objects[propId];
  if (!prop || prop.kind !== 'prop' || !prop.attachment) return false;
  const att = prop.attachment;
  const mat = getViewportBridge()?.getBoneWorldMatrix(att.objectId, att.bone) ?? null;
  const worldPose = mat ? attachmentWorldPose(mat, att) : undefined;
  let ok = false;
  s.edit((d) => {
    ok = detachProp(d, propId, worldPose);
  });
  if (!ok) return false;
  notify('Prop detached');
  return true;
}

/** Sets a prop's clay shade variant in a single undo step. */
export function setPropVariant(propId: string, variant: number): void {
  useScene.getState().edit((d) => {
    const o = d.objects[propId];
    if (o && o.kind === 'prop') o.variant = variant;
  });
}

/** Changes the scene backdrop environment in a single undo step without moving the camera. */
export function setSceneEnvironment(env: EnvironmentId): void {
  useScene.getState().edit((d) => {
    setEnvironment(d, env);
  });
}

/** Toggles the floor reference grid in a single undo step. */
export function toggleSceneGrid(): void {
  useScene.getState().edit((d) => {
    setGridVisible(d, !d.grid);
  });
}

/** Applies a species pose preset to an animal in a single undo step. */
export function applyAnimalPreset(objectId: string, pose: Partial<Record<string, Quat>>, label: string): void {
  useScene.getState().edit((d) => {
    const o = d.objects[objectId];
    if (!o || o.kind !== 'animal') return;
    const nextPose: Partial<Record<string, Quat>> = {};
    for (const [bone, q] of Object.entries(pose)) {
      if (q) nextPose[bone] = [q[0], q[1], q[2], q[3]];
    }
    o.pose = nextPose;
  });
  notify(label);
}

/** Resets an animal's pose to its neutral rest stance in a single undo step. */
export function resetAnimalPose(objectId: string): void {
  useScene.getState().edit((d) => {
    const o = d.objects[objectId];
    if (o && o.kind === 'animal') o.pose = {};
  });
}
