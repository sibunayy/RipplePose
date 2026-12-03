import { describe, expect, it } from 'vitest';
import { createDefaultDoc } from '../../src/doc/defaults';
import { addCustomCharacter, addCustomProp, duplicateObject, MAX_CHARACTERS } from '../../src/doc/objectOps';
import { CURRENT_SCHEMA, parseSceneDoc } from '../../src/doc/schema';
import {
  AUTO_RIG_MARKER_IDS,
  characterIn,
  isProp,
  type AutoRigMarkers,
  type CustomCharacterAssetRef,
  type CustomPropAssetRef,
} from '../../src/doc/types';
import { socketFor } from '../../src/scene/attachment';

function makeMarkers(): AutoRigMarkers {
  const out = {} as AutoRigMarkers;
  AUTO_RIG_MARKER_IDS.forEach((id, idx) => {
    out[id] = [idx * 0.1, idx * 0.2, idx * 0.05];
  });
  return out;
}

describe('schema v6 — custom assets & migrations', () => {
  it('migrates v5 doc to v6 without mutating input', () => {
    const doc6 = createDefaultDoc();
    const v5 = { ...JSON.parse(JSON.stringify(doc6)), schemaVersion: 5 };
    const snap = JSON.stringify(v5);

    const r = parseSceneDoc(v5);
    expect(JSON.stringify(v5)).toBe(snap);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.migrated).toBe(true);
    expect(r.doc.schemaVersion).toBe(CURRENT_SCHEMA);
    expect(r.doc.schemaVersion).toBe(7);
    expect(r.doc.look).toEqual(doc6.look);
    expect(r.doc.lighting).toEqual(doc6.lighting);
  });

  it('round-trips a custom character with autoRigMarkers and weightsAssetId', () => {
    const doc = createDefaultDoc();
    const customAsset: CustomCharacterAssetRef = {
      assetId: 'ast-0123456789abcdef',
      format: 'vrm',
      originalFilename: 'hero.vrm',
      rigSource: 'autorig',
      weightsAssetId: 'wgt-fedcba9876543210',
      autoRigMarkers: makeMarkers(),
      unitScale: 1.25,
      facingRotationY: Math.PI,
    };

    const id = addCustomCharacter(doc, { name: 'Custom Hero', customAsset });
    expect(id).toBeTruthy();

    const r = parseSceneDoc(JSON.parse(JSON.stringify(doc)));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.migrated).toBe(false);

    const ch = characterIn(r.doc, id!);
    expect(ch).toBeDefined();
    expect(ch!.name).toBe('Custom Hero');
    expect(ch!.customAsset).toEqual(customAsset);
  });

  it('drops invalid customAsset on character cleanly without failing parse', () => {
    const doc = createDefaultDoc();
    const raw = JSON.parse(JSON.stringify(doc));
    raw.objects['char-1'].customAsset = {
      assetId: '../evil',
      format: 'glb',
      originalFilename: 'bad.glb',
      rigSource: 'generic',
    };

    const r = parseSceneDoc(raw);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(characterIn(r.doc, 'char-1')?.customAsset).toBeUndefined();
  });

  it('round-trips a custom prop and rejects invalid custom props', () => {
    const doc = createDefaultDoc();
    const customAsset: CustomPropAssetRef = {
      assetId: 'ast-1122334455667788',
      format: 'obj',
      originalFilename: 'katana.obj',
      unitScale: 0.01,
    };

    const propId = addCustomProp(doc, { name: 'Katana', customAsset });
    const r = parseSceneDoc(JSON.parse(JSON.stringify(doc)));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const p = r.doc.objects[propId];
    expect(isProp(p)).toBe(true);
    if (!isProp(p)) return;
    expect(p.prop).toBe('custom');
    expect(p.variant).toBe(0);
    expect(p.customAsset).toEqual(customAsset);

    // Reject 'custom' prop missing customAsset
    const bad1 = JSON.parse(JSON.stringify(doc));
    delete bad1.objects[propId].customAsset;
    expect(parseSceneDoc(bad1).ok).toBe(false);

    // Reject 'custom' prop with unsafe assetId
    const bad2 = JSON.parse(JSON.stringify(doc));
    bad2.objects[propId].customAsset.assetId = 'a/b';
    expect(parseSceneDoc(bad2).ok).toBe(false);

    // Reject 'custom' prop with unsupported format
    const bad3 = JSON.parse(JSON.stringify(doc));
    bad3.objects[propId].customAsset.format = 'blend';
    expect(parseSceneDoc(bad3).ok).toBe(false);
  });

  it('addCustomCharacter respects MAX_CHARACTERS and duplicateObject deep-clones customAsset', () => {
    const doc = createDefaultDoc();
    const charAsset: CustomCharacterAssetRef = {
      assetId: 'ast-aaaaaaaaaaaaaaaa',
      format: 'glb',
      originalFilename: 'bot.glb',
      rigSource: 'mixamo',
      autoRigMarkers: makeMarkers(),
    };
    const propAsset: CustomPropAssetRef = {
      assetId: 'ast-bbbbbbbbbbbbbbbb',
      format: 'fbx',
      originalFilename: 'lantern.fbx',
    };

    const customCharId = addCustomCharacter(doc, { name: 'Bot', customAsset: charAsset })!;
    const customPropId = addCustomProp(doc, { name: 'Lantern', customAsset: propAsset });

    const dupCharId = duplicateObject(doc, customCharId)!;
    const dupPropId = duplicateObject(doc, customPropId)!;

    const dupChar = characterIn(doc, dupCharId)!;
    expect(dupChar.customAsset).toEqual(charAsset);
    expect(dupChar.customAsset).not.toBe(characterIn(doc, customCharId)!.customAsset);
    expect(dupChar.customAsset!.autoRigMarkers).not.toBe(characterIn(doc, customCharId)!.customAsset!.autoRigMarkers);

    const dupProp = doc.objects[dupPropId];
    expect(isProp(dupProp)).toBe(true);
    if (isProp(dupProp)) {
      expect(dupProp.customAsset).toEqual(propAsset);
      expect(dupProp.customAsset).not.toBe((doc.objects[customPropId] as typeof dupProp).customAsset);
    }

    // Fill up to MAX_CHARACTERS (already have char-1, customCharId, dupCharId = 3)
    while (Object.values(doc.objects).filter((o) => o.kind === 'character').length < MAX_CHARACTERS) {
      expect(addCustomCharacter(doc, { customAsset: charAsset })).not.toBeNull();
    }
    expect(addCustomCharacter(doc, { customAsset: charAsset })).toBeNull();
  });

  it('socketFor supports custom prop kind', () => {
    expect(socketFor('custom', 'rightHand')).toEqual({
      localPosition: [0, 0.06, 0.02],
      localQuat: [0, 0, 0, 1],
    });
    expect(socketFor('custom', 'head')).toEqual({
      localPosition: [0, 0.14, 0],
      localQuat: [0, 0, 0, 1],
    });
  });
});
