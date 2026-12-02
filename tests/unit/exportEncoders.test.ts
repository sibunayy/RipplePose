import { initializeCanvas, readPsd } from 'ag-psd';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
  buildExportZipBlob,
  buildPsdBlob,
  trimRgbaToTightBounds,
} from '../../src/export/encoders';
import type { ExportLayerNode, TrimmedRgbaLayer } from '../../src/export/types';

function makeSolidPatch(
  canvasW: number,
  canvasH: number,
  x0: number,
  y0: number,
  w: number,
  h: number,
  rgba: [number, number, number, number],
): Uint8Array {
  const buf = new Uint8Array(canvasW * canvasH * 4);
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const idx = (y * canvasW + x) * 4;
      buf[idx] = rgba[0];
      buf[idx + 1] = rgba[1];
      buf[idx + 2] = rgba[2];
      buf[idx + 3] = rgba[3];
    }
  }
  return buf;
}

describe('trimRgbaToTightBounds', () => {
  it('returns empty trimmed layer for fully transparent buffer', () => {
    const empty = new Uint8Array(16 * 16 * 4);
    const trimmed = trimRgbaToTightBounds(empty, 16, 16);
    expect(trimmed.width).toBe(0);
    expect(trimmed.height).toBe(0);
    expect(trimmed.data.length).toBe(0);
  });

  it('crops tightly to non-zero alpha bounding box', () => {
    const buf = makeSolidPatch(10, 8, 3, 2, 4, 3, [200, 100, 50, 255]);
    const trimmed = trimRgbaToTightBounds(buf, 10, 8);
    expect(trimmed.left).toBe(3);
    expect(trimmed.top).toBe(2);
    expect(trimmed.right).toBe(7);
    expect(trimmed.bottom).toBe(5);
    expect(trimmed.width).toBe(4);
    expect(trimmed.height).toBe(3);
    expect(trimmed.data.length).toBe(4 * 3 * 4);
    expect(Array.from(trimmed.data.slice(0, 4))).toEqual([200, 100, 50, 255]);
  });
});

