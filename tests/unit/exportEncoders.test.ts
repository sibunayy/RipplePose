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
  it('writes nested folders, blendModes, hidden flags, and trimmed pixel offsets in bottom-to-top PSD order', async () => {
    const width = 16;
    const height = 16;

    const lineArtTrimmed = trimRgbaToTightBounds(
      makeSolidPatch(width, height, 1, 1, 2, 2, [10, 10, 10, 255]),
      width,
      height,
    );
    const depthTrimmed = trimRgbaToTightBounds(
      makeSolidPatch(width, height, 0, 0, 16, 16, [128, 128, 128, 255]),
      width,
      height,
    );
    const heroTrimmed = trimRgbaToTightBounds(
      makeSolidPatch(width, height, 4, 5, 3, 4, [255, 64, 32, 255]),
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
        id: 'folder:extra-passes',
        name: 'Extra Passes',
        children: [
          {
            kind: 'pass',
            id: 'pass:line-art',
            passId: 'line-art',
            name: 'Line Art',
            blendMode: 'multiply',
            hidden: false,
          },
          {
            kind: 'pass',
            id: 'pass:depth',
            passId: 'depth',
            name: 'Depth',
            blendMode: 'normal',
            hidden: true,
          },
        ],
      },
      {
        kind: 'folder',
        id: 'group:g1',
        name: 'Heroes',
        children: [
          {
            kind: 'object',
            id: 'object:hero1',
            objectId: 'hero1',
            name: 'Hero 1',
          },
        ],
      },
      {
        kind: 'backdrop',
        id: 'backdrop',
        name: 'Backdrop',
      },
    ];

    const layerData = new Map<string, TrimmedRgbaLayer>([
      ['pass:line-art', lineArtTrimmed],
      ['pass:depth', depthTrimmed],
      ['object:hero1', heroTrimmed],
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

    // Bottom-to-top root order: Backdrop -> Heroes -> Extra Passes
    expect(psd.children?.map((c) => c.name)).toEqual(['Backdrop', 'Heroes', 'Extra Passes']);

    const heroes = psd.children![1]!;
    expect(heroes.blendMode).toBe('pass through');
    expect(heroes.opened).toBe(true);
    const hero1 = heroes.children![0]!;
    expect(hero1.name).toBe('Hero 1');
    expect(hero1.left).toBe(4);
    expect(hero1.top).toBe(5);
    expect(hero1.right).toBe(7);
    expect(hero1.bottom).toBe(9);
    expect(hero1.imageData?.width).toBe(3);
    expect(hero1.imageData?.height).toBe(4);
    expect(Array.from(hero1.imageData!.data.slice(0, 4))).toEqual([255, 64, 32, 255]);

    const extra = psd.children![2]!;
    // Bottom-to-top inside Extra Passes: Depth -> Line Art
    expect(extra.children?.map((c) => c.name)).toEqual(['Depth', 'Line Art']);
    expect(extra.children![0]).toMatchObject({ blendMode: 'normal', hidden: true });
    expect(extra.children![1]).toMatchObject({ blendMode: 'multiply', hidden: false });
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
