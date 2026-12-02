import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { clear, get, set } from 'idb-keyval';
import { AUTOSAVE_KEY } from '../../src/persist/autosave';
import {
  CUSTOM_POSES_BACKUP_KEY,
  CUSTOM_POSES_KEY,
  FAVOURITE_POSES_KEY,
  deleteCustomPose,
  loadCustomPoses,
  loadFavouritePoseIds,
  resetPoseLibraryCacheForTests,
  saveCustomPose,
  saveCustomPoseWithStatus,
  saveFavouritePoseIds,
} from '../../src/persist/poseLibrary';

const HIPS: [number, number, number, number] = [0, 0.3826834, 0, 0.9238795];
const HEAD: [number, number, number, number] = [0, 0, 0.258819, 0.9659258];

/** Two saves in the same millisecond would share a timestamp; give each its own. */
const tick = () => new Promise((r) => setTimeout(r, 5));

beforeEach(async () => {
  await clear();
  resetPoseLibraryCacheForTests();
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(CUSTOM_POSES_BACKUP_KEY);
  }
});

describe('poseLibrary custom poses', () => {
  it('returns an empty list on an empty database', async () => {
    expect(await loadCustomPoses()).toEqual([]);
  });

  it('saves a pose with a generated id and reads it back', async () => {
    const saved = await saveCustomPose({
      name: 'Wave',
      pose: { hips: HIPS, head: HEAD },
      rootOffset: [0, 0.1, 0],
      thumbnail: 'data:image/png;base64,AAAA',
    });

    expect(saved.id).toMatch(/^custom-\d+-/);
    expect(saved.createdAt).toBeGreaterThan(0);
    expect(saved.pose).toEqual({ hips: HIPS, head: HEAD });
    expect(saved.rootOffset).toEqual([0, 0.1, 0]);
    expect(saved.thumbnail).toBe('data:image/png;base64,AAAA');

    const loaded = await loadCustomPoses();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]).toEqual(saved);
  });

  it('lists newest first and never writes the document autosave key', async () => {
    await saveCustomPose({ name: 'First', pose: { hips: HIPS }, rootOffset: [0, 0, 0] });
    await tick();
    await saveCustomPose({ name: 'Second', pose: { head: HEAD }, rootOffset: [0, 0, 1] });
    await tick();
    await saveCustomPose({ name: 'Third', pose: {}, rootOffset: [0, 0, 0] });

    expect((await loadCustomPoses()).map((p) => p.name)).toEqual(['Third', 'Second', 'First']);
    expect(await get(AUTOSAVE_KEY)).toBeUndefined();
  });

  it('deletes one pose and keeps the rest', async () => {
    await saveCustomPose({ name: 'Keep A', pose: {}, rootOffset: [0, 0, 0] });
    await tick();
    const target = await saveCustomPose({ name: 'Remove', pose: {}, rootOffset: [0, 0, 0] });
    await tick();
    await saveCustomPose({ name: 'Keep B', pose: {}, rootOffset: [0, 0, 0] });

    const remaining = await deleteCustomPose(target.id);
    expect(remaining.map((p) => p.name)).toEqual(['Keep B', 'Keep A']);
    expect((await loadCustomPoses()).map((p) => p.id)).not.toContain(target.id);
  });

  it('keeps other poses when the id to delete is unknown', async () => {
    const saved = await saveCustomPose({ name: 'Only', pose: {}, rootOffset: [0, 0, 0] });
    const remaining = await deleteCustomPose('custom-does-not-exist');
    expect(remaining).toEqual([saved]);
  });

  it('recovers to an empty list from garbage instead of throwing', async () => {
    await set(CUSTOM_POSES_KEY, { not: 'an array' });
    expect(await loadCustomPoses()).toEqual([]);

    await set(CUSTOM_POSES_KEY, 'nonsense');
    expect(await loadCustomPoses()).toEqual([]);
  });

  it('drops malformed entries but keeps the valid ones', async () => {
    await set(CUSTOM_POSES_KEY, [
      null,
      'junk',
      { id: 'no-date', name: 'Missing timestamp', pose: {}, rootOffset: [0, 0, 0] },
      { id: 42, createdAt: 1, name: 'Bad id', pose: {}, rootOffset: [0, 0, 0] },
      {
        id: 'custom-1',
        createdAt: 10,
        name: 'Good',
        // A bad quaternion and an unknown bone are dropped; the good rotation survives.
        pose: { hips: [0, 0, 0, 1], head: [0, 0, 'x', 1], notABone: [0, 0, 0, 1] },
        rootOffset: [1, 2, 3],
        thumbnail: 99,
      },
    ]);

    const loaded = await loadCustomPoses();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]).toEqual({
      id: 'custom-1',
      createdAt: 10,
      name: 'Good',
      pose: { hips: [0, 0, 0, 1] },
      rootOffset: [1, 2, 3],
    });
  });
});

