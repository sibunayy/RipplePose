import { describe, expect, it } from 'vitest';
import {
  createDefaultCamera,
  createDefaultDoc,
  createDefaultLighting,
  createDefaultLook,
  DEFAULT_BODY,
} from '../../src/doc/defaults';
import { CURRENT_SCHEMA, parseLook, parseSceneDoc } from '../../src/doc/schema';

describe('schema v5 — look & migrations', () => {
  it('creates v5 defaults with default look', () => {
    expect(CURRENT_SCHEMA).toBe(7);
    const doc = createDefaultDoc();
    expect(doc.schemaVersion).toBe(7);
    expect(doc.look).toEqual(createDefaultLook());
  });

  it('migrates v4 doc to v5 without mutating input', () => {
    const v4 = {
      schemaVersion: 4,
      objects: createDefaultDoc().objects,
      order: ['char-1'],
      camera: createDefaultCamera(),
      lighting: createDefaultLighting(),
      posing: { jointLimits: true, groundContact: true },
      environment: 'studio',
      grid: true,
    };
    const snap = JSON.stringify(v4);
    const r = parseSceneDoc(v4);
    expect(JSON.stringify(v4)).toBe(snap);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.migrated).toBe(true);
    expect(r.doc.schemaVersion).toBe(7);
    expect(r.doc.look).toEqual(createDefaultLook());
    expect(r.doc.lighting).toEqual(v4.lighting);
    expect(r.doc.camera).toEqual(v4.camera);
  });

  it('chains v3 -> v5 and v1 -> v5 migrations cleanly', () => {
    const v3 = {
      schemaVersion: 3,
      objects: createDefaultDoc().objects,
      order: ['char-1'],
      camera: { position: [0, 1.1, 3.0], target: [0, 0.88, 0], fovDeg: 40 },
      posing: { jointLimits: true, groundContact: true },
      environment: 'street',
      grid: false,
    };
    const r3 = parseSceneDoc(v3);
    expect(r3.ok).toBe(true);
    if (r3.ok) {
      expect(r3.migrated).toBe(true);
      expect(r3.doc.schemaVersion).toBe(7);
      expect(r3.doc.environment).toBe('street');
      expect(r3.doc.grid).toBe(false);
      expect(r3.doc.look).toEqual(createDefaultLook());
    }

    const v1 = {
      schemaVersion: 1,
      objects: {
        'char-1': {
          kind: 'character',
          id: 'char-1',
          name: 'Hero',
          position: [0, 0, 0],
          rotationY: 0.5,
          body: { ...DEFAULT_BODY },
          pose: {},
        },
      },
      order: ['char-1'],
      camera: { position: [0, 1, 3], target: [0, 1, 0], fovDeg: 40 },
    };
    const r1 = parseSceneDoc(v1);
    expect(r1.ok).toBe(true);
    if (r1.ok) {
      expect(r1.migrated).toBe(true);
      expect(r1.doc.schemaVersion).toBe(7);
      expect(r1.doc.look).toEqual(createDefaultLook());
    }
  });

  it('parseLook clamps all numeric ranges, enforces depthFar >= depthNear + 0.1, and validates hex & enums', () => {
    const d = createDefaultLook();
    const parsed = parseLook({
      preset: 'unknown-preset',
      style: 'wireframe',
      clayColor: 'red',
      toonEdgeStrength: 5,
      silhouetteColor: '#12345',
      silhouetteBgColor: '#ABCDEF',
      depthNear: 12,
      depthFar: 4, // less than depthNear + 0.1 -> should become 12.1
      lineArt: {
        thickness: 99,
        sensitivity: -1,
        inkColor: 'not-hex',
        paperColor: '#112233',
      },
      toneMapping: 'filmic-bogus',
      exposure: -9,
      grade: {
        temperature: 4,
        tint: -4,
        saturation: 10,
        contrast: 0.1,
        lift: 1,
        gain: 5,
      },
      post: {
        bloom: { enabled: 'yes', strength: 9, threshold: -1, radius: 3 },
        ssao: { enabled: true, intensity: 4, radius: 0 },
        vignette: 2,
        grain: -1,
        chromaticAberration: 5,
        sharpen: -0.5,
      },
    });

    expect(parsed.preset).toBe(d.preset);
    expect(parsed.style).toBe(d.style);
    expect(parsed.clayColor).toBe(d.clayColor);
    expect(parsed.toonEdgeStrength).toBe(1);
    expect(parsed.silhouetteColor).toBe(d.silhouetteColor);
    expect(parsed.silhouetteBgColor).toBe('#ABCDEF');
    expect(parsed.depthNear).toBe(12);
    expect(parsed.depthFar).toBeCloseTo(12.1, 6);
    expect(parsed.lineArt).toEqual({
      thickness: 3,
      sensitivity: 0.1,
      inkColor: d.lineArt.inkColor,
      paperColor: '#112233',
    });
    expect(parsed.toneMapping).toBe(d.toneMapping);
    expect(parsed.exposure).toBe(-2);
    expect(parsed.grade).toEqual({
      temperature: 1,
      tint: -1,
      saturation: 2,
      contrast: 0.5,
      lift: 0.3,
      gain: 1.5,
    });
    expect(parsed.post).toEqual({
      bloom: { enabled: false, strength: 2, threshold: 0, radius: 1 },
      ssao: { enabled: true, intensity: 1.5, radius: 0.05 },
      vignette: 1,
      grain: 0,
      chromaticAberration: 1,
      sharpen: 0,
    });
  });

  it('parseLook clamps depthNear upper bound and depthFar lower/upper bounds', () => {
    const low = parseLook({ depthNear: 0, depthFar: 0.1 });
    expect(low.depthNear).toBe(0.05);
    expect(low.depthFar).toBe(0.5);

    const high = parseLook({ depthNear: 50, depthFar: 120 });
    expect(high.depthNear).toBe(20);
    expect(high.depthFar).toBe(80);
  });
});
