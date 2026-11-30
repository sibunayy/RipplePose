import { describe, expect, it } from 'vitest';
import { createDefaultDoc, DEFAULT_BODY } from '../../src/doc/defaults';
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

  it('rejects future schemaVersion', () => {
    const r = parseSceneDoc({ ...createDefaultDoc(), schemaVersion: 2 });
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
