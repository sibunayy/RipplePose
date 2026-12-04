import type {
  AnimalSpecies,
  CameraProjection,
  ClothingConfig,
  CharacterExpression,
  ColorGradeState,
  DofState,
  EnvironmentId,
  FramePresetId,
  HairConfig,
  HdriState,
  LightKind,
  LightSpec,
  LightingPresetId,
  LimbId,
  LineArtSettings,
  LookPresetId,
  LookState,
  OverlayState,
  PinEffector,
  PinTarget,
  PropKind,
  Quat,
  SceneDoc,
  Vec3,
  ViewportStyle,
  WearablesConfig,
} from '../doc/types';
import { characterIn } from '../doc/types';
import { DEFAULT_CLOTHING, DEFAULT_WEARABLES, defaultHairForGender } from '../doc/defaults';
import { shareOrDownloadPng } from '../export/quickPng';
import {
  MAX_LIGHTS,
  addLight,
  applyLightingPreset,
  removeLight,
  setAmbientIntensity,
  setHdri,
  updateLight,
} from '../lighting/lightOps';
import { LIGHTING_PRESETS } from '../lighting/presets';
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
  type PostEffectsPatch,
} from '../look/lookOps';
import { LOOK_PRESETS } from '../look/presets';
import type { CustomLookPreset } from '../persist/lookPresets';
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
import { flushAutosaveNow } from '../persist/autosave';
import { attachmentWorldPose, worldTransformToAttachment } from '../scene/attachment';
import { PROP_LIBRARY } from '../scene/props';
import { useScene } from '../store/sceneStore';
import {
  FRAME_PRESET_SIZES,
  MAX_FOCAL_MM,
  MIN_FOCAL_MM,
  orthoHeightFromPerspective,
} from '../viewport/cameraMath';
import { emitLightInteraction, emitViewportMotion, getViewportBridge } from '../viewport/viewportBridge';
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
  isEffectivelyLocked,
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

/** Patches the figure's clothing (top / bottom / outer / colour) in a single undo step. */
export function setClothingAction(patch: Partial<ClothingConfig>, objectId?: string): void {
  const id = resolveCharacterId(objectId);
  if (!id) return;
  useScene.getState().edit((d) => {
    const o = characterIn(d, id);
    if (!o) return;
    o.clothing = { ...DEFAULT_CLOTHING, ...(o.clothing ?? {}), ...patch };
  });
}

/** Replaces the figure's whole outfit with a preset (keeps the current colour if the preset has none). */
export function applyClothingPresetAction(clothing: ClothingConfig, objectId?: string): void {
  const id = resolveCharacterId(objectId);
  if (!id) return;
  useScene.getState().edit((d) => {
    const o = characterIn(d, id);
    if (!o) return;
    o.clothing = {
      top: clothing.top,
      bottom: clothing.bottom,
      outer: clothing.outer,
      color: clothing.color ?? o.clothing?.color ?? DEFAULT_CLOTHING.color,
      // presets are tops + bottoms; shoes stay as they are
      ...(o.clothing?.shoes ? { shoes: o.clothing.shoes, shoesColor: o.clothing.shoesColor } : {}),
    };
  });
}

/** Patches the figure's sculpted hair (style / colour) in a single undo step. */
export function setHairAction(patch: Partial<HairConfig>, objectId?: string): void {
  const id = resolveCharacterId(objectId);
  if (!id) return;
  useScene.getState().edit((d) => {
    const o = characterIn(d, id);
    if (!o) return;
    const base = o.hair ?? defaultHairForGender(o.body.gender);
    o.hair = { ...base, ...patch };
  });
}

/**
 * Sets the figure's facial expression (preset and/or amount). One undo step, or part of an open
 * edit (the amount slider wraps a drag in beginEdit/commitEdit). Neutral removes it.
 */
