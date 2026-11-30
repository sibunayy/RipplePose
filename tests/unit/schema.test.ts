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
