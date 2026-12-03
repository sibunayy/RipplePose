import { describe, expect, it } from 'vitest';
import { createDefaultDoc, DEFAULT_BODY, DEFAULT_POSING } from '../../src/doc/defaults';
import { parseSceneDoc } from '../../src/doc/schema';
import { characterIn } from '../../src/doc/types';

describe('parseSceneDoc', () => {
  it('round-trips default doc', () => {
    const doc = createDefaultDoc();
    const r = parseSceneDoc(JSON.parse(JSON.stringify(doc)));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.doc).toEqual(doc);
      expect(r.migrated).toBe(false);
    }
  });

  it('round-trips v2 doc with pins, ikPoles, poseRootOffset and posing settings', () => {
    const doc = createDefaultDoc();
    doc.posing = { jointLimits: false, groundContact: true };
    characterIn(doc, 'char-1')!.poseRootOffset = [0.1, -0.35, 0.05];
    characterIn(doc, 'char-1')!.pins = {
      leftFoot: { position: [-0.1, 0.08, 0], pinned: true },
      rightHand: { position: [0.3, 1.2, 0.2], rotation: [0, 0, 0, 1], pinned: false },
    };
    characterIn(doc, 'char-1')!.ikPoles = {
      leftArm: [0, 0.5, -1],
      rightLeg: [0.1, 0.4, 1],
    };
    const r = parseSceneDoc(JSON.parse(JSON.stringify(doc)));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.migrated).toBe(false);
      expect(r.doc).toEqual(doc);
    }
  });

  it('migrates v1 doc losslessly to v2', () => {
    const v1 = {
      schemaVersion: 1,
      objects: {
        'char-1': {
          kind: 'character',
          id: 'char-1',
          name: 'Hero',
          position: [1, 0, -2],
          rotationY: 0.75,
          // a v1-era body (sex/age/weight/muscle/height in the old ranges)
          body: { sex: 0.9, age: 0.4, weight: 0, muscle: 0, height: 0.5, headSize: 0, style: 'realistic', styleAmount: 0 },
          pose: { head: [0, 0.5, 0, 0.5] },
        },
      },
      order: ['char-1'],
      camera: { position: [0, 1.5, 3], target: [0, 0.9, 0], fovDeg: 45 },
    };
    const snapshot = JSON.stringify(v1);
    const r = parseSceneDoc(v1);
    expect(JSON.stringify(v1)).toBe(snapshot);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.migrated).toBe(true);
    expect(r.doc.schemaVersion).toBe(7);
    expect(r.doc.posing).toEqual(DEFAULT_POSING);
    expect(r.doc.camera.position).toEqual(v1.camera.position);
    expect(r.doc.camera.target).toEqual(v1.camera.target);
    expect(r.doc.camera.focalLengthMm).toBe(29);
    expect(r.doc.order).toEqual(['char-1']);
    const ch = characterIn(r.doc, 'char-1')!;
    expect(ch.name).toBe('Hero');
    expect(ch.position).toEqual([1, 0, -2]);
    expect(ch.rotation).toEqual([0, 0.75, 0]);
    // v6 -> v7: sex becomes gender, height −1…1 becomes 0…1, 25 years stays 25 years
    expect(ch.body.gender).toBe(0.9);
    expect(ch.body.height).toBe(0.75);
    expect(ch.body.age).toBe(0.5);
    expect(ch.pose).toEqual({ head: [0, 0.5, 0, 0.5] });
    expect(ch.poseRootOffset).toEqual([0, 0, 0]);
    expect(ch.pins).toEqual({});
    expect(ch.ikPoles).toEqual({});
  });

  it('migrates v1 doc when character omits kind', () => {
    const v1 = {
      schemaVersion: 1,
      objects: {
        'char-1': {
          id: 'char-1',
          name: 'Legacy',
          position: [0, 0, 0],
          rotationY: 0,
          body: { ...DEFAULT_BODY },
          pose: {},
        },
      },
      order: ['char-1'],
      camera: { position: [0, 1.5, 3], target: [0, 0.9, 0], fovDeg: 45 },
    };
    const r = parseSceneDoc(v1);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.migrated).toBe(true);
    expect(r.doc.schemaVersion).toBe(7);
    expect(r.doc.objects['char-1']?.kind).toBe('character');
    expect(r.doc.objects['char-1']?.name).toBe('Legacy');
  });

  it('rejects future schemaVersion', () => {
    const r = parseSceneDoc({ ...createDefaultDoc(), schemaVersion: 8 });
    expect(r.ok).toBe(false);
  });

  it('rejects non-objects and missing version', () => {
    expect(parseSceneDoc(null).ok).toBe(false);
    expect(parseSceneDoc('x').ok).toBe(false);
    expect(parseSceneDoc({}).ok).toBe(false);
  });

  it('clamps out-of-range body params', () => {
    const raw: any = createDefaultDoc();
    Object.assign(raw.objects['char-1'].body, {
      gender: 5,
      age: -2,
      weight: 9,
      muscle: -9,
      height: NaN,
      headSize: 1.5,
      style: 'bogus',
      styleAmount: 3,
      details: { 'buttocks/buttocks-volume-decr-incr': 4, 'bad key': 1, 'nose/nose-scale': 'x' },
    });
    const r = parseSceneDoc(JSON.parse(JSON.stringify(raw, (_k, v) => (Number.isNaN(v) ? null : v))));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const b = characterIn(r.doc, 'char-1')!.body;
    expect(b.gender).toBe(1);
    expect(b.age).toBe(0);
    expect(b.weight).toBe(1);
    expect(b.muscle).toBe(0);
    expect(b.height).toBe(DEFAULT_BODY.height);
    expect(b.details).toEqual({ 'buttocks/buttocks-volume-decr-incr': 1 });
    expect(b.headSize).toBe(1);
    expect(b.style).toBe('realistic');
    expect(b.styleAmount).toBe(1);
  });

  it('drops bad quats and unknown bones', () => {
    const raw: any = createDefaultDoc();
    raw.objects['char-1'].pose = {
      leftUpperArm: [0, 0, 0, 1],
      rightUpperArm: [0, 0, 1],
      head: [0, 'a', 0, 1],
      notABone: [0, 0, 0, 1],
    };
    const r = parseSceneDoc(raw);
    expect(r.ok).toBe(true);
    if (r.ok) expect(characterIn(r.doc, 'char-1')!.pose).toEqual({ leftUpperArm: [0, 0, 0, 1] });
  });
});

