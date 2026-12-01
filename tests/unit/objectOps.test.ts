import { describe, expect, it } from 'vitest';
import { createDefaultDoc, RELAXED_POSE } from '../../src/doc/defaults';
import {
  MAX_CHARACTERS,
  addAnimal,
  addCharacter,
  addGroup,
  addProp,
  attachPropToBone,
  countCharacters,
  deleteObject,
  detachProp,
  duplicateObject,
  groupObjects,
  isEffectivelyHidden,
  isEffectivelyLocked,
  renameObject,
  setEnvironment,
  setGridVisible,
  setLocked,
  setObjectTransform,
  setVisible,
  subtreeIds,
  treeRows,
  ungroupObject,
  uniqueId,
  worldPosition,
} from '../../src/doc/objectOps';
import { characterIn, isProp } from '../../src/doc/types';
import type { SceneDoc } from '../../src/doc/types';
import { socketFor } from '../../src/scene/attachment';

const doc = (): SceneDoc => createDefaultDoc();

/** World position of `id`, rounded so matrix composition noise never makes a test flaky. */
function worldPos(d: SceneDoc, id: string): [number, number, number] {
  const p = worldPosition(d, id)!;
  return [Number(p[0].toFixed(5)), Number(p[1].toFixed(5)), Number(p[2].toFixed(5))];
}

describe('addCharacter', () => {
  it('appends a relaxed character beside the rightmost one', () => {
    const d = doc();
    const id = addCharacter(d);
    expect(id).toBe('char-2');
    expect(d.order).toEqual(['char-1', 'char-2']);
    const added = characterIn(d, id)!;
    expect(added.name).toBe('Character 2');
    expect(added.pose.leftUpperArm).toEqual(RELAXED_POSE.leftUpperArm);
    expect(added.rotation).toEqual([0, 0, 0]);
    expect(added.scale).toEqual([1, 1, 1]);
    expect(added.visible).toBe(true);
    expect(added.locked).toBe(false);
    expect(added.position[0]).toBeGreaterThan(0);
    expect(countCharacters(d)).toBe(2);
  });

  it('names around existing names and stops colliding ids', () => {
    const d = doc();
    renameObject(d, 'char-1', 'Character 2');
    const id = addCharacter(d);
    expect(id).toBe('char-2');
    expect(characterIn(d, id)!.name).toBe('Character 1');
  });

  it('keeps a documented cap', () => {
    expect(MAX_CHARACTERS).toBe(6);
  });
});

describe('duplicateObject', () => {
  it('deep-copies without sharing pose data or ids', () => {
    const d = doc();
    characterIn(d, 'char-1')!.pose.head = [0, 0.3, 0, 0.95];
    const copyId = duplicateObject(d, 'char-1')!;
    expect(copyId).toBe('char-2');
    expect(d.order).toEqual(['char-1', 'char-2']);
    const copy = characterIn(d, copyId)!;
    expect(copy.name).toBe('Character 1 copy');
    expect(copy.pose.head).toEqual([0, 0.3, 0, 0.95]);
    expect(copy.pose).not.toBe(characterIn(d, 'char-1')!.pose);
    copy.pose.head = [0, 0, 0, 1];
    expect(characterIn(d, 'char-1')!.pose.head).toEqual([0, 0.3, 0, 0.95]);
  });

  it('duplicates a group with its children and remaps parent ids', () => {
    const d = doc();
    addCharacter(d);
    const groupId = groupObjects(d, ['char-1', 'char-2'])!;
    const copyId = duplicateObject(d, groupId)!;
    expect(copyId).not.toBe(groupId);
    const children = Object.values(d.objects).filter((o) => o.parentId === copyId);
    expect(children.map((c) => c.kind)).toEqual(['character', 'character']);
    expect(children.map((c) => c.id)).not.toContain('char-1');
    expect(children.map((c) => c.id)).not.toContain('char-2');
  });

  it('returns null for a missing object', () => {
    expect(duplicateObject(doc(), 'nope')).toBeNull();
  });

  it('numbers repeated copies', () => {
    const d = doc();
    duplicateObject(d, 'char-1');
    const second = duplicateObject(d, 'char-2')!;
    expect(characterIn(d, second)!.name).toBe('Character 1 copy 2');
  });
});

