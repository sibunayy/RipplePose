import { beforeEach, describe, expect, it } from 'vitest';
import {
  createDefaultCamera,
  createDefaultDoc,
  createDefaultLighting,
  createDefaultSceneDoc,
  DEFAULT_BODY,
} from '../../src/doc/defaults';
import { CURRENT_SCHEMA, parseSceneDoc } from '../../src/doc/schema';
import { DOF_ALLOWED, MAX_SHADOW_CASTERS, POINT_SHADOW_MAP } from '../../src/platform/quality';
import { useScene } from '../../src/store/sceneStore';
import { useUi } from '../../src/ui/uiStore';

describe('schema v4 — light & camera', () => {
  it('creates v4 defaults with studio-3point lighting and 33mm camera', () => {
    expect(CURRENT_SCHEMA).toBe(6);
    const doc = createDefaultSceneDoc();
    expect(doc.schemaVersion).toBe(6);
    expect(doc).toEqual(createDefaultDoc());
    expect(doc.camera.focalLengthMm).toBe(33);
    expect(doc.camera.projection).toBe('perspective');
    expect(doc.camera.orthoHeight).toBeCloseTo(2.18, 2);
    expect(doc.lighting.preset).toBe('studio-3point');
    expect(doc.lighting.lights).toHaveLength(3);
    expect(doc.lighting.lights[0]!.id).toBe('key');
    expect(doc.lighting.lights[0]!.castShadow).toBe(true);
    expect(doc.lighting.hdri.id).toBe('studio');
  });

  it('migrates v3 doc to v4 without mutating input', () => {
    const v3 = {
      schemaVersion: 3,
      objects: createDefaultDoc().objects,
      order: ['char-1'],
      camera: { position: [0, 1.1, 3.0], target: [0, 0.88, 0], fovDeg: 40 },
      posing: { jointLimits: true, groundContact: true },
      environment: 'studio',
      grid: true,
    };
    const snap = JSON.stringify(v3);
    const r = parseSceneDoc(v3);
    expect(JSON.stringify(v3)).toBe(snap);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.migrated).toBe(true);
    expect(r.doc.schemaVersion).toBe(6);
    expect(r.doc.camera.focalLengthMm).toBe(33);
    expect((r.doc.camera as unknown as Record<string, unknown>).fovDeg).toBeUndefined();
    expect(r.doc.camera.projection).toBe('perspective');
    expect(r.doc.camera.orthoHeight).toBeGreaterThan(2);
    expect(r.doc.lighting).toEqual(createDefaultLighting());
  });

  it('clamps and sanitizes all v4 camera fields and bookmarks', () => {
    const raw: any = JSON.parse(JSON.stringify(createDefaultDoc()));
    raw.camera.focalLengthMm = 500;
    raw.camera.projection = 'isometric';
    raw.camera.orthoHeight = 0.01;
    raw.camera.frame = { preset: 'bad', widthPx: 10, heightPx: 99999 };
    raw.camera.dof = { enabled: 'yes', focusDistance: 100, aperture: 0.5 };
    raw.camera.overlays = { thirds: true, golden: 'no', center: true, safe: 1, horizon: true };
    raw.camera.bookmarks = [
      { id: '', name: 'EmptyId', position: [0, 1, 2], target: [0, 0, 0], focalLengthMm: 50, projection: 'perspective', orthoHeight: 2 },
      { id: 'b1', name: 'Shot 1', position: [0, 1, 2], target: [0, 0, 0], focalLengthMm: 5, projection: 'orthographic', orthoHeight: 50 },
      { id: 'b1', name: 'DupId', position: [0, 1, 2], target: [0, 0, 0], focalLengthMm: 50, projection: 'perspective', orthoHeight: 2 },
      { id: 'b2', name: 'Shot 1', position: [0, 1, 2], target: [0, 0, 0], focalLengthMm: 50, projection: 'perspective', orthoHeight: 2 },
      ...Array.from({ length: 15 }, (_, i) => ({
        id: `extra-${i}`,
        name: `Extra ${i}`,
        position: [0, 1, 2],
        target: [0, 0, 0],
        focalLengthMm: 50,
        projection: 'perspective',
        orthoHeight: 2,
      })),
    ];

    const r = parseSceneDoc(raw);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.doc.camera.focalLengthMm).toBe(200);
    expect(r.doc.camera.projection).toBe('perspective');
    expect(r.doc.camera.orthoHeight).toBe(0.3);
    expect(r.doc.camera.frame).toEqual({ preset: 'free', widthPx: 256, heightPx: 8192 });
    expect(r.doc.camera.dof).toEqual({ enabled: false, focusDistance: 30, aperture: 1.4, rolloff: 0.5 });
    expect(r.doc.camera.overlays).toEqual({ thirds: true, golden: false, center: true, safe: false, horizon: true });
    expect(r.doc.camera.bookmarks).toHaveLength(12);
    expect(r.doc.camera.bookmarks[0]).toMatchObject({
      id: 'b1',
      name: 'Shot 1',
      focalLengthMm: 14,
      projection: 'orthographic',
      orthoHeight: 30,
    });
  });

  it('clamps and sanitizes all v4 lighting fields', () => {
    const raw: any = JSON.parse(JSON.stringify(createDefaultDoc()));
    raw.lighting = {
      preset: 'unknown-preset',
      ambientIntensity: 9,
      hdri: { id: 'invalid-hdri', intensity: 10, rotationDeg: -45, showBackground: 'yes' },
      lights: [
        {
          id: 'l1',
          name: 'Main',
          role: 'key',
          kind: 'spot',
          enabled: true,
          kelvin: 1000,
          intensity: 50,
          azimuthDeg: 200,
          elevationDeg: -80,
          distance: 100,
          castShadow: true,
          softness: 3,
          spotAngleDeg: 120,
          areaSize: [0.05, 12],
          color: '#ff8800',
        },
        {
          id: 'l1', // duplicate id should be skipped
          name: 'Dup',
        },
        {
          id: 'l2',
          name: 'BadColor',
          color: 'red',
        },
        ...Array.from({ length: 10 }, (_, i) => ({ id: `x-${i}`, name: `X ${i}` })),
      ],
    };

    const r = parseSceneDoc(raw);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.doc.lighting.preset).toBe('studio-3point');
    expect(r.doc.lighting.ambientIntensity).toBe(2);
    expect(r.doc.lighting.hdri).toEqual({ id: 'studio', intensity: 3, rotationDeg: 315, showBackground: false });
    expect(r.doc.lighting.lights).toHaveLength(8);
    expect(r.doc.lighting.lights[0]).toMatchObject({
      id: 'l1',
      kind: 'spot',
      kelvin: 1800,
      intensity: 10,
      azimuthDeg: -160,
      elevationDeg: -45,
      distance: 12,
      softness: 1,
      spotAngleDeg: 85,
      areaSize: [0.3, 6],
      color: '#ff8800',
    });
    expect(r.doc.lighting.lights[1]!.id).toBe('l2');
    expect(r.doc.lighting.lights[1]!.color).toBeUndefined();
  });

  it('chains v1 -> v4 migration cleanly', () => {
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
    const r = parseSceneDoc(v1);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.migrated).toBe(true);
    expect(r.doc.schemaVersion).toBe(6);
    expect(r.doc.camera.focalLengthMm).toBe(33);
    expect(r.doc.lighting.lights).toHaveLength(3);
  });
});