describe('poseLibrary favourites', () => {
  it('round-trips starred pose ids and de-duplicates them', async () => {
    expect(await loadFavouritePoseIds()).toEqual([]);

    await saveFavouritePoseIds(['standing-relaxed', 'custom-1', 'standing-relaxed']);
    expect(await loadFavouritePoseIds()).toEqual(['standing-relaxed', 'custom-1']);
    expect(await get(FAVOURITE_POSES_KEY)).toEqual(['standing-relaxed', 'custom-1']);
  });

  it('recovers from corrupt favourite data', async () => {
    await set(FAVOURITE_POSES_KEY, { nope: true });
    expect(await loadFavouritePoseIds()).toEqual([]);

    await set(FAVOURITE_POSES_KEY, ['ok-id', 7, null, '', 'ok-id']);
    expect(await loadFavouritePoseIds()).toEqual(['ok-id']);
  });

  it('does not touch the custom pose library', async () => {
    const saved = await saveCustomPose({ name: 'Kept', pose: {}, rootOffset: [0, 0, 0] });
    await saveFavouritePoseIds([saved.id]);
    expect(await loadCustomPoses()).toEqual([saved]);
  });
});

describe('poseLibrary reload & resilience (#22)', () => {
  it('restores saved poses after a cache reset (simulated reload)', async () => {
    const saved = await saveCustomPose({
      name: 'Reload Test',
      pose: { hips: HIPS },
      rootOffset: [0, 0.2, 0],
    });
    resetPoseLibraryCacheForTests();
    const reloaded = await loadCustomPoses();
    expect(reloaded).toEqual([saved]);
  });

  it('recovers from localStorage backup when IndexedDB is cleared/evicted', async () => {
    // Provide a minimal localStorage polyfill if running in a bare Node env.
    const store = new Map<string, string>();
    const origLS = globalThis.localStorage;
    if (typeof origLS === 'undefined') {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => store.set(k, v),
          removeItem: (k: string) => store.delete(k),
        },
      });
    }

    try {
      const saved = await saveCustomPose({
        name: 'Backed Up',
        pose: { head: HEAD },
        rootOffset: [0, 0, 0],
      });
      await clear();
      resetPoseLibraryCacheForTests();

      const recovered = await loadCustomPoses();
      expect(recovered).toEqual([saved]);
    } finally {
      if (typeof origLS === 'undefined') {
        // @ts-expect-error cleanup polyfill
        delete globalThis.localStorage;
      }
    }
  });

  it('serializes concurrent saves without losing any pose', async () => {
    const [a, b, c] = await Promise.all([
      saveCustomPose({ name: 'One', pose: {}, rootOffset: [0, 0, 0] }),
      saveCustomPose({ name: 'Two', pose: {}, rootOffset: [0, 0, 0] }),
      saveCustomPose({ name: 'Three', pose: {}, rootOffset: [0, 0, 0] }),
    ]);

    resetPoseLibraryCacheForTests();
    const loaded = await loadCustomPoses();
    expect(loaded.map((p) => p.id).sort()).toEqual([a.id, b.id, c.id].sort());
  });

  it('does not wipe cached poses if IndexedDB read rejects or returns corrupt data', async () => {
    const saved = await saveCustomPoseWithStatus({
      name: 'Session Safe',
      pose: { hips: HIPS },
      rootOffset: [0, 0, 0],
    });
    expect(saved.ok).toBe(true);

    // Corrupt IDB behind the scenes while cache is warm.
    await set(CUSTOM_POSES_KEY, 'corrupt');
    const loaded = await loadCustomPoses();
    expect(loaded).toEqual([saved.pose]);

    // And another save still keeps the previous pose!
    const second = await saveCustomPoseWithStatus({
      name: 'Second Safe',
      pose: { head: HEAD },
      rootOffset: [0, 0, 0],
    });
    expect(second.poses.map((p) => p.name)).toContain('Session Safe');
    expect(second.poses.map((p) => p.name)).toContain('Second Safe');
  });
});
