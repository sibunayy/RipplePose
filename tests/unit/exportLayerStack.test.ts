import { describe, expect, it } from 'vitest';
import type { SceneDoc } from '../../src/doc/types';
import {
  buildColourIdMap,
  buildExportLayerTree,
  colourIdForIndex,
  flattenLayerTreeForZip,
  sanitizeFilenameSegment,
} from '../../src/export/layerStack';

function makeTestDoc(): SceneDoc {
  return {
    schemaVersion: 5,
    objects: {
      grp1: {
        id: 'grp1',
        name: 'Heroes',
        kind: 'group',
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        visible: true,
        locked: false,
      },
      grpEmpty: {
        id: 'grpEmpty',
        name: 'Empty Group',
        kind: 'group',
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        visible: true,
        locked: false,
      },
      grpHidden: {
        id: 'grpHidden',
        name: 'Hidden Group',
        kind: 'group',
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        visible: false,
        locked: false,
      },
      charBack: {
        id: 'charBack',
        name: 'Hero Back',
        kind: 'character',
        parentId: 'grp1',
        position: [0, 0, -2],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        visible: true,
        locked: false,
        body: {
          sex: 0.5,
          age: 0.4,
          weight: 0,
          muscle: 0.2,
          height: 0,
          headSize: 0,
          style: 'realistic',
          styleAmount: 0,
        },
        pose: {},
        poseRootOffset: [0, 0, 0],
        pins: {},
        ikPoles: {},
      },
      propFront: {
        id: 'propFront',
        name: 'Sword / Front',
        kind: 'prop',
        parentId: 'grp1',
        prop: 'sword',
        variant: 0,
        position: [0, 0, 1],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        visible: true,
        locked: false,
      },
      propMid: {
        id: 'propMid',
        name: 'Table',
        kind: 'prop',
        prop: 'table',
        variant: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        visible: true,
        locked: false,
      },
      propInHiddenGroup: {
        id: 'propInHiddenGroup',
        name: 'Hidden Prop',
        kind: 'prop',
        parentId: 'grpHidden',
        prop: 'cube',
        variant: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        visible: true,
        locked: false,
      },
    },
    order: ['grp1', 'grpEmpty', 'grpHidden', 'charBack', 'propFront', 'propMid', 'propInHiddenGroup'],
    camera: {
      position: [0, 1.5, 4],
      target: [0, 1, 0],
      focalLengthMm: 50,
      projection: 'perspective',
      orthoHeight: 3,
      frame: { preset: 'free', widthPx: 1920, heightPx: 1080 },
      dof: { enabled: false, focusDistance: 4, aperture: 2.8 },
      overlays: { thirds: false, golden: false, center: false, safe: false, horizon: false },
      bookmarks: [],
    },
    lighting: {
      preset: 'studio-3point',
      lights: [],
      hdri: { id: 'studio', intensity: 1, rotationDeg: 0, showBackground: false },
      ambientIntensity: 0.3,
    },
    look: {
      preset: 'default',
      style: 'shaded',
      clayColor: '#cccccc',
      toonEdgeStrength: 0.5,
      silhouetteColor: '#111111',
      silhouetteBgColor: '#ffffff',
      depthNear: 0.5,
      depthFar: 20,
      lineArt: { thickness: 1, sensitivity: 0.5, inkColor: '#111111', paperColor: '#ffffff' },
      toneMapping: 'aces',
      exposure: 0,
      grade: { temperature: 0, tint: 0, saturation: 1, contrast: 1, lift: 0, gain: 1 },
      post: {
        bloom: { enabled: false, strength: 0.5, threshold: 0.8, radius: 0.4 },
        ssao: { enabled: false, intensity: 0.5, radius: 0.3 },
        vignette: 0,
        grain: 0,
        chromaticAberration: 0,
        sharpen: 0,
      },
    },
    posing: { jointLimits: true, groundContact: true },
    environment: 'studio',
    grid: true,
  };
}

describe('colourIdForIndex & buildColourIdMap', () => {
  it('generates distinct #rrggbb hex colours for adjacent indices', () => {
    const colours = Array.from({ length: 12 }, (_, i) => colourIdForIndex(i));
    for (const hex of colours) {
      expect(hex).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(new Set(colours).size).toBe(12);
  });

  it('builds map and legend only for effectively visible non-group objects', () => {
    const doc = makeTestDoc();
    const { map, legend } = buildColourIdMap(doc);
    expect(legend.map((l) => l.objectId)).toEqual(['charBack', 'propFront', 'propMid']);
    expect(map.get('propInHiddenGroup')).toBeUndefined();
    expect(map.get('grp1')).toBeUndefined();
  });
});

describe('buildExportLayerTree', () => {
  it('orders Extra Passes at top, objects front-to-back, and Backdrop at bottom', () => {
    const doc = makeTestDoc();
    const tree = buildExportLayerTree(doc, {
      transparent: false,
      passes: ['depth', 'line-art'], // out of canonical order intentionally
      objectDepths: new Map([
        ['propFront', 2.0],
        ['propMid', 3.5],
        ['charBack', 6.0],
      ]),
    });

    expect(tree.map((n) => n.name)).toEqual(['Extra Passes', 'Heroes', 'Table', 'Backdrop']);

    const extra = tree[0]!;
    expect(extra.kind).toBe('folder');
    if (extra.kind === 'folder') {
      // Canonical order: line-art before depth
      expect(extra.children.map((c) => c.name)).toEqual(['Line Art', 'Depth']);
      expect(extra.children[0]).toMatchObject({ kind: 'pass', blendMode: 'multiply', hidden: false });
      expect(extra.children[1]).toMatchObject({ kind: 'pass', blendMode: 'normal', hidden: true });
    }

    const heroes = tree[1]!;
    expect(heroes.kind).toBe('folder');
    if (heroes.kind === 'folder') {
      // Front-to-back inside group
      expect(heroes.children.map((c) => c.name)).toEqual(['Sword / Front', 'Hero Back']);
    }
  });

  it('omits Backdrop when transparent === true and skips empty/hidden groups', () => {
    const doc = makeTestDoc();
    const tree = buildExportLayerTree(doc, {
      transparent: true,
      passes: [],
      objectDepths: new Map(),
    });
    expect(tree.map((n) => n.name)).toEqual(['Heroes', 'Table']);
  });
});

describe('sanitizeFilenameSegment & flattenLayerTreeForZip', () => {
  it('sanitizes unsafe characters and falls back to layer', () => {
    expect(sanitizeFilenameSegment('Sword / Front:*?"<>|')).toBe('Sword_Front');
    expect(sanitizeFilenameSegment('   ...   ')).toBe('layer');
  });

  it('creates numbered collision-free zip paths', () => {
    const doc = makeTestDoc();
    const tree = buildExportLayerTree(doc, {
      transparent: false,
      passes: ['line-art'],
      objectDepths: new Map([
        ['propFront', 1],
        ['propMid', 2],
        ['charBack', 3],
      ]),
    });
    const flat = flattenLayerTreeForZip(tree);
    expect(flat.map((f) => f.zipPath)).toEqual([
      '01_Extra_Passes/01_Line_Art.png',
      '02_Heroes/01_Sword_Front.png',
      '02_Heroes/02_Hero_Back.png',
      '03_Table.png',
      '04_Backdrop.png',
    ]);
  });
});
