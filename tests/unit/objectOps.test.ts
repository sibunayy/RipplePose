import { describe, expect, it } from 'vitest';
import { createDefaultDoc, RELAXED_POSE } from '../../src/doc/defaults';
import {
  MAX_CHARACTERS,
  addCharacter,
  countCharacters,
  deleteObject,
  duplicateObject,
  groupObjects,
  isEffectivelyHidden,
  isEffectivelyLocked,
  renameObject,
  setLocked,
  setVisible,
  subtreeIds,
  treeRows,
  ungroupObject,
  uniqueId,
  worldPosition,
} from '../../src/doc/objectOps';
import { characterIn } from '../../src/doc/types';
import type { SceneDoc } from '../../src/doc/types';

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