describe('parsePose / parseCamera hardening', () => {
  const parse = (patch: (raw: any) => void) => {
    const raw: any = JSON.parse(JSON.stringify(createDefaultDoc()));
    patch(raw);
    const r = parseSceneDoc(raw);
    if (!r.ok) throw new Error(r.reason);
    return r.doc;
  };

  it('drops zero-length and non-finite quaternions, keeps good ones', () => {
    const doc = parse((raw) => {
      raw.objects['char-1'].pose = {
        head: [0, 0, 0, 0],
        neck: [1e-8, 0, 0, 0],
        chest: [0, 0.5, 0, 0.5],
        spine: [0, 0, 0, null],
      };
    });
    const pose = characterIn(doc, 'char-1')!.pose;
    expect(pose.head).toBeUndefined();
    expect(pose.neck).toBeUndefined();
    expect(pose.spine).toBeUndefined();
    expect(pose.chest).toEqual([0, 0.5, 0, 0.5]);
  });

  it('camera falls back to the default doc camera values', () => {
    const doc = parse((raw) => {
      raw.camera = { position: 'x', target: [1], focalLengthMm: 'wide' };
    });
    expect(doc.camera).toEqual(createDefaultDoc().camera);
  });

  it('camera with position equal to target falls back to the default position and target', () => {
    const doc = parse((raw) => {
      raw.camera = { position: [1, 2, 3], target: [1, 2, 3], focalLengthMm: 50 };
    });
    const d = createDefaultDoc().camera;
    expect(doc.camera.position).toEqual(d.position);
    expect(doc.camera.target).toEqual(d.target);
    expect(doc.camera.focalLengthMm).toBe(50);
  });

  it('sanitizes posing settings, poseRootOffset, pins and ikPoles', () => {
    const doc = parse((raw) => {
      raw.posing = { jointLimits: 'yes', groundContact: false };
      raw.objects['char-1'].poseRootOffset = [12, -8, 0.25];
      raw.objects['char-1'].pins = {
        leftHand: { position: [0.2, 1.1, 0.3], rotation: [0, 2, 0, 2], pinned: true },
        rightHand: { position: [0.1, 1, 0], rotation: [0, 0, 0, 0], pinned: 'yes' },
        leftFoot: { position: [0, null, 0], pinned: true },
        bogusEffector: { position: [0, 0, 0], pinned: true },
      };
      raw.objects['char-1'].ikPoles = {
        leftArm: [0, 0, -1],
        rightLeg: [1, 2],
        notALimb: [0, 1, 0],
      };
    });

    expect(doc.posing).toEqual({ jointLimits: true, groundContact: false });
    const ch = characterIn(doc, 'char-1')!;
    expect(ch.poseRootOffset).toEqual([5, -5, 0.25]);
    expect(ch.pins.leftHand?.position).toEqual([0.2, 1.1, 0.3]);
    expect(ch.pins.leftHand?.pinned).toBe(true);
    expect(ch.pins.leftHand?.rotation?.[1]).toBeCloseTo(Math.SQRT1_2);
    expect(ch.pins.leftHand?.rotation?.[3]).toBeCloseTo(Math.SQRT1_2);
    expect(ch.pins.rightHand).toEqual({ position: [0.1, 1, 0], pinned: false });
    expect(ch.pins.leftFoot).toBeUndefined();
    expect((ch.pins as Record<string, unknown>).bogusEffector).toBeUndefined();
    expect(ch.ikPoles).toEqual({ leftArm: [0, 0, -1] });

    const docBadOffset = parse((raw) => {
      raw.objects['char-1'].poseRootOffset = ['x', 1, 2];
    });
    expect(characterIn(docBadOffset, 'char-1')!.poseRootOffset).toEqual([0, 0, 0]);
  });
});