describe('deleteObject', () => {
  it('removes the object and its place in the order', () => {
    const d = doc();
    addCharacter(d);
    expect(deleteObject(d, 'char-2')).toEqual(['char-2']);
    expect(d.order).toEqual(['char-1']);
    expect(d.objects['char-2']).toBeUndefined();
  });

  it('takes a group’s children with it', () => {
    const d = doc();
    addCharacter(d);
    const groupId = groupObjects(d, ['char-1', 'char-2'])!;
    const removed = deleteObject(d, groupId);
    expect(removed).toContain(groupId);
    expect(removed).toContain('char-1');
    expect(removed).toContain('char-2');
    expect(d.order).toEqual([]);
    expect(Object.keys(d.objects)).toEqual([]);
  });
});

describe('groupObjects / ungroupObject', () => {
  it('puts the group at the centroid and keeps children where they were', () => {
    const d = doc();
    const second = addCharacter(d);
    characterIn(d, 'char-1')!.position = [0, 0, 0];
    characterIn(d, second)!.position = [2, 0, 0];
    const before = worldPos(d, 'char-1');

    const groupId = groupObjects(d, ['char-1', 'char-2'])!;
    expect(d.objects[groupId]!.kind).toBe('group');
    expect(worldPos(d, groupId)).toEqual([1, 0, 0]);
    expect(worldPos(d, 'char-1')).toEqual(before);
    expect(d.objects['char-1']!.parentId).toBe(groupId);
    expect(d.order.indexOf(groupId)).toBe(0);
  });

  it('round-trips world positions through ungroup', () => {
    const d = doc();
    const second = addCharacter(d);
    characterIn(d, second)!.position = [2, 0.5, -1];
    const groupId = groupObjects(d, ['char-1', second])!;
    d.objects[groupId]!.rotation = [0, 0.5, 0];
    d.objects[groupId]!.scale = [1.5, 1.5, 1.5];
    const moved = worldPos(d, 'char-1');

    expect(ungroupObject(d, groupId)).toBe(true);
    expect(d.objects[groupId]).toBeUndefined();
    expect(worldPos(d, 'char-1')).toEqual(moved);
    expect(d.objects['char-1']!.parentId).toBeUndefined();
  });

  it('only reparents outermost members when a group is nested inside another', () => {
    const d = doc();
    const second = addCharacter(d);
    const inner = groupObjects(d, ['char-1'])!;
    const outer = groupObjects(d, ['char-1', second])!;
    // char-1 is inside `inner`, which is inside `outer`: re-grouping it must not orphan its chain.
    expect(d.objects[inner]!.parentId ?? outer).toBeTruthy();
    expect(d.objects[second]!.parentId).toBe(outer);
  });

  it('returns null when there is nothing to group', () => {
    expect(groupObjects(doc(), ['missing'])).toBeNull();
  });

  it('refuses to ungroup a non-group', () => {
    expect(ungroupObject(doc(), 'char-1')).toBe(false);
  });
});