export function setExpressionAction(patch: Partial<CharacterExpression>, objectId?: string): void {
  const id = resolveCharacterId(objectId);
  if (!id) return;
  useScene.getState().edit((d) => {
    const o = characterIn(d, id);
    if (!o) return;
    const next = { preset: 'neutral' as const, amount: 1, ...(o.expression ?? {}), ...patch };
    next.amount = Math.min(1, Math.max(0, next.amount));
    if (next.preset === 'neutral') delete o.expression;
    else o.expression = next;
  });
}

/** Patches the figure's wearables (glasses / hat / colours) in a single undo step. */
export function setWearablesAction(patch: Partial<WearablesConfig>, objectId?: string): void {
  const id = resolveCharacterId(objectId);
  if (!id) return;
  useScene.getState().edit((d) => {
    const o = characterIn(d, id);
    if (!o) return;
    o.wearables = { ...DEFAULT_WEARABLES, ...(o.wearables ?? {}), ...patch };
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
  if (isEffectivelyLocked(s.doc, id)) {
    notify('Unlock item before deleting');
    return false;
  }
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

/**
 * Deletes all specified unlocked objects (and their subtrees) in a single undo transaction,
 * keeping at least one figure in the scene. Locked items are skipped cleanly.
 */
export function deleteObjectsByIds(ids: string[]): { deleted: number; skippedLocked: number } {
  const s = useScene.getState();
  const uniqueIds = [...new Set(ids)].filter((id) => Boolean(s.doc.objects[id]));
  if (uniqueIds.length === 0) return { deleted: 0, skippedLocked: 0 };

  let skippedLocked = 0;
  const unlockedIds: string[] = [];
  for (const id of uniqueIds) {
    if (isEffectivelyLocked(s.doc, id)) {
      skippedLocked += 1;
    } else {
      unlockedIds.push(id);
    }
  }

  // Drop descendants whose ancestor is already in unlockedIds so we delete each subtree once.
  const unlockedSubtrees = new Map<string, Set<string>>();
  for (const id of unlockedIds) {
    unlockedSubtrees.set(id, new Set(subtreeIds(s.doc, id)));
  }
  const topIds = unlockedIds.filter((id) => {
    for (const [otherId, sub] of unlockedSubtrees) {
      if (otherId !== id && sub.has(id)) return false;
    }
    return true;
  });

  if (topIds.length === 0) {
    if (skippedLocked > 0) {
      notify(`Skipped ${skippedLocked} locked ${skippedLocked === 1 ? 'item' : 'items'}`);
    }
    return { deleted: 0, skippedLocked };
  }

  const removedSet = new Set<string>();
  for (const id of topIds) {
    for (const subId of subtreeIds(s.doc, id)) {
      removedSet.add(subId);
    }
  }

  const removedChars = [...removedSet].filter((oid) => s.doc.objects[oid]?.kind === 'character').length;
  if (removedChars > 0 && countCharacters(s.doc) - removedChars < 1) {
    notify('Keep at least one figure in the scene');
    return { deleted: 0, skippedLocked };
  }

  const firstIdx = Math.min(...topIds.map((id) => s.doc.order.indexOf(id)).filter((i) => i >= 0));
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
    for (const id of topIds) {
      if (d.objects[id]) deleteObject(d, id);
    }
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
      (Number.isFinite(firstIdx) && firstIdx >= 0 ? remaining[Math.min(firstIdx, remaining.length - 1)] : undefined) ??
      remaining[0] ??
      null;
    next.setActiveObject(fallback);
  }

  if (skippedLocked > 0) {
    notify(`Deleted ${topIds.length}; skipped ${skippedLocked} locked`);
  }
  return { deleted: topIds.length, skippedLocked };
}

/** Duplicates all specified objects (respecting the character cap) in a single undo transaction. */
export function duplicateObjectsByIds(ids: string[]): string[] {
  const s = useScene.getState();
  const uniqueIds = [...new Set(ids)].filter((id) => Boolean(s.doc.objects[id]));
  if (uniqueIds.length === 0) return [];

  const addedChars = uniqueIds.reduce(
    (sum, id) => sum + subtreeIds(s.doc, id).filter((oid) => s.doc.objects[oid]?.kind === 'character').length,
    0,
  );
  if (addedChars > 0 && countCharacters(s.doc) + addedChars > MAX_CHARACTERS) {
    notify(`A scene holds up to ${MAX_CHARACTERS} characters`);
    return [];
  }

  const created: string[] = [];
  s.edit((d) => {
    for (const id of uniqueIds) {
      const copyId = duplicateObject(d, id);
      if (copyId) created.push(copyId);
    }
  });
  if (created.length === 0) return [];
  const next = useScene.getState();
  next.select(null);
  next.setActiveObject(created[created.length - 1]!);
  return created;
}

/** Sets visibility for all specified objects in a single undo transaction. */
export function setObjectsVisible(ids: string[], visible: boolean): void {
  const s = useScene.getState();
  const valid = [...new Set(ids)].filter((id) => Boolean(s.doc.objects[id]));
  if (valid.length === 0) return;
  s.edit((d) => {
    for (const id of valid) {
      if (d.objects[id]) setVisible(d, id, visible);
    }
  });
}

/** Sets lock state for all specified objects in a single undo transaction. */
export function setObjectsLocked(ids: string[], locked: boolean): void {
  const s = useScene.getState();
  const valid = [...new Set(ids)].filter((id) => Boolean(s.doc.objects[id]));
  if (valid.length === 0) return;
  const sub = new Set<string>();
  if (locked) {
    for (const id of valid) {
      for (const sid of subtreeIds(s.doc, id)) sub.add(sid);
    }
  }
  s.edit((d) => {
    for (const id of valid) {
      if (d.objects[id]) setLocked(d, id, locked);
    }
  });
  if (locked) {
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

/** Enters tap-a-hand attachment mode for `propId`. */
export function beginAttachProp(propId: string): void {
  const prop = useScene.getState().doc.objects[propId];
  if (!prop || prop.kind !== 'prop') return;
  useUi.getState().setAttachingPropId(propId);
  notify('Tap a hand (or any joint) on any figure to attach');
}

/** "leftHand" → "Left Hand" for toasts and badges. */
export function jointLabel(bone: string): string {
  const spaced = bone.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/**
 * Attaches `propId` to `joint` on ANY character (`targetId`), in one undo step, and saves straight
 * away so the attachment survives Safari suspending the PWA before the autosave debounce fires.
 * `snapToGrip` (default true) seats the prop in the hand's grip socket; `false` keeps it exactly
 * where it currently appears in the world.
 */
export function attachPropAction(
  propId: string,
  targetId: string,
  joint: HumanBone,
  opts?: { snapToGrip?: boolean },
): boolean {
  const s = useScene.getState();
  const prop = s.doc.objects[propId];
  const target = s.doc.objects[targetId];
  if (!prop || prop.kind !== 'prop' || !target || target.kind !== 'character') return false;

  let override: { localPosition: Vec3; localQuat: Quat } | undefined;
  if (opts?.snapToGrip === false) {
    const bone = getViewportBridge()?.getBoneWorldMatrix(targetId, joint) ?? null;
    if (bone) {
      const world = prop.attachment
        ? (() => {
            const prev = getViewportBridge()?.getBoneWorldMatrix(prop.attachment!.objectId, prop.attachment!.bone);
            return prev ? attachmentWorldPose(prev, prop.attachment!) : null;
          })()
        : { position: prop.position, rotation: prop.rotation };
      if (world) override = worldTransformToAttachment(bone, world.position, world.rotation);
    }
  }

  let ok = false;
  s.edit((d) => {
    ok = attachPropToBone(d, propId, targetId, joint, override);
  });
  if (!ok) return false;

  useUi.getState().setAttachingPropId(null);
  const next = useScene.getState();
  next.select(null);
  next.setActiveObject(propId);
  notify(`Attached ${prop.name} to ${target.name} · ${jointLabel(joint)}`);
  flushAutosaveNow();
  return true;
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
  const bone: HumanBone =
    prop.prop === 'custom' ? 'rightHand' : (PROP_LIBRARY[prop.prop].grip?.preferredBone ?? 'rightHand');
  let ok = false;
  s.edit((d) => {
    ok = attachPropToBone(d, propId, charId, bone);
  });
  if (!ok) return false;
  useUi.getState().setAttachingPropId(null);
  const next = useScene.getState();
  next.select(null);
  next.setActiveObject(propId);
  notify(`Attached to ${jointLabel(bone)}`);
  flushAutosaveNow();
  return true;
}

/** Detaches `propId` while keeping its live world-space position and orientation, and saves at once. */
export function detachPropAction(propId: string): boolean {
  return detachPropById(propId);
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
  flushAutosaveNow();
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

/* ---------- Phase 4 lighting & camera actions (all single-undo-step) ---------- */

const clampNum = (v: number, lo: number, hi: number, fallback: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback;

/** Applies a lighting preset, selects its first light, and shows its name. */
export function applyLightingPresetAction(presetId: LightingPresetId): void {
  useScene.getState().edit((d) => {
    applyLightingPreset(d, presetId);
  });
  const firstId = useScene.getState().doc.lighting.lights[0]?.id ?? null;
  useUi.getState().setSelectedLightId(firstId);
  notify(LIGHTING_PRESETS[presetId].name);
}

/** Updates a single light in one undo step. */
export function updateLightAction(lightId: string, patch: Partial<Omit<LightSpec, 'id'>>): void {
  useScene.getState().edit((d) => {
    updateLight(d, lightId, patch);
  });
}

/** Begins a continuous light slider drag transaction. */
export function beginLightSliderEdit(): void {
  emitViewportMotion(true);
  useScene.getState().beginEdit();
}

/** Applies an intermediate light slider value inside an open transaction (or standalone). */
export function editLightSlider(lightId: string, patch: Partial<Omit<LightSpec, 'id'>>): void {
  useScene.getState().edit((d) => {
    updateLight(d, lightId, patch);
  });
}

/** Commits an open light slider drag transaction as one undo step. */
export function commitLightSliderEdit(label: string): void {
  emitViewportMotion(false);
  useScene.getState().commitEdit(label);
}

/** Drops DPR and shadow blur overhead during an active light drag or light-slider drag. */
export function beginLightDragInteraction(): void {
  emitViewportMotion(true);
  emitLightInteraction(true);
}

/** Restores full DPR and full-quality shadow blur after a light drag or light-slider drag. */
export function endLightDragInteraction(): void {
  emitViewportMotion(false);
  emitLightInteraction(false);
}

/** Adds a light up to MAX_LIGHTS (8), selects it, and toasts if at cap. */
export function addLightAction(kind?: LightKind): string | null {
  const s = useScene.getState();
  if (s.doc.lighting.lights.length >= MAX_LIGHTS) {
    notify(`Up to ${MAX_LIGHTS} lights per scene`);
    return null;
  }
  let createdId: string | null = null;
  s.edit((d) => {
    const created = addLight(d, kind);
    createdId = created?.id ?? null;
  });
  if (createdId) {
    useUi.getState().setSelectedLightId(createdId);
  }
  return createdId;
}

/** Removes a light and selects a remaining light if the active one was removed. */
export function removeLightAction(lightId: string): boolean {
  let removed = false;
  useScene.getState().edit((d) => {
    removed = removeLight(d, lightId);
  });
  if (!removed) return false;
  const ui = useUi.getState();
  if (ui.selectedLightId === lightId) {
    const fallback = useScene.getState().doc.lighting.lights[0]?.id ?? null;
    ui.setSelectedLightId(fallback);
    if (!fallback && ui.canvasTool === 'dragLight') {
      ui.setCanvasTool('pose');
    }
  }
  return true;
}

/** Updates HDRI sky settings in one undo step. */
export function setHdriAction(patch: Partial<HdriState>): void {
  useScene.getState().edit((d) => {
    setHdri(d, patch);
  });
}

/** Updates base ambient fill intensity in one undo step. */
export function setAmbientIntensityAction(intensity: number): void {
  useScene.getState().edit((d) => {
    setAmbientIntensity(d, intensity);
  });
}

/** Toggles Drag-to-Light mode, ensuring a valid light is selected. */
export function toggleDragToLightAction(): void {
  const ui = useUi.getState();
  if (ui.canvasTool === 'dragLight') {
    ui.setCanvasTool('pose');
    return;
  }
  const lights = useScene.getState().doc.lighting.lights;
  if (lights.length === 0) {
    notify('Add a light first');
    return;
  }
  const hasSelected = Boolean(ui.selectedLightId && lights.some((l) => l.id === ui.selectedLightId));
  if (!hasSelected) {
    ui.setSelectedLightId(lights[0]!.id);
  }
  ui.setCanvasTool('dragLight');
}

/** Sets the camera focal length (14–200 mm) in one undo step. */
export function setFocalLengthAction(mm: number): void {
  useScene.getState().edit((d) => {
    d.camera.focalLengthMm = clampNum(mm, MIN_FOCAL_MM, MAX_FOCAL_MM, d.camera.focalLengthMm);
  });
}

/** Switches between Perspective and Orthographic projection seamlessly in one undo step. */
export function setCameraProjectionAction(projection: CameraProjection): void {
  useScene.getState().edit((d) => {
    if (projection === 'orthographic' && d.camera.projection === 'perspective') {
      const dist = Math.hypot(
        d.camera.position[0] - d.camera.target[0],
        d.camera.position[1] - d.camera.target[1],
        d.camera.position[2] - d.camera.target[2],
      );
      d.camera.orthoHeight = orthoHeightFromPerspective(dist, d.camera.focalLengthMm);
    }
    d.camera.projection = projection;
  });
  if (projection === 'orthographic' && useUi.getState().canvasTool === 'tapFocus') {
    useUi.getState().setCanvasTool('pose');
  }
}

/** Sets the orthographic framing height (0.3–30 m) in one undo step. */
export function setOrthoHeightAction(height: number): void {
  useScene.getState().edit((d) => {
    d.camera.orthoHeight = clampNum(height, 0.3, 30, d.camera.orthoHeight);
  });
}

/** Sets the canvas frame preset (and updates dimensions for standard presets) in one undo step. */
export function setFramePresetAction(preset: FramePresetId): void {
  useScene.getState().edit((d) => {
    d.camera.frame.preset = preset;
    if (preset !== 'free' && preset !== 'custom') {
      const sz = FRAME_PRESET_SIZES[preset];
      d.camera.frame.widthPx = sz.widthPx;
      d.camera.frame.heightPx = sz.heightPx;
    }
  });
}

/** Sets custom frame dimensions (256–8192 px) and switches preset to 'custom' in one undo step. */
export function setCustomFrameSizeAction(widthPx: number, heightPx: number): void {
  useScene.getState().edit((d) => {
    d.camera.frame.preset = 'custom';
    d.camera.frame.widthPx = Math.round(clampNum(widthPx, 256, 8192, d.camera.frame.widthPx));
    d.camera.frame.heightPx = Math.round(clampNum(heightPx, 256, 8192, d.camera.frame.heightPx));
  });
}

/** Toggles a composition overlay guide in one undo step. */
export function toggleOverlayAction(key: keyof OverlayState): void {
  useScene.getState().edit((d) => {
    d.camera.overlays[key] = !d.camera.overlays[key];
  });
}

/** Updates depth-of-field settings in one undo step. */
export function setDofAction(patch: Partial<DofState>): void {
  useScene.getState().edit((d) => {
    if (patch.enabled !== undefined) d.camera.dof.enabled = Boolean(patch.enabled);
    if (patch.focusDistance !== undefined) {
      d.camera.dof.focusDistance = clampNum(patch.focusDistance, 0.2, 30, d.camera.dof.focusDistance);
    }
    if (patch.aperture !== undefined) {
      d.camera.dof.aperture = clampNum(patch.aperture, 1.4, 16, d.camera.dof.aperture);
    }
    if (patch.rolloff !== undefined) {
      d.camera.dof.rolloff = clampNum(patch.rolloff, 0, 1, d.camera.dof.rolloff ?? 0.5);
    }
  });
}

/** Toggles Tap-to-Focus mode; explains if the camera is currently Orthographic. */
export function toggleTapToFocusAction(): void {
  const ui = useUi.getState();
  if (ui.canvasTool === 'tapFocus') {
    ui.setCanvasTool('pose');
    return;
  }
  if (useScene.getState().doc.camera.projection === 'orthographic') {
    notify('Depth of field works in Perspective view');
    return;
  }
  ui.setCanvasTool('tapFocus');
}

export const MAX_BOOKMARKS = 12;

/** Saves the current Shot (or Free) camera view as a bookmark in one undo step. */
export function saveCameraBookmarkAction(name?: string): string | null {
  const s = useScene.getState();
  if (s.doc.camera.bookmarks.length >= MAX_BOOKMARKS) {
    notify(`Up to ${MAX_BOOKMARKS} saved views`);
    return null;
  }
  const ui = useUi.getState();
  const src = ui.cameraMode === 'free' && ui.freeCamera ? ui.freeCamera : s.doc.camera;

  const existingIds = new Set(s.doc.camera.bookmarks.map((b) => b.id));
  const existingNames = new Set(s.doc.camera.bookmarks.map((b) => b.name));
  let idx = s.doc.camera.bookmarks.length + 1;
  while (existingNames.has(`View ${idx}`)) idx++;
  const finalName = name?.trim() || `View ${idx}`;

  let n = 1;
  while (existingIds.has(`view-${n}`)) n++;
  const id = `view-${n}`;

  s.edit((d) => {
    d.camera.bookmarks.push({
      id,
      name: finalName,
      position: [src.position[0], src.position[1], src.position[2]],
      target: [src.target[0], src.target[1], src.target[2]],
      focalLengthMm: d.camera.focalLengthMm,
      projection: d.camera.projection,
      orthoHeight: src.orthoHeight,
    });
  });
  notify(`Saved ${finalName}`);
  return id;
}

/** Switches to Shot mode and restores a saved camera bookmark in one undo step. */
export function applyCameraBookmarkAction(id: string): void {
  const exists = useScene.getState().doc.camera.bookmarks.some((b) => b.id === id);
  if (!exists) return;
  useScene.getState().edit((d) => {
    const b = d.camera.bookmarks.find((item) => item.id === id);
    if (!b) return;
    d.camera.position = [b.position[0], b.position[1], b.position[2]];
    d.camera.target = [b.target[0], b.target[1], b.target[2]];
    d.camera.focalLengthMm = b.focalLengthMm;
    d.camera.projection = b.projection;
    d.camera.orthoHeight = b.orthoHeight;
  });
  useUi.getState().setCameraMode('shot');
}

/** Renames a saved camera bookmark in one undo step. */
export function renameCameraBookmarkAction(id: string, name: string): void {
  const trimmed = name.trim();
  if (!trimmed) return;
  useScene.getState().edit((d) => {
    const b = d.camera.bookmarks.find((item) => item.id === id);
    if (b) b.name = trimmed;
  });
}

/** Deletes a saved camera bookmark in one undo step. */
export function deleteCameraBookmarkAction(id: string): void {
  useScene.getState().edit((d) => {
    const idx = d.camera.bookmarks.findIndex((item) => item.id === id);
    if (idx !== -1) d.camera.bookmarks.splice(idx, 1);
  });
}

/** Switches between Shot Camera and Free Camera preview mode. */
export function setCameraModeAction(mode: 'shot' | 'free'): void {
  const ui = useUi.getState();
  if (mode === 'free' && !ui.freeCamera) {
    const cam = useScene.getState().doc.camera;
    ui.setFreeCamera({
      position: [cam.position[0], cam.position[1], cam.position[2]],
      target: [cam.target[0], cam.target[1], cam.target[2]],
      orthoHeight: cam.orthoHeight,
    });
  }
  ui.setCameraMode(mode);
}

/** Copies the Free Camera view into the Shot Camera in one undo step and returns to Shot mode. */
export function matchShotToFreeAction(): void {
  const ui = useUi.getState();
  const free = ui.freeCamera;
  if (free) {
    useScene.getState().edit((d) => {
      d.camera.position = [free.position[0], free.position[1], free.position[2]];
      d.camera.target = [free.target[0], free.target[1], free.target[2]];
      d.camera.orthoHeight = free.orthoHeight;
    });
  }
  ui.setCameraMode('shot');
  notify('Shot camera updated');
}

/* ---------- Phase 5 Look & Quick Save PNG actions ---------- */

/** Switches the viewport rendering style in one undo step. */
export function setViewportStyleAction(style: ViewportStyle): void {
  useScene.getState().edit((d) => {
    setViewportStyle(d, style);
  });
}

/** Applies a built-in Look preset in one undo step and announces it. */
export function applyLookPresetAction(presetId: LookPresetId): void {
  useScene.getState().edit((d) => {
    applyLookPreset(d, presetId);
  });
  notify(`${LOOK_PRESETS[presetId].label} look`);
}

/** Applies a user-saved custom Look preset in one undo step and announces it. */
export function applyCustomLookAction(preset: CustomLookPreset): void {
  useScene.getState().edit((d) => {
    applyCustomLook(d, preset.look);
  });
  notify(preset.name);
}

/** Updates top-level Look settings in one undo step. */
export function updateLookAction(patch: Partial<LookState>): void {
  useScene.getState().edit((d) => {
    updateLook(d, patch);
  });
}

/** Updates Line Art settings in one undo step. */
export function updateLineArtAction(patch: Partial<LineArtSettings>): void {
  useScene.getState().edit((d) => {
    updateLineArt(d, patch);
  });
}

/** Updates Colour Grading settings in one undo step. */
export function updateColorGradeAction(patch: Partial<ColorGradeState>): void {
  useScene.getState().edit((d) => {
    updateColorGrade(d, patch);
  });
}

/** Updates post-processing effect settings in one undo step. */
export function updatePostEffectsAction(patch: PostEffectsPatch): void {
  useScene.getState().edit((d) => {
    updatePostEffects(d, patch);
  });
}

/** Begins a continuous Look slider drag transaction. */
export function beginLookSliderEdit(_label?: string): void {
  useScene.getState().beginEdit();
}

/** Applies an intermediate Look slider value inside an open transaction (or standalone). */
export function editLookSlider(fn: (doc: SceneDoc) => void): void {
  useScene.getState().edit(fn);
}

/** Commits an open Look slider drag transaction as one undo step. */
export function commitLookSliderEdit(label: string): void {
  useScene.getState().commitEdit(label);
}

/** Resets all Look settings back to Studio Clean in one undo step. */
export function resetLookAction(): void {
  useScene.getState().edit((d) => {
    resetLook(d);
  });
  notify('Studio Clean look');
}

/** Resets only the colour grading sliders in one undo step. */
export function resetColorGradeAction(): void {
  useScene.getState().edit((d) => {
    resetColorGrade(d);
  });
  notify('Colour grade reset');
}

/** Captures the active viewfinder frame as a PNG and shares or downloads it. */
export async function saveQuickPngAction(opts?: { transparent?: boolean }): Promise<void> {
  const ui = useUi.getState();
  if (ui.exportingPng) return;
  const transparent = opts?.transparent ?? ui.transparentPng;
  ui.setExportingPng(true);
  try {
    const bridge = getViewportBridge();
    const result = bridge?.capturePng ? await bridge.capturePng({ transparent }) : null;
    if (!result) {
      notify("Viewport isn't ready yet");
      return;
    }
    const outcome = await shareOrDownloadPng(result.blob);
    if (outcome === 'shared') notify('PNG shared');
    else if (outcome === 'downloaded') notify('PNG saved');
  } catch {
    notify('Could not save PNG');
  } finally {
    useUi.getState().setExportingPng(false);
  }
}