describe('buildPsdBlob round-trip', () => {
  it('writes per-object folders, clipping masks, blendModes, hidden flags, and trimmed pixel offsets in bottom-to-top PSD order', async () => {
    const width = 16;
    const height = 16;

    const lineArtTrimmed = trimRgbaToTightBounds(
      makeSolidPatch(width, height, 1, 1, 2, 2, [10, 10, 10, 255]),
      width,
      height,
    );
    const depthTrimmed = trimRgbaToTightBounds(
      makeSolidPatch(width, height, 3, 4, 4, 4, [128, 128, 128, 255]),
      width,
      height,
    );
    const aoTrimmed = trimRgbaToTightBounds(
      makeSolidPatch(width, height, 4, 5, 3, 4, [210, 210, 210, 255]),
      width,
      height,
    );
    const heroTrimmed = trimRgbaToTightBounds(
      makeSolidPatch(width, height, 4, 5, 3, 4, [255, 64, 32, 255]),
      width,
      height,
    );
    const backdropShadowTrimmed = trimRgbaToTightBounds(
      makeSolidPatch(width, height, 0, 0, 16, 16, [200, 200, 200, 255]),
      width,
      height,
    );
    const backdropTrimmed = trimRgbaToTightBounds(
      makeSolidPatch(width, height, 0, 0, 16, 16, [240, 240, 240, 255]),
      width,
      height,
    );

    const tree: ExportLayerNode[] = [
      {
        kind: 'folder',
        id: 'group:g1',
        name: 'Heroes',
        children: [
          {
            kind: 'folder',
            id: 'object-group:hero1',
            name: 'Hero 1',
            children: [
              {
                kind: 'pass',
                id: 'pass:hero1:line-art',
                passId: 'line-art',
                name: 'Line Art',
                blendMode: 'multiply',
                hidden: false,
                targetObjectId: 'hero1',
                clipping: false,
              },
              {
                kind: 'pass',
                id: 'pass:hero1:depth',
                passId: 'depth',
                name: 'Depth',
                blendMode: 'normal',
                hidden: true,
                targetObjectId: 'hero1',
                clipping: true,
              },
              {
                kind: 'pass',
                id: 'pass:hero1:ao',
                passId: 'ao',
                name: 'Ambient Occlusion',
                blendMode: 'multiply',
                hidden: false,
                targetObjectId: 'hero1',
                clipping: true,
              },
              {
                kind: 'object',
                id: 'object:hero1',
                objectId: 'hero1',
                name: 'Hero 1',
              },
            ],
          },
        ],
      },
      {
        kind: 'folder',
        id: 'backdrop-group',
        name: 'Backdrop',
        children: [
          {
            kind: 'pass',
            id: 'pass:backdrop:shadows',
            passId: 'shadows',
            name: 'Shadows',
            blendMode: 'multiply',
            hidden: false,
            targetBackdrop: true,
            clipping: true,
          },
          {
            kind: 'backdrop',
            id: 'backdrop',
            name: 'Backdrop',
          },
        ],
      },
    ];

    const layerData = new Map<string, TrimmedRgbaLayer>([
      ['pass:hero1:line-art', lineArtTrimmed],
      ['pass:hero1:depth', depthTrimmed],
      ['pass:hero1:ao', aoTrimmed],
      ['object:hero1', heroTrimmed],
      ['pass:backdrop:shadows', backdropShadowTrimmed],
      ['backdrop', backdropTrimmed],
    ]);

    const blob = await buildPsdBlob({ width, height, tree, layerData });
    expect(blob.type).toBe('image/vnd.adobe.photoshop');

    initializeCanvas(
      () => {
        throw new Error('Unexpected canvas allocation');
      },
      (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }) as ImageData,
    );

    const psd = readPsd(await blob.arrayBuffer(), { useImageData: true });
    expect(psd.width).toBe(16);
    expect(psd.height).toBe(16);

    // Bottom-to-top root order: Backdrop -> Heroes
    expect(psd.children?.map((c) => c.name)).toEqual(['Backdrop', 'Heroes']);

    const backdropFolder = psd.children![0]!;
    expect(backdropFolder.children?.map((c) => c.name)).toEqual(['Backdrop', 'Shadows']);
    expect(!!backdropFolder.children![0]!.clipping).toBe(false);
    expect(backdropFolder.children![1]).toMatchObject({
      blendMode: 'multiply',
      hidden: false,
      clipping: true,
    });

    const heroes = psd.children![1]!;
    expect(heroes.blendMode).toBe('pass through');
    expect(heroes.opened).toBe(true);
    const heroFolder = heroes.children![0]!;
    expect(heroFolder.name).toBe('Hero 1');
    // Bottom-to-top inside Hero 1 folder: Hero 1 (base) -> Ambient Occlusion (clipped) -> Depth (clipped) -> Line Art (unclipped)
    expect(heroFolder.children?.map((c) => c.name)).toEqual([
      'Hero 1',
      'Ambient Occlusion',
      'Depth',
      'Line Art',
    ]);

    const heroBase = heroFolder.children![0]!;
    expect(!!heroBase.clipping).toBe(false);
    expect(heroBase.left).toBe(4);
    expect(heroBase.top).toBe(5);
    expect(heroBase.right).toBe(7);
    expect(heroBase.bottom).toBe(9);
    expect(heroBase.imageData?.width).toBe(3);
    expect(heroBase.imageData?.height).toBe(4);
    expect(Array.from(heroBase.imageData!.data.slice(0, 4))).toEqual([255, 64, 32, 255]);

    const aoLayer = heroFolder.children![1]!;
    expect(aoLayer).toMatchObject({ blendMode: 'multiply', hidden: false, clipping: true });

    const depthLayer = heroFolder.children![2]!;
    expect(depthLayer).toMatchObject({ blendMode: 'normal', hidden: true, clipping: true });

    const lineArtLayer = heroFolder.children![3]!;
    expect(lineArtLayer).toMatchObject({ blendMode: 'multiply', hidden: false });
    expect(!!lineArtLayer.clipping).toBe(false);
  });
});

describe('buildExportZipBlob round-trip', () => {
  it('packages PNG entries and manifest.json cleanly', async () => {
    const fakePng = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const manifest = { width: 1920, height: 1080, layers: ['01_Hero.png'] };

    const blob = await buildExportZipBlob({
      entries: [{ path: '01_Hero.png', bytes: fakePng }],
      manifestJson: manifest,
    });
    expect(blob.type).toBe('application/zip');

    const unzipped = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    expect(Object.keys(unzipped).sort()).toEqual(['01_Hero.png', 'manifest.json']);
    expect(Array.from(unzipped['01_Hero.png']!)).toEqual(Array.from(fakePng));
    expect(JSON.parse(strFromU8(unzipped['manifest.json']!))).toEqual(manifest);
  });
});
