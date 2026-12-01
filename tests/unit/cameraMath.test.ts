import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  computeHorizonLine,
  computeViewfinderRect,
  focalLengthToFovDeg,
  fovDegToFocalLength,
  FRAME_PRESET_SIZES,
  MAX_FOCAL_MM,
  MIN_FOCAL_MM,
  orthoHeightFromPerspective,
  SENSOR_HEIGHT_MM,
} from '../../src/viewport/cameraMath';

describe('cameraMath', () => {
  it('exposes full-frame 35mm sensor constants', () => {
    expect(SENSOR_HEIGHT_MM).toBe(24);
    expect(MIN_FOCAL_MM).toBe(14);
    expect(MAX_FOCAL_MM).toBe(200);
  });

  it('converts focalLengthMm <-> fovDeg accurately', () => {
    expect(fovDegToFocalLength(40)).toBe(33);
    expect(focalLengthToFovDeg(24)).toBeCloseTo(2 * Math.atan(0.5) * (180 / Math.PI), 5);
    expect(focalLengthToFovDeg(50)).toBeCloseTo(26.9915, 3);
    expect(fovDegToFocalLength(focalLengthToFovDeg(50))).toBeCloseTo(50, 0);
  });

  it('clamps out-of-range focal length and fovDeg', () => {
    expect(focalLengthToFovDeg(5)).toBeCloseTo(focalLengthToFovDeg(14), 5);
    expect(focalLengthToFovDeg(500)).toBeCloseTo(focalLengthToFovDeg(200), 5);
    expect(fovDegToFocalLength(1)).toBe(200);
    expect(fovDegToFocalLength(170)).toBe(14);
  });

  it('computes orthoHeightFromPerspective and clamps to 0.3..30', () => {
    expect(orthoHeightFromPerspective(3, 50)).toBeCloseTo(1.44, 5);
    expect(orthoHeightFromPerspective(0, 200)).toBe(0.3);
    expect(orthoHeightFromPerspective(100, 14)).toBe(30);
  });

  it('defines standard frame preset sizes', () => {
    expect(FRAME_PRESET_SIZES['a4-portrait']).toMatchObject({ widthPx: 2480, heightPx: 3508 });
    expect(FRAME_PRESET_SIZES['a4-landscape']).toMatchObject({ widthPx: 3508, heightPx: 2480 });
    expect(FRAME_PRESET_SIZES['16:9']).toMatchObject({ widthPx: 1920, heightPx: 1080 });
    expect(FRAME_PRESET_SIZES['1:1']).toMatchObject({ widthPx: 2048, heightPx: 2048 });
  });

  it('computes viewfinder rect for free and letterboxed frames', () => {
    const free = computeViewfinderRect({ width: 1000, height: 800 }, { preset: 'free', widthPx: 1920, heightPx: 1080 });
    expect(free).toEqual({ x: 0, y: 0, width: 1000, height: 800, letterboxed: false, aspect: 1.25 });

    const wide = computeViewfinderRect(
      { width: 800, height: 1000 },
      { preset: '16:9', widthPx: 1920, heightPx: 1080 },
    );
    expect(wide.letterboxed).toBe(true);
    expect(wide.aspect).toBeCloseTo(16 / 9, 5);
    expect(wide.x).toBeCloseTo(20, 5);
    expect(wide.width).toBeCloseTo(760, 5);
    expect(wide.height).toBeCloseTo(760 / (16 / 9), 5);
    expect(wide.y).toBeCloseTo((1000 - wide.height) / 2, 5);

    const tall = computeViewfinderRect(
      { width: 1200, height: 800 },
      { preset: 'a4-portrait', widthPx: 2480, heightPx: 3508 },
    );
    expect(tall.letterboxed).toBe(true);
    expect(tall.y).toBeCloseTo(20, 5);
    expect(tall.height).toBeCloseTo(760, 5);
    expect(tall.width / tall.height).toBeCloseTo(2480 / 3508, 5);
  });

  it('clamps custom frame dimensions when computing viewfinder rect', () => {
    const rect = computeViewfinderRect(
      { width: 1000, height: 1000 },
      { preset: 'custom', widthPx: 50, heightPx: 50000 },
    );
    expect(rect.letterboxed).toBe(true);
    expect(rect.aspect).toBeCloseTo(256 / 8192, 5);
  });

  it('computes horizon line and vanishing points for level, diagonal, and vertical cameras', () => {
    const canvas = { width: 1000, height: 800 };
    const cam = new THREE.PerspectiveCamera(40, canvas.width / canvas.height, 0.05, 200);
    cam.position.set(0, 1.5, 3);
    cam.lookAt(0, 1.5, 0);
    cam.updateMatrixWorld();

    const level = computeHorizonLine(cam, canvas);
    expect(level.visible).toBe(true);
    expect(level.y1).toBeCloseTo(400, 1);
    expect(level.y2).toBeCloseTo(400, 1);
    const vpZ = level.vanishingPoints.find((v) => v.label === '-Z');
    expect(vpZ).toBeDefined();
    expect(vpZ!.x).toBeCloseTo(500, 1);
    expect(vpZ!.y).toBeCloseTo(400, 1);

    // Diagonal view should show two cardinal vanishing points
    cam.lookAt(3, 1.5, 0);
    cam.updateMatrixWorld();
    const diag = computeHorizonLine(cam, canvas);
    expect(diag.visible).toBe(true);
    expect(diag.vanishingPoints.map((v) => v.label).sort()).toEqual(['+X', '-Z']);

    // Looking straight down -> horizon not visible
    cam.position.set(0, 5, 0);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();
    const down = computeHorizonLine(cam, canvas);
    expect(down.visible).toBe(false);
    expect(down.vanishingPoints).toEqual([]);
  });
});
