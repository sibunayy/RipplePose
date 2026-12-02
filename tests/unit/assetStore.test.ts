import 'fake-indexeddb/auto';
import { del, get } from 'idb-keyval';
import { beforeEach, describe, expect, it } from 'vitest';
import { createDefaultDoc } from '../../src/doc/defaults';
import { addCustomCharacter, addCustomProp } from '../../src/doc/objectOps';
import {
  ASSET_INDEX_KEY,
  ASSET_KEY_PREFIX,
  clearAssetCache,
  collectReferencedAssetIds,
  computeAssetId,
  deleteAssetBlob,
  listAssets,
  loadAssetBlob,
  pruneUnusedAssets,
  saveAssetBlob,
} from '../../src/persist/assetStore';
import { AUTOSAVE_KEY } from '../../src/persist/autosave';
import { packProjectFile, unpackProjectFile } from '../../src/persist/projectFile';
import {
  ACTIVE_PROJECT_KEY,
  bootProjects,
  createProject,
  deleteProject,
  PROJECTS_INDEX_KEY,
  useProjects,
} from '../../src/persist/projects';

async function clearStorage() {
  clearAssetCache();
  const existing = await listAssets();
  for (const m of existing) {
    await del(`${ASSET_KEY_PREFIX}${m.assetId}`);
  }
  await del(ASSET_INDEX_KEY);
  await del(AUTOSAVE_KEY);
  await del(PROJECTS_INDEX_KEY);
  await del(ACTIVE_PROJECT_KEY);
  useProjects.setState({ projects: [], activeId: null, loaded: false });
}

describe('assetStore & project pruning', () => {
  beforeEach(async () => {
    await clearStorage();
  });

  it('saves, deduplicates by content hash, caches, and loads from IndexedDB', async () => {
    const bytes = new Uint8Array([10, 20, 30, 40, 50]);
    const expectedId = await computeAssetId('ast', bytes);
    expect(expectedId.startsWith('ast-')).toBe(true);
    expect(expectedId.length).toBe(20);

    const meta1 = await saveAssetBlob({ bytes, format: 'glb', filename: 'hero.glb' });
    const meta2 = await saveAssetBlob({ bytes: bytes.slice(), format: 'glb', filename: 'hero-copy.glb' });
    expect(meta1.assetId).toBe(expectedId);
    expect(meta2.assetId).toBe(expectedId);
    expect(meta2.createdAt).toBe(meta1.createdAt);

    const assets = await listAssets();
    expect(assets).toHaveLength(1);

    // Load from cache, then clear cache and load from IDB
    expect(await loadAssetBlob(expectedId)).toEqual(bytes);
    clearAssetCache();
    expect(await loadAssetBlob(expectedId)).toEqual(bytes);

    await deleteAssetBlob(expectedId);
    expect(await loadAssetBlob(expectedId)).toBeNull();
    expect(await listAssets()).toHaveLength(0);
  });

  it('collectReferencedAssetIds scans custom characters, weightsAssetId, and custom props', () => {
    const doc = createDefaultDoc();
    addCustomCharacter(doc, {
      name: 'Hero',
      customAsset: {
        assetId: 'ast-1111111111111111',
        format: 'vrm',
        originalFilename: 'hero.vrm',
        rigSource: 'autorig',
        weightsAssetId: 'wgt-2222222222222222',
      },
    });
    addCustomProp(doc, {
      name: 'Sword',
      customAsset: {
        assetId: 'ast-3333333333333333',
        format: 'obj',
        originalFilename: 'sword.obj',
      },
    });

    const refs = collectReferencedAssetIds(doc);
    expect(refs).toEqual([
      { assetId: 'ast-1111111111111111', ext: 'vrm' },
      { assetId: 'wgt-2222222222222222', ext: 'rwgt' },
      { assetId: 'ast-3333333333333333', ext: 'obj' },
    ]);
  });

  it('pruneUnusedAssets removes only unreferenced asset IDs', async () => {
    const a1 = await saveAssetBlob({ bytes: new Uint8Array([1, 2, 3]), format: 'glb', filename: 'a.glb' });
    const a2 = await saveAssetBlob({ bytes: new Uint8Array([4, 5, 6]), format: 'rwgt', filename: 'b.rwgt' });
    expect(a2.assetId.startsWith('wgt-')).toBe(true);

    const removed = await pruneUnusedAssets(new Set([a1.assetId]));
    expect(removed).toBe(1);
    expect(await loadAssetBlob(a1.assetId)).toEqual(new Uint8Array([1, 2, 3]));
    expect(await loadAssetBlob(a2.assetId)).toBeNull();
    expect((await listAssets()).map((m) => m.assetId)).toEqual([a1.assetId]);
  });

  it('deleteProject prunes assets no longer referenced by any remaining project', async () => {
    await bootProjects();

    const shared = await saveAssetBlob({ bytes: new Uint8Array([7, 7, 7]), format: 'glb', filename: 'shared.glb' });
    const orphan = await saveAssetBlob({ bytes: new Uint8Array([8, 8, 8]), format: 'obj', filename: 'orphan.obj' });

    const docKeep = createDefaultDoc();
    addCustomProp(docKeep, {
      name: 'Shared Prop',
      customAsset: { assetId: shared.assetId, format: 'glb', originalFilename: 'shared.glb' },
    });
    await createProject('Keep Me', docKeep);

    const docDrop = createDefaultDoc();
    addCustomProp(docDrop, {
      name: 'Orphan Prop',
      customAsset: { assetId: orphan.assetId, format: 'obj', originalFilename: 'orphan.obj' },
    });
    const { meta: dropMeta } = await createProject('Drop Me', docDrop);

    await deleteProject(dropMeta.id);

    // Wait a tick for the best-effort background prune to settle
    await new Promise((r) => setTimeout(r, 50));

    expect(await get(`${ASSET_KEY_PREFIX}${shared.assetId}`)).toBeDefined();
    expect(await get(`${ASSET_KEY_PREFIX}${orphan.assetId}`)).toBeUndefined();
  });

  it('packProjectFile stores .glb/.vrm uncompressed and .obj/.rwgt compressed cleanly', async () => {
    const doc = createDefaultDoc();
    const glbBytes = new Uint8Array(256).fill(42);
    const objBytes = new Uint8Array(256).fill(65);
    const blob = await packProjectFile({
      doc,
      projectName: 'Asset Pack',
      assets: {
        'ast-aaa.glb': glbBytes,
        'ast-bbb.vrm': glbBytes,
        'ast-ccc.obj': objBytes,
        'wgt-ddd.rwgt': objBytes,
      },
    });
    const res = await unpackProjectFile(blob);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.assets['ast-aaa.glb']).toEqual(glbBytes);
    expect(res.assets['ast-bbb.vrm']).toEqual(glbBytes);
    expect(res.assets['ast-ccc.obj']).toEqual(objBytes);
    expect(res.assets['wgt-ddd.rwgt']).toEqual(objBytes);
  });
});