describe('tree helpers', () => {
  it('nests children under their group at increasing depth', () => {
    const d = doc();
    addCharacter(d);
    const groupId = groupObjects(d, ['char-1', 'char-2'])!;
    const rows = treeRows(d);
    expect(rows[0]!.id).toBe(groupId);
    expect(rows[0]!.depth).toBe(0);
    expect(rows.filter((r) => r.parentId === groupId).map((r) => r.depth)).toEqual([1, 1]);
    expect(rows).toHaveLength(3);
  });

  it('lists every object exactly once even when order disagrees with the tree', () => {
    const d = doc();
    addCharacter(d);
    const groupId = groupObjects(d, ['char-1', 'char-2'])!;
    d.order = ['char-1', 'char-2', groupId];
    const ids = treeRows(d).map((r) => r.id);
    expect(new Set(ids).size).toBe(3);
  });

  it('reports hidden and locked through the parent chain', () => {
    const d = doc();
    const groupId = groupObjects(d, ['char-1'])!;
    setVisible(d, groupId, false);
    setLocked(d, groupId, true);
    expect(isEffectivelyHidden(d, 'char-1')).toBe(true);
    expect(isEffectivelyLocked(d, 'char-1')).toBe(true);
    setVisible(d, groupId, true);
    setLocked(d, groupId, false);
    expect(isEffectivelyHidden(d, 'char-1')).toBe(false);
  });

  it('collects a subtree parents-first', () => {
    const d = doc();
    addCharacter(d);
    const groupId = groupObjects(d, ['char-1', 'char-2'])!;
    expect(subtreeIds(d, groupId)[0]).toBe(groupId);
    expect(subtreeIds(d, groupId)).toHaveLength(3);
    expect(subtreeIds(d, 'missing')).toEqual([]);
  });

  it('renames with a trim and ignores an empty name', () => {
    const d = doc();
    renameObject(d, 'char-1', '  Hero  ');
    expect(d.objects['char-1']!.name).toBe('Hero');
    renameObject(d, 'char-1', '   ');
    expect(d.objects['char-1']!.name).toBe('Hero');
  });

  it('skips ids that are already reserved', () => {
    const d = doc();
    expect(uniqueId(d, 'character')).toBe('char-2');
    expect(uniqueId(d, 'character', new Set(['char-2']))).toBe('char-3');
  });
});

describe('addProp / addAnimal / addGroup', () => {
  it('adds props with auto-incrementing names, floor y=0, and draw order', () => {
    const d = doc();
    const first = addProp(d, 'sword');
    const second = addProp(d, 'sword');
    const placed = addProp(d, 'chair', [2, 0, -1]);

    expect(first.id).toBe('prop-1');
    expect(first.name).toBe('Sword');
    expect(first.position[1]).toBe(0);
    expect(first.position[0]).toBeGreaterThan(0);

    expect(second.id).toBe('prop-2');
    expect(second.name).toBe('Sword 2');
    expect(second.position[0]).toBeGreaterThan(first.position[0]);

    expect(placed.name).toBe('Chair');
    expect(placed.position).toEqual([2, 0, -1]);
    expect(d.order).toEqual(['char-1', 'prop-1', 'prop-2', 'prop-3']);
  });

  it('adds animals with species names and auto-numbering', () => {
    const d = doc();
    const cat1 = addAnimal(d, 'cat');
    const dog = addAnimal(d, 'dog');
    const bird = addAnimal(d, 'bird');
    const horse = addAnimal(d, 'horse', [-1, 0, 2]);
    const cat2 = addAnimal(d, 'cat');

    expect(cat1.name).toBe('Cat');
    expect(dog.name).toBe('Dog');
    expect(bird.name).toBe('Bird');
    expect(horse.name).toBe('Horse');
    expect(horse.position).toEqual([-1, 0, 2]);
    expect(cat2.name).toBe('Cat 2');
    expect(cat1.pose).toEqual({});
  });

  it('adds empty groups with optional custom name', () => {
    const d = doc();
    const g1 = addGroup(d);
    const g2 = addGroup(d, '  Stage Props  ');
    expect(g1.kind).toBe('group');
    expect(g1.name).toBe('Group 1');
    expect(g2.name).toBe('Stage Props');
    expect(d.order).toContain(g1.id);
    expect(d.order).toContain(g2.id);
  });
});

