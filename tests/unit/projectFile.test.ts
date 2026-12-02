import { describe, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { createDefaultDoc } from '../../src/doc/defaults';
import { characterIn } from '../../src/doc/types';
import {
  MAX_ARCHIVE_ENTRIES,
  MAX_PROJECT_FILE_BYTES,
  MAX_SCENE_JSON_BYTES,
  packProjectFile,
  RIPPLEPOSE_MIME,
  unpackProjectFile,
} from '../../src/persist/projectFile';

// 1x1 transparent PNG data URL
const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

describe('projectFile (.ripplepose)', () => {
  it('packs and unpacks a project round-trip with manifest, thumbnail, and assets', async () => {
    const doc = createDefaultDoc();
    characterIn(doc, 'char-1')!.rotation = [0, 1.25, 0];

    const assetBytes = new Uint8Array([1, 2, 3, 4, 5]);
    const blob = await packProjectFile({
      doc,
      projectName: 'Hero Pose',
      thumbnailDataUrl: TINY_PNG_DATA_URL,
      createdAt: 1000,
      updatedAt: 2000,
      assets: { 'ref-image.png': assetBytes },
    });

    expect(blob.type).toBe(RIPPLEPOSE_MIME);

    const res = await unpackProjectFile(blob);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.doc).toEqual(doc);
    expect(res.manifest.format).toBe('ripplepose');
    expect(res.manifest.formatVersion).toBe(1);
    expect(res.manifest.schemaVersion).toBe(6);
    expect(res.manifest.projectName).toBe('Hero Pose');
    expect(res.manifest.createdAt).toBe(1000);
    expect(res.manifest.updatedAt).toBe(2000);
    expect(res.manifest.assets).toEqual(['ref-image.png']);
    expect(res.thumbnailDataUrl).toBe(TINY_PNG_DATA_URL);
    expect(res.assets['ref-image.png']).toEqual(assetBytes);
  });

  it('migrates legacy v3 and v4 scene.json inside a .ripplepose archive to v5', async () => {
    const v3Scene = {
      schemaVersion: 3,
      objects: {
        'char-1': {
          kind: 'character',
          id: 'char-1',
          name: 'Legacy Fig',
          position: [0, 0, 0],
          rotation: [0, 0.5, 0],
          scale: [1, 1, 1],
          visible: true,
          locked: false,
          body: { sex: 0.5, age: 0.4, weight: 0, muscle: 0, height: 0, headSize: 0, style: 'realistic', styleAmount: 0 },
          pose: {},
          poseRootOffset: [0, 0, 0],
          pins: {},
          ikPoles: {},
        },
      },
      order: ['char-1'],
      camera: {
        position: [0, 1.1, 3],
        target: [0, 0.88, 0],
        fovDeg: 40,
      },
      posing: { jointLimits: true, groundContact: true },
      environment: 'studio',
      grid: true,
    };

    const bytes = zipSync({
      'scene.json': strToU8(JSON.stringify(v3Scene)),
    });

    const res = await unpackProjectFile(bytes);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.doc.schemaVersion).toBe(6);
    expect(characterIn(res.doc, 'char-1')?.rotation[1]).toBe(0.5);
    expect(res.doc.look).toBeDefined();
    expect(res.doc.lighting).toBeDefined();

    // Also test v4 -> v6
    const v4Scene = { ...res.doc, schemaVersion: 4 };
    delete (v4Scene as { look?: unknown }).look;
    const bytesV4 = zipSync({ 'scene.json': strToU8(JSON.stringify(v4Scene)) });
    const resV4 = await unpackProjectFile(bytesV4);
    expect(resV4.ok).toBe(true);
    if (!resV4.ok) return;
    expect(resV4.doc.schemaVersion).toBe(6);
    expect(resV4.doc.look.style).toBe('shaded');
  });

  it('rejects corrupt or non-ZIP input cleanly without throwing', async () => {
    const res1 = await unpackProjectFile(new Uint8Array([0, 1, 2, 3, 4, 5]));
    expect(res1.ok).toBe(false);

    const res2 = await unpackProjectFile(new Uint8Array(0));
    expect(res2.ok).toBe(false);

    const missingScene = zipSync({ 'readme.txt': strToU8('hello') });
    const res3 = await unpackProjectFile(missingScene);
    expect(res3.ok).toBe(false);
  });

  it('rejects path traversal entries, too many entries, and oversized files', async () => {
    const doc = createDefaultDoc();
    const traversalZip = zipSync({
      'scene.json': strToU8(JSON.stringify(doc)),
      '../evil.txt': strToU8('bad'),
    });
    const resTraversal = await unpackProjectFile(traversalZip);
    expect(resTraversal.ok).toBe(false);
    if (!resTraversal.ok) expect(resTraversal.reason).toMatch(/unsafe/i);

    const manyEntries: Record<string, Uint8Array> = {
      'scene.json': strToU8(JSON.stringify(doc)),
    };
    for (let i = 0; i < MAX_ARCHIVE_ENTRIES + 2; i += 1) {
      manyEntries[`assets/f${i}.txt`] = new Uint8Array([1]);
    }
    const tooManyZip = zipSync(manyEntries);
    const resTooMany = await unpackProjectFile(tooManyZip);
    expect(resTooMany.ok).toBe(false);

    const fakeHugeBlob = {
      size: MAX_PROJECT_FILE_BYTES + 1,
      arrayBuffer: async () => new ArrayBuffer(0),
    } as unknown as Blob;
    const resHuge = await unpackProjectFile(fakeHugeBlob);
    expect(resHuge.ok).toBe(false);
    if (!resHuge.ok) expect(resHuge.reason).toMatch(/too large/i);

    const hugeSceneZip = zipSync({
      'scene.json': new Uint8Array(MAX_SCENE_JSON_BYTES + 1),
    });
    const resHugeScene = await unpackProjectFile(hugeSceneZip);
    expect(resHugeScene.ok).toBe(false);
  });
});
