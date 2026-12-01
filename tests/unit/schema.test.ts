import { describe, expect, it } from 'vitest';
import { createDefaultDoc, DEFAULT_BODY, DEFAULT_POSING } from '../../src/doc/defaults';
import { parseSceneDoc } from '../../src/doc/schema';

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
    doc.objects['char-1']!.poseRootOffset = [0.1, -0.35, 0.05];
    doc.objects['char-1']!.pins = {
      leftFoot: { position: [-0.1, 0.08, 0], pinned: true },
      rightHand: { position: [0.3, 1.2, 0.2], rotation: [0, 0, 0, 1], pinned: false },
    };
    doc.objects['char-1']!.ikPoles = {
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
          body: { ...DEFAULT_BODY, sex: 0.9, height: 0.5 },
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
    expect(r.doc.schemaVersion).toBe(2);
    expect(r.doc.posing).toEqual(DEFAULT_POSING);
    expect(r.doc.camera).toEqual(v1.camera);
    expect(r.doc.order).toEqual(['char-1']);
    const ch = r.doc.objects['char-1']!;
    expect(ch.name).toBe('Hero');
    expect(ch.position).toEqual([1, 0, -2]);
    expect(ch.rotationY).toBe(0.75);
    expect(ch.body.sex).toBe(0.9);
    expect(ch.body.height).toBe(0.5);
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
    expect(r.doc.schemaVersion).toBe(2);
    expect(r.doc.objects['char-1']?.kind).toBe('character');
    expect(r.doc.objects['char-1']?.name).toBe('Legacy');
  });

  it('rejects future schemaVersion', () => {
    const r = parseSceneDoc({ ...createDefaultDoc(), schemaVersion: 3 });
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
      sex: 5,
      age: -2,
      weight: 9,
      muscle: -9,
      height: NaN,
      headSize: 1.5,
      style: 'bogus',
      styleAmount: 3,
    });
    const r = parseSceneDoc(JSON.parse(JSON.stringify(raw, (_k, v) => (Number.isNaN(v) ? null : v))));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const b = r.doc.objects['char-1']!.body;
    expect(b.sex).toBe(1);
    expect(b.age).toBe(0);
    expect(b.weight).toBe(1);
    expect(b.muscle).toBe(-1);
    expect(b.height).toBe(DEFAULT_BODY.height);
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
    if (r.ok) expect(r.doc.objects['char-1']!.pose).toEqual({ leftUpperArm: [0, 0, 0, 1] });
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
    const pose = doc.objects['char-1']!.pose;
    expect(pose.head).toBeUndefined();
    expect(pose.neck).toBeUndefined();
    expect(pose.spine).toBeUndefined();
    expect(pose.chest).toEqual([0, 0.5, 0, 0.5]);
  });

  it('camera falls back to the default doc camera values', () => {
    const doc = parse((raw) => {
      raw.camera = { position: 'x', target: [1], fovDeg: 'wide' };
    });
    expect(doc.camera).toEqual(createDefaultDoc().camera);
  });

  it('camera with position equal to target falls back to the default position and target', () => {
    const doc = parse((raw) => {
      raw.camera = { position: [1, 2, 3], target: [1, 2, 3], fovDeg: 55 };
    });
    const d = createDefaultDoc().camera;
    expect(doc.camera.position).toEqual(d.position);
    expect(doc.camera.target).toEqual(d.target);
    expect(doc.camera.fovDeg).toBe(55);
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
    const ch = doc.objects['char-1']!;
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
    expect(docBadOffset.objects['char-1']!.poseRootOffset).toEqual([0, 0, 0]);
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
