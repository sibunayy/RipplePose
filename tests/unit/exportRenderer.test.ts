import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createDefaultDoc } from '../../src/doc/defaults';
import { computeTileGrid } from '../../src/export/memoryBudget';
import { computeViewfinderRect, focalLengthToFovDeg } from '../../src/viewport/cameraMath';
import {
  applyTileCameraProjection,
  computeObjectCameraDepths,
  createShotExportCamera,
} from '../../src/viewport/exportRenderer';

describe('createShotExportCamera', () => {
  const viewportCss = { width: 1000, height: 800 };

  it('builds a PerspectiveCamera from doc.camera for free frame (vfRatio = 1)', () => {
    const doc = createDefaultDoc();
    doc.camera.projection = 'perspective';
    doc.camera.focalLengthMm = 50;
    doc.camera.position = [1, 2, 5];
    doc.camera.target = [0, 1, 0];
    doc.camera.frame = { preset: 'free', widthPx: 1920, heightPx: 1080 };

    const cam = createShotExportCamera(doc, 2000, 1600, viewportCss);
    expect((cam as THREE.PerspectiveCamera).isPerspectiveCamera).toBe(true);
    const persp = cam as THREE.PerspectiveCamera;

    const expectedFov = focalLengthToFovDeg(50);
    expect(persp.fov).toBeCloseTo(expectedFov, 5);
    expect(persp.aspect).toBeCloseTo(2000 / 1600, 5);
    expect(persp.near).toBe(0.05);
    expect(persp.far).toBe(200);
    expect(persp.position.toArray()).toEqual([1, 2, 5]);
  });

  it('scales PerspectiveCamera FOV by vfRatio for 16:9 and a4-portrait frames', () => {
    for (const frame of [
      { preset: '16:9' as const, widthPx: 1920, heightPx: 1080 },
      { preset: 'a4-portrait' as const, widthPx: 2480, heightPx: 3508 },
    ]) {
      const doc = createDefaultDoc();
      doc.camera.projection = 'perspective';
      doc.camera.focalLengthMm = 35;
      doc.camera.frame = frame;

      const vf = computeViewfinderRect(viewportCss, frame);
      const vfRatio = vf.height / viewportCss.height;
      const baseFovRad = THREE.MathUtils.degToRad(focalLengthToFovDeg(35));
      const expectedFovDeg = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(baseFovRad / 2) * vfRatio));

      const cam = createShotExportCamera(doc, frame.widthPx, frame.heightPx, viewportCss);
      const persp = cam as THREE.PerspectiveCamera;
      expect(persp.fov).toBeCloseTo(expectedFovDeg, 5);
      expect(persp.aspect).toBeCloseTo(frame.widthPx / frame.heightPx, 5);
    }
  });

  it('builds an OrthographicCamera from doc.camera for free and fixed frames', () => {
    const doc = createDefaultDoc();
    doc.camera.projection = 'orthographic';
    doc.camera.orthoHeight = 4.2;
    doc.camera.position = [2, 3, 4];
    doc.camera.target = [0, 1, 0];

    // Free frame
    doc.camera.frame = { preset: 'free', widthPx: 1920, heightPx: 1080 };
    const freeCam = createShotExportCamera(doc, 1000, 800, viewportCss) as THREE.OrthographicCamera;
    expect(freeCam.isOrthographicCamera).toBe(true);
    expect(freeCam.top - freeCam.bottom).toBeCloseTo(4.2, 5);
    expect(freeCam.right - freeCam.left).toBeCloseTo(4.2 * (1000 / 800), 5);
    expect(freeCam.near).toBe(-50);
    expect(freeCam.far).toBe(200);

    // 16:9 frame
    doc.camera.frame = { preset: '16:9', widthPx: 1920, heightPx: 1080 };
    const vf = computeViewfinderRect(viewportCss, doc.camera.frame);
    const vfRatio = vf.height / viewportCss.height;
    const expectedH = 4.2 * vfRatio;
    const expectedW = expectedH * (1920 / 1080);

    const fixedCam = createShotExportCamera(doc, 1920, 1080, viewportCss) as THREE.OrthographicCamera;
    expect(fixedCam.top - fixedCam.bottom).toBeCloseTo(expectedH, 5);
    expect(fixedCam.right - fixedCam.left).toBeCloseTo(expectedW, 5);
  });

  it('never mutates any external live camera', () => {
    const doc = createDefaultDoc();
    doc.camera.position = [3, 4, 5];
    const liveCamera = new THREE.PerspectiveCamera(60, 1.5, 0.1, 100);
    liveCamera.position.set(10, 10, 10);
    liveCamera.updateMatrixWorld(true);

    const exportCam = createShotExportCamera(doc, 1920, 1080, viewportCss);
    expect(exportCam).not.toBe(liveCamera);
    expect(liveCamera.position.toArray()).toEqual([10, 10, 10]);
    expect(exportCam.position.toArray()).toEqual([3, 4, 5]);
  });
});

