import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { clear, get, set } from 'idb-keyval';
import { createDefaultLook } from '../../src/doc/defaults';
import { cloneLookPreset } from '../../src/look/presets';
import {
  CUSTOM_LOOK_PRESETS_KEY,
  MAX_CUSTOM_LOOK_PRESETS,
  MAX_LOOK_PRESET_NAME,
  deleteCustomLookPreset,
  loadCustomLookPresets,
  saveCustomLookPreset,
} from '../../src/persist/lookPresets';

const tick = () => new Promise((r) => setTimeout(r, 5));

beforeEach(async () => {
  await clear();
});

describe('persist/lookPresets', () => {
  it('returns an empty list on an empty database', async () => {
    expect(await loadCustomLookPresets()).toEqual([]);
  });

  it('saves, trims name, sanitizes look, and reads back newest first', async () => {
    const longName = `  ${'A'.repeat(MAX_LOOK_PRESET_NAME + 20)}  `;
    const first = await saveCustomLookPreset(longName, cloneLookPreset('noir'));
    expect(first.name).toHaveLength(MAX_LOOK_PRESET_NAME);
    expect(first.id).toMatch(/^look-\d+-/);

    await tick();
    const blank = await saveCustomLookPreset('   ', cloneLookPreset('anime'));
    expect(blank.name).toBe('Untitled look');

    const loaded = await loadCustomLookPresets();
    expect(loaded).toHaveLength(2);
    expect(loaded.map((p) => p.id)).toEqual([blank.id, first.id]);
    expect(loaded[1]!.look.grade.saturation).toBe(0);
  });

  it('caps saved presets at MAX_CUSTOM_LOOK_PRESETS (24)', async () => {
    const base = createDefaultLook();
    for (let i = 0; i < MAX_CUSTOM_LOOK_PRESETS + 4; i += 1) {
      await saveCustomLookPreset(`Look ${i}`, base);
      await tick();
    }
    const loaded = await loadCustomLookPresets();
    expect(loaded).toHaveLength(MAX_CUSTOM_LOOK_PRESETS);
    expect(loaded[0]!.name).toBe(`Look ${MAX_CUSTOM_LOOK_PRESETS + 3}`);
  });

  it('deletes a preset by id and leaves others intact', async () => {
    const a = await saveCustomLookPreset('Keep', cloneLookPreset('cinematic'));
    await tick();
    const b = await saveCustomLookPreset('Remove', cloneLookPreset('noir'));

    const remaining = await deleteCustomLookPreset(b.id);
    expect(remaining.map((p) => p.id)).toEqual([a.id]);
    expect((await loadCustomLookPresets()).map((p) => p.id)).toEqual([a.id]);
  });

  it('tolerates corrupt database payloads and skips malformed rows', async () => {
    await set(CUSTOM_LOOK_PRESETS_KEY, { not: 'an-array' });
    expect(await loadCustomLookPresets()).toEqual([]);

    await set(CUSTOM_LOOK_PRESETS_KEY, [
      null,
      'junk',
      { id: '', createdAt: 1, name: 'EmptyId', look: createDefaultLook() },
      { id: 'look-bad-date', createdAt: 'nope', name: 'BadDate', look: createDefaultLook() },
      { id: 'look-no-look', createdAt: 10, name: 'NoLook' },
      {
        id: 'look-valid',
        createdAt: 20,
        name: 'Valid',
        look: { style: 'clay', exposure: 99, clayColor: 'invalid' },
      },
    ]);

    const loaded = await loadCustomLookPresets();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]!.id).toBe('look-valid');
    expect(loaded[0]!.look.style).toBe('clay');
    expect(loaded[0]!.look.exposure).toBe(2);
    expect(loaded[0]!.look.clayColor).toBe(createDefaultLook().clayColor);
    expect(await get(CUSTOM_LOOK_PRESETS_KEY)).toBeDefined();
  });
});
