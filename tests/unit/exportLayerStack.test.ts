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
    schemaVersion: 7,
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
          gender: 0.5,
          age: 0.5,
          muscle: 0.6,
          weight: 0.5,
          height: 0.5,
          proportions: 0.5,
          cupsize: 0.5,
          firmness: 0.5,
          details: {},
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
  it('groups and clips passes per object and backdrop in top-to-bottom order', () => {
    const doc = makeTestDoc();
    const tree = buildExportLayerTree(doc, {
      transparent: false,
      passes: ['depth', 'line-art', 'ao', 'colour-id'], // out of canonical order intentionally
      objectDepths: new Map([
        ['propFront', 2.0],
        ['propMid', 3.5],
        ['charBack', 6.0],
      ]),
    });

    expect(tree.map((n) => n.name)).toEqual(['Heroes', 'Table', 'Backdrop']);

    const heroes = tree[0]!;
    expect(heroes.kind).toBe('folder');
    if (heroes.kind === 'folder') {
      // Front-to-back inside group
      expect(heroes.children.map((c) => c.name)).toEqual(['Sword / Front', 'Hero Back']);
      const swordFolder = heroes.children[0]!;
      expect(swordFolder.kind).toBe('folder');
      if (swordFolder.kind === 'folder') {
        expect(swordFolder.id).toBe('object-group:propFront');
        expect(swordFolder.children.map((c) => c.name)).toEqual([
          'Line Art',
          'Colour ID',
          'Depth',
          'Ambient Occlusion',
          'Sword / Front',
        ]);
        expect(swordFolder.children[0]).toMatchObject({
          kind: 'pass',
          passId: 'line-art',
          blendMode: 'multiply',
          hidden: false,
          clipping: false,
          targetObjectId: 'propFront',
        });
        expect(swordFolder.children[1]).toMatchObject({
          kind: 'pass',
          passId: 'colour-id',
          blendMode: 'normal',
          hidden: true,
          clipping: true,
          targetObjectId: 'propFront',
        });
        expect(swordFolder.children[2]).toMatchObject({
          kind: 'pass',
          passId: 'depth',
          blendMode: 'normal',
          hidden: true,
          clipping: true,
          targetObjectId: 'propFront',
        });
        expect(swordFolder.children[3]).toMatchObject({
          kind: 'pass',
          passId: 'ao',
          blendMode: 'multiply',
          hidden: false,
          clipping: true,
          targetObjectId: 'propFront',
        });
        expect(swordFolder.children[4]).toMatchObject({
          kind: 'object',
          objectId: 'propFront',
        });
      }
    }

    const backdrop = tree[2]!;
    expect(backdrop.kind).toBe('folder');
    if (backdrop.kind === 'folder') {
      expect(backdrop.id).toBe('backdrop-group');
      // Backdrop omits line-art and colour-id
      expect(backdrop.children.map((c) => c.name)).toEqual([
        'Depth',
        'Ambient Occlusion',
        'Backdrop',
      ]);
      expect(backdrop.children[0]).toMatchObject({
        kind: 'pass',
        passId: 'depth',
        clipping: true,
        targetBackdrop: true,
      });
      expect(backdrop.children[1]).toMatchObject({
        kind: 'pass',
        passId: 'ao',
        clipping: true,
        targetBackdrop: true,
      });
      expect(backdrop.children[2]).toMatchObject({
        kind: 'backdrop',
        id: 'backdrop',
      });
    }
  });

  it('keeps plain object/backdrop leaves when no passes apply and omits Backdrop when transparent === true', () => {
    const doc = makeTestDoc();
    const treeNoPasses = buildExportLayerTree(doc, {
      transparent: true,
      passes: [],
      objectDepths: new Map(),
    });
    expect(treeNoPasses.map((n) => n.name)).toEqual(['Heroes', 'Table']);
    expect(treeNoPasses[1]!.kind).toBe('object');

    const treeLineArtOnly = buildExportLayerTree(doc, {
      transparent: false,
      passes: ['line-art'],
      objectDepths: new Map(),
    });
    // Backdrop does not get line-art, so it stays a plain leaf
    expect(treeLineArtOnly[2]).toMatchObject({ kind: 'backdrop', name: 'Backdrop' });
  });
});

describe('sanitizeFilenameSegment & flattenLayerTreeForZip', () => {
  it('sanitizes unsafe characters and falls back to layer', () => {
    expect(sanitizeFilenameSegment('Sword / Front:*?"<>|')).toBe('Sword_Front');
    expect(sanitizeFilenameSegment('   ...   ')).toBe('layer');
  });

  it('creates numbered collision-free zip paths for per-object folders', () => {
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
      '01_Heroes/01_Sword_Front/01_Line_Art.png',
      '01_Heroes/01_Sword_Front/02_Sword_Front.png',
      '01_Heroes/02_Hero_Back/01_Line_Art.png',
      '01_Heroes/02_Hero_Back/02_Hero_Back.png',
      '02_Table/01_Line_Art.png',
      '02_Table/02_Table.png',
      '03_Backdrop.png',
    ]);
  });
});