describe('applyTileCameraProjection', () => {
  it('sets exact PerspectiveCamera.view offsets for padded tiles', () => {
    const cam = new THREE.PerspectiveCamera(45, 2400 / 1800, 0.05, 200);
    const tiles = computeTileGrid(2400, 1800, 1024, 32);
    expect(tiles.length).toBeGreaterThan(1);

    for (const tile of tiles) {
      applyTileCameraProjection(cam, 2400, 1800, tile, 0, 0);
      expect(cam.view).toEqual({
        enabled: true,
        fullWidth: 2400,
        fullHeight: 1800,
        offsetX: tile.paddedX,
        offsetY: tile.paddedY,
        width: tile.paddedWidth,
        height: tile.paddedHeight,
      });
    }
  });

  it('tiles OrthographicCamera frustum across [-halfW, +halfW] × [-halfH, +halfH] with zero gaps or overlaps', () => {
    const fullW = 2400;
    const fullH = 1800;
    const halfH = 2.5;
    const halfW = halfH * (fullW / fullH);
    const cam = new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, -50, 200);

    // Unpadded tiles should partition the frustum with zero gaps and zero overlaps
    const tiles = computeTileGrid(fullW, fullH, 1024, 0);
    const cols = new Set(tiles.map((t) => t.x)).size;
    const rows = new Set(tiles.map((t) => t.y)).size;
    expect(cols).toBe(3);
    expect(rows).toBe(2);

    const colBounds: Array<{ left: number; right: number }> = [];
    const rowBounds: Array<{ top: number; bottom: number }> = [];

    for (const tile of tiles) {
      applyTileCameraProjection(cam, fullW, fullH, tile, halfW, halfH);
      if (tile.y === 0) colBounds.push({ left: cam.left, right: cam.right });
      if (tile.x === 0) rowBounds.push({ top: cam.top, bottom: cam.bottom });
    }

    expect(colBounds[0]!.left).toBeCloseTo(-halfW, 6);
    for (let i = 1; i < colBounds.length; i++) {
      expect(colBounds[i]!.left).toBeCloseTo(colBounds[i - 1]!.right, 6);
    }
    expect(colBounds[colBounds.length - 1]!.right).toBeCloseTo(halfW, 6);

    expect(rowBounds[0]!.top).toBeCloseTo(halfH, 6);
    for (let i = 1; i < rowBounds.length; i++) {
      expect(rowBounds[i]!.top).toBeCloseTo(rowBounds[i - 1]!.bottom, 6);
    }
    expect(rowBounds[rowBounds.length - 1]!.bottom).toBeCloseTo(-halfH, 6);
  });
});

describe('computeObjectCameraDepths', () => {
  it('sorts closer objects before farther objects along camera forward', () => {
    const scene = new THREE.Scene();

    const makeBox = (id: string, z: number) => {
      const grp = new THREE.Group();
      grp.userData.sceneObjectId = id;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
      grp.position.set(0, 0, z);
      grp.add(mesh);
      scene.add(grp);
    };

    makeBox('far', -10);
    makeBox('near', 2);
    makeBox('mid', -3);

    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    camera.position.set(0, 0, 5);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);

    const depths = computeObjectCameraDepths(scene, camera);
    expect(depths.size).toBe(3);

    const sorted = [...depths.entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id);
    expect(sorted).toEqual(['near', 'mid', 'far']);
  });
});