describe('schema v3 — scene objects', () => {
  const parseAny = (patch: (raw: any) => void) => {
    const raw: any = JSON.parse(JSON.stringify(createDefaultDoc()));
    patch(raw);
    return parseSceneDoc(raw);
  };
  const obj = (extra: Record<string, unknown>) => ({
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    visible: true,
    locked: false,
    ...extra,
  });

  it('migrates v2 rotationY into an XYZ rotation and adds the new fields', () => {
    const v2 = {
      schemaVersion: 2,
      objects: {
        'char-1': {
          kind: 'character',
          id: 'char-1',
          name: 'Hero',
          position: [1, 0, -2],
          rotationY: 0.75,
          body: { ...DEFAULT_BODY },
          pose: {},
          poseRootOffset: [0, 0, 0],
          pins: {},
          ikPoles: {},
        },
      },
      order: ['char-1'],
      camera: { position: [0, 1.5, 3], target: [0, 0.9, 0], fovDeg: 45 },
      posing: { ...DEFAULT_POSING },
    };
    const r = parseSceneDoc(v2);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.migrated).toBe(true);
    expect(r.doc.schemaVersion).toBe(7);
    const ch = characterIn(r.doc, 'char-1')!;
    expect(ch.rotation).toEqual([0, 0.75, 0]);
    expect(ch.scale).toEqual([1, 1, 1]);
    expect(ch.visible).toBe(true);
    expect(ch.locked).toBe(false);
    expect(r.doc.environment).toBe('studio');
    expect(r.doc.grid).toBe(true);
  });

  it('round-trips a document with all four object kinds', () => {
    const r = parseAny((raw) => {
      raw.objects['group-1'] = obj({ kind: 'group', id: 'group-1', name: 'Group 1' });
      raw.objects['prop-1'] = obj({
        kind: 'prop',
        id: 'prop-1',
        name: 'Sword',
        prop: 'sword',
        variant: 2,
        parentId: 'group-1',
        attachment: { objectId: 'char-1', bone: 'rightHand', localPosition: [0, 0.1, 0], localQuat: [0, 0, 0, 1] },
      });
      raw.objects['animal-1'] = obj({ kind: 'animal', id: 'animal-1', name: 'Cat', species: 'cat', pose: { neck: [0, 0.2, 0, 0.98] } });
      raw.order = ['group-1', 'prop-1', 'animal-1', 'char-1'];
      raw.environment = 'street';
      raw.grid = false;
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.migrated).toBe(false);
    expect(r.doc.order).toEqual(['group-1', 'prop-1', 'animal-1', 'char-1']);
    expect(r.doc.environment).toBe('street');
    expect(r.doc.grid).toBe(false);
    const prop = r.doc.objects['prop-1']!;
    expect(prop.kind).toBe('prop');
    if (prop.kind === 'prop') {
      expect(prop.prop).toBe('sword');
      expect(prop.variant).toBe(2);
      expect(prop.attachment?.bone).toBe('rightHand');
    }
    expect(r.doc.objects['prop-1']!.parentId).toBe('group-1');
    const animal = r.doc.objects['animal-1']!;
    expect(animal.kind).toBe('animal');
    if (animal.kind === 'animal') expect(animal.pose.neck).toEqual([0, 0.2, 0, 0.98]);
  });

  it('rejects an unknown object kind or prop id', () => {
    expect(parseAny((raw) => (raw.objects['x-1'] = obj({ kind: 'spaceship', id: 'x-1' }))).ok).toBe(false);
    expect(parseAny((raw) => (raw.objects['p-1'] = obj({ kind: 'prop', id: 'p-1', prop: 'lightsaber', variant: 0 }))).ok).toBe(false);
    expect(parseAny((raw) => (raw.objects['a-1'] = obj({ kind: 'animal', id: 'a-1', species: 'dragon' }))).ok).toBe(false);
  });

  it('re-roots objects whose parent is missing, not a group, or part of a cycle', () => {
    const r = parseAny((raw) => {
      raw.objects['prop-1'] = obj({ kind: 'prop', id: 'prop-1', prop: 'cube', variant: 0, parentId: 'nope' });
      raw.objects['prop-2'] = obj({ kind: 'prop', id: 'prop-2', prop: 'cube', variant: 0, parentId: 'char-1' });
      raw.objects['group-1'] = obj({ kind: 'group', id: 'group-1', parentId: 'group-2' });
      raw.objects['group-2'] = obj({ kind: 'group', id: 'group-2', parentId: 'group-1' });
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.doc.objects['prop-1']!.parentId).toBeUndefined();
    expect(r.doc.objects['prop-2']!.parentId).toBeUndefined();
    // A cycle can't survive: at least one link is broken so no chain loops.
    const g1 = r.doc.objects['group-1']!.parentId;
    const g2 = r.doc.objects['group-2']!.parentId;
    expect(g1 === 'group-2' && g2 === 'group-1').toBe(false);
  });

  it('drops an attachment that targets a missing or non-character object', () => {
    const r = parseAny((raw) => {
      raw.objects['prop-1'] = obj({
        kind: 'prop',
        id: 'prop-1',
        prop: 'sword',
        variant: 0,
        attachment: { objectId: 'gone', bone: 'rightHand', localPosition: [0, 0, 0], localQuat: [0, 0, 0, 1] },
      });
      raw.objects['prop-2'] = obj({
        kind: 'prop',
        id: 'prop-2',
        prop: 'hat',
        variant: 0,
        attachment: { objectId: 'char-1', bone: 'notABone', localPosition: [0, 0, 0], localQuat: [0, 0, 0, 1] },
      });
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.doc.objects['prop-1']!.kind === 'prop' && r.doc.objects['prop-1']!.attachment).toBeUndefined();
    expect(r.doc.objects['prop-2']!.kind === 'prop' && r.doc.objects['prop-2']!.attachment).toBeUndefined();
  });

  it('clamps scale and sanitizes environment and grid', () => {
    const r = parseAny((raw) => {
      raw.objects['char-1'].scale = [0, 999, -3];
      raw.objects['char-1'].rotation = ['x', 1, 2];
      raw.environment = 'moon';
      raw.grid = 'yes';
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.doc.objects['char-1']!.scale).toEqual([0.05, 20, 0.05]);
    expect(r.doc.objects['char-1']!.rotation).toEqual([0, 0, 0]);
    expect(r.doc.environment).toBe('studio');
    expect(r.doc.grid).toBe(true);
  });

  it('defaults visible/locked and carries them through', () => {
    const d = createDefaultDoc();
    const r = parseSceneDoc(JSON.parse(JSON.stringify(d)));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.doc.objects['char-1']!.visible).toBe(true);
      expect(r.doc.objects['char-1']!.locked).toBe(false);
    }
    const hidden = parseAny((raw) => {
      delete raw.objects['char-1'].visible;
      delete raw.objects['char-1'].locked;
      raw.objects['char-1'].name = 'X';
    });
    expect(hidden.ok && hidden.doc.objects['char-1']!.visible).toBe(true);
  });
});

describe('poseIsDefault', () => {
  it('compares to the starting pose, treating q and -q as equal', async () => {
    const { poseIsDefault, RELAXED_POSE } = await import('../../src/doc/defaults');
    const q = RELAXED_POSE.leftUpperArm!;
    expect(poseIsDefault('leftUpperArm', q)).toBe(true);
    expect(poseIsDefault('leftUpperArm', [-q[0], -q[1], -q[2], -q[3]])).toBe(true);
    expect(poseIsDefault('leftUpperArm', [q[0] + 1e-5, q[1], q[2], q[3]])).toBe(true);
    expect(poseIsDefault('leftUpperArm', [0, 0, 0, 1])).toBe(false);
    expect(poseIsDefault('leftUpperArm', undefined)).toBe(false);
    // A joint with no default is at rest only when it has no entry (or identity).
    expect(poseIsDefault('head', undefined)).toBe(true);
    expect(poseIsDefault('head', [0, 0, 0, 1])).toBe(true);
    expect(poseIsDefault('head', [0, 0, 0, -1])).toBe(true);
    expect(poseIsDefault('head', [0, 0.3, 0, 0.95])).toBe(false);
  });
});