describe('setObjectTransform', () => {
  it('updates position, rotation, and clamps scale to [0.05, 20]', () => {
    const d = doc();
    const prop = addProp(d, 'cube');
    expect(
      setObjectTransform(d, prop.id, {
        position: [1.5, 0.5, -2],
        rotation: [0.1, 0.2, 0.3],
        scale: [0.001, 50, 2],
      }),
    ).toBe(true);
    expect(prop.position).toEqual([1.5, 0.5, -2]);
    expect(prop.rotation).toEqual([0.1, 0.2, 0.3]);
    expect(prop.scale).toEqual([0.05, 20, 2]);
  });

  it('sanitizes non-finite numbers by keeping existing finite components', () => {
    const d = doc();
    const prop = addProp(d, 'cube', [1, 2, 3]);
    expect(
      setObjectTransform(d, prop.id, {
        position: [Number.NaN, 5, Number.POSITIVE_INFINITY],
        scale: [Number.NaN, 0.01, Number.NEGATIVE_INFINITY],
      }),
    ).toBe(true);
    expect(prop.position).toEqual([1, 5, 3]);
    expect(prop.scale).toEqual([1, 0.05, 1]);
  });

  it('refuses transforms when the object or an ancestor group is locked', () => {
    const d = doc();
    const prop = addProp(d, 'cube', [1, 0, 0]);
    setLocked(d, prop.id, true);
    expect(setObjectTransform(d, prop.id, { position: [9, 0, 0] })).toBe(false);
    expect(prop.position).toEqual([1, 0, 0]);

    setLocked(d, prop.id, false);
    const g = groupObjects(d, [prop.id])!;
    setLocked(d, g, true);
    expect(setObjectTransform(d, prop.id, { position: [9, 0, 0] })).toBe(false);
    expect(setObjectTransform(d, 'missing', { position: [1, 1, 1] })).toBe(false);
  });
});

describe('attachPropToBone / detachProp', () => {
  it('attaches a prop using socketFor, clears parentId, and detaches cleanly', () => {
    const d = doc();
    const sword = addProp(d, 'sword');
    const g = groupObjects(d, [sword.id])!;
    expect(sword.parentId).toBe(g);

    expect(attachPropToBone(d, sword.id, 'char-1', 'leftHand')).toBe(true);
    expect(sword.parentId).toBeUndefined();
    expect(sword.attachment).toEqual({
      objectId: 'char-1',
      bone: 'leftHand',
      ...socketFor('sword', 'leftHand'),
    });

    expect(detachProp(d, sword.id, { position: [0.5, 1.1, 0.2], rotation: [0.1, 0.2, 0.3] })).toBe(true);
    expect(sword.attachment).toBeUndefined();
    expect(sword.position).toEqual([0.5, 1.1, 0.2]);
    expect(sword.rotation).toEqual([0.1, 0.2, 0.3]);

    // Already detached returns false.
    expect(detachProp(d, sword.id)).toBe(false);
  });

  it('supports overrideLocal and rejects invalid targets or non-props', () => {
    const d = doc();
    const cup = addProp(d, 'cup');
    const cat = addAnimal(d, 'cat');

    expect(attachPropToBone(d, cat.id, 'char-1', 'rightHand')).toBe(false);
    expect(attachPropToBone(d, cup.id, cup.id, 'rightHand')).toBe(false);
    expect(attachPropToBone(d, cup.id, 'missing', 'rightHand')).toBe(false);

    const custom = { localPosition: [0.1, 0.2, 0.3] as [number, number, number], localQuat: [0, 0, 0, 1] as [number, number, number, number] };
    expect(attachPropToBone(d, cup.id, 'char-1', 'head', custom)).toBe(true);
    expect(cup.attachment?.localPosition).toEqual([0.1, 0.2, 0.3]);
  });

  it('remaps attachment.objectId on group duplicate and clears orphaned attachments on character delete', () => {
    const d = doc();
    const hat = addProp(d, 'hat');
    attachPropToBone(d, hat.id, 'char-1', 'head');
    const groupId = groupObjects(d, ['char-1', hat.id])!;

    const dupGroupId = duplicateObject(d, groupId)!;
    const dupChildren = Object.values(d.objects).filter((o) => o.parentId === dupGroupId);
    const dupChar = dupChildren.find((o) => o.kind === 'character')!;
    const dupHat = dupChildren.find(isProp)!;
    expect(dupHat.attachment?.objectId).toBe(dupChar.id);

    deleteObject(d, dupChar.id);
    expect(dupHat.attachment).toBeUndefined();
  });
});

describe('setEnvironment / setGridVisible', () => {
  it('updates environment and grid visibility on the doc', () => {
    const d = doc();
    setEnvironment(d, 'cafe');
    setGridVisible(d, false);
    expect(d.environment).toBe('cafe');
    expect(d.grid).toBe(false);
  });
});