describe('Phase 4 store & quality contracts', () => {
  beforeEach(() => {
    useScene.getState().replaceDoc(createDefaultDoc());
  });

  it('setCamera merges partial updates without clobbering frame/dof/overlays/bookmarks', () => {
    useScene.getState().edit((d) => {
      d.camera.frame = { preset: '16:9', widthPx: 1920, heightPx: 1080 };
      d.camera.dof = { enabled: true, focusDistance: 2.5, aperture: 2.0 };
      d.camera.overlays.thirds = true;
      d.camera.projection = 'orthographic';
    });
    const revBefore = useScene.getState().revision;
    useScene.getState().setCamera({ position: [1, 2, 3], target: [0, 1, 0] });
    const cam = useScene.getState().doc.camera;
    expect(useScene.getState().revision).toBe(revBefore + 1);
    expect(cam.position).toEqual([1, 2, 3]);
    expect(cam.target).toEqual([0, 1, 0]);
    expect(cam.focalLengthMm).toBe(createDefaultCamera().focalLengthMm);
    expect(cam.frame.preset).toBe('16:9');
    expect(cam.dof.enabled).toBe(true);
    expect(cam.overlays.thirds).toBe(true);
    expect(cam.projection).toBe('orthographic');
  });

  it('exposes Phase 4 quality budgets', () => {
    expect(MAX_SHADOW_CASTERS).toEqual({ low: 1, medium: 2, high: 3, ultra: 4 });
    expect(DOF_ALLOWED).toEqual({ low: false, medium: true, high: true, ultra: true });
    expect(POINT_SHADOW_MAP).toEqual({ low: 256, medium: 512, high: 512, ultra: 512 });
  });

  it('manages Phase 4 uiStore state and mutual exclusion with attachingPropId', () => {
    const ui = useUi.getState();
    expect(ui.studioSubTab).toBe('light');
    expect(ui.selectedLightId).toBe('key');
    expect(ui.canvasTool).toBe('pose');
    expect(ui.cameraMode).toBe('shot');
    expect(ui.freeCamera).toBeNull();

    ui.setStudioSubTab('camera');
    ui.setSelectedLightId('rim');
    ui.setCameraMode('free');
    ui.setFreeCamera({ position: [2, 2, 2], target: [0, 1, 0], orthoHeight: 2.5 });
    expect(useUi.getState().studioSubTab).toBe('camera');
    expect(useUi.getState().selectedLightId).toBe('rim');
    expect(useUi.getState().cameraMode).toBe('free');
    expect(useUi.getState().freeCamera?.orthoHeight).toBe(2.5);

    ui.setAttachingPropId('prop-1');
    expect(useUi.getState().attachingPropId).toBe('prop-1');
    ui.setCanvasTool('dragLight');
    expect(useUi.getState().canvasTool).toBe('dragLight');
    expect(useUi.getState().attachingPropId).toBeNull();

    ui.setAttachingPropId('prop-2');
    expect(useUi.getState().attachingPropId).toBe('prop-2');
    expect(useUi.getState().canvasTool).toBe('pose');
  });
});
