import { describe, expect, it, vi } from 'vitest';

// camera-controls allocates a DOMRect for its (unused here) element rect; node has none.
vi.hoisted(() => {
  globalThis.DOMRect ??= class {
    constructor(public x = 0, public y = 0, public width = 0, public height = 0) {}
  } as unknown as typeof DOMRect;
});
import * as THREE from 'three';
import { MAX_DISTANCE, MIN_DISTANCE, MIN_EYE_HEIGHT, createCameraRig } from '../../src/viewport/cameraRig';
import type { CameraState } from '../../src/doc/types';

const START: CameraState = { position: [0, 1.4, 3.5], target: [0, 1.15, 0], fovDeg: 40 };

function make() {
  const camera = new THREE.PerspectiveCamera(40, 800 / 1000, 0.05, 100);
  const rig = createCameraRig(camera, () => ({ width: 800, height: 1000 }));
  rig.setState(START);
  return { camera, rig };
}
const settle = (rig: ReturnType<typeof make>['rig']) => {
  for (let i = 0; i < 300; i++) rig.update(1 / 60);
};
const azimuth = (s: CameraState) => Math.atan2(s.position[0] - s.target[0], s.position[2] - s.target[2]);
const dist = (s: CameraState) => Math.hypot(...s.position.map((v, i) => v - s.target[i]!));

describe('camera rig', () => {
  it('round-trips its state', () => {
    const { rig, camera } = make();
    const s = rig.getState();
    s.position.forEach((v, i) => expect(v).toBeCloseTo(START.position[i]!, 5));
    s.target.forEach((v, i) => expect(v).toBeCloseTo(START.target[i]!, 5));
    expect(camera.position.z).toBeCloseTo(3.5, 5);
  });

  it('horizontal orbit turns the azimuth; dragging right swings the camera left', () => {
    const { rig } = make();
    rig.orbit(250, 0); // a quarter of the canvas height → π/2
    settle(rig);
    expect(azimuth(rig.getState())).toBeCloseTo(-Math.PI / 2, 3);
  });

  it('pinch scale dollies by the inverse ratio and pans with the fingers', () => {
    const { rig } = make();
    const d0 = dist(rig.getState());
    rig.panZoom(0, 0, 2);
    settle(rig);
    expect(dist(rig.getState())).toBeCloseTo(d0 / 2, 4);
    rig.panZoom(100, 0, 1);
    settle(rig);
    expect(rig.getState().target[0]).toBeLessThan(-0.05);
  });

  it('clamps distance to the sensible range', () => {
    const { rig } = make();
    rig.wheelZoom(100000);
    settle(rig);
    expect(dist(rig.getState())).toBeCloseTo(MAX_DISTANCE, 3);
    rig.wheelZoom(-100000);
    settle(rig);
    expect(dist(rig.getState())).toBeCloseTo(MIN_DISTANCE, 3);
  });

  it('cannot orbit under the floor', () => {
    const { rig } = make();
    rig.orbit(0, -2000); // drag up hard: camera tries to go below
    settle(rig);
    expect(rig.getState().position[1]).toBeGreaterThanOrEqual(MIN_EYE_HEIGHT - 1e-6);
    rig.wheelZoom(3000);
    settle(rig);
    expect(rig.getState().position[1]).toBeGreaterThanOrEqual(MIN_EYE_HEIGHT - 1e-6);
  });

  it('frame centres the box and fits it', () => {
    const { rig } = make();
    rig.frame(new THREE.Box3(new THREE.Vector3(2, 0, -1), new THREE.Vector3(2.4, 0.4, -0.6)));
    settle(rig);
    const s = rig.getState();
    s.target.forEach((v, i) => expect(v).toBeCloseTo([2.2, 0.2, -0.8][i]!, 4));
    expect(dist(s)).toBeLessThan(1.5);
  });
});
