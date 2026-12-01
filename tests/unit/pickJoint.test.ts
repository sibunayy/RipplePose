import { describe, expect, it } from 'vitest';
import {
  OCCLUSION_DEPTH_M,
  TIE_PX,
  isJointShown,
  pickIkHandle,
  pickJoint,
  pickPoleHandle,
  resolveHit,
} from '../../src/viewport/pickJoint';
import type { HitTarget } from '../../src/input/gestureArbiter';
import type { JointScreenPoint } from '../../src/character/Mannequin';
import type { IkHandleScreenPoint, PoleScreenPoint } from '../../src/viewport/ikDrag';

const pt = (bone: JointScreenPoint['bone'], x: number, y: number, depth = 3): JointScreenPoint => ({ bone, x, y, depth });

describe('pickJoint', () => {
  it('picks nearest joint inside radius', () => {
    const pts = [pt('head', 100, 100), pt('neck', 100, 120), pt('hips', 300, 300)];
    expect(pickJoint(pts, 102, 104, 22)).toBe('head');
    expect(pickJoint(pts, 100, 116, 22)).toBe('neck');
  });

  it('prefers closer joint on screen tie', () => {
    // Within TIE_PX of each other on screen: the one nearer the camera wins even if a hair further.
    const pts = [pt('leftHand', 100, 100, 3.1), pt('leftLowerArm', 103, 100, 3.0)];
    expect(TIE_PX).toBe(4);
    expect(pickJoint(pts, 100, 100, 22)).toBe('leftLowerArm');
    // Beyond the tie window the nearest on screen wins.
    const far = [pt('leftHand', 100, 100, 3.1), pt('leftLowerArm', 110, 100, 3.0)];
    expect(pickJoint(far, 100, 100, 22)).toBe('leftHand');
  });

  it('nothing picked outside radius', () => {
    const pts = [pt('head', 100, 100)];
    expect(pickJoint(pts, 130, 100, 22)).toBeNull();
    expect(pickJoint(pts, 109, 100, 8)).toBeNull();
    expect(pickJoint([], 0, 0, 22)).toBeNull();
  });

  it('ignores joints behind the camera', () => {
    expect(pickJoint([pt('head', 100, 100, -1)], 100, 100, 22)).toBeNull();
  });

  it('rejects a joint more than 0.25 m behind the nearest candidate (back of the body)', () => {
    expect(OCCLUSION_DEPTH_M).toBe(0.25);
    // Right on top of the back joint, but a front joint is also within radius.
    const pts = [pt('rightShoulder', 100, 100, 3.3), pt('leftShoulder', 115, 100, 3.0)];
    expect(pickJoint(pts, 100, 100, 22)).toBe('leftShoulder');
    // Depth gap below the threshold: plain nearest wins.
    const near = [pt('rightShoulder', 100, 100, 3.2), pt('leftShoulder', 115, 100, 3.0)];
    expect(pickJoint(near, 100, 100, 22)).toBe('rightShoulder');
  });

  it('skips hidden joints', () => {
    const pts = [pt('leftIndexProximal', 100, 100), pt('leftHand', 115, 100)];
    expect(pickJoint(pts, 100, 100, 22, null)).toBe('leftHand');
    expect(pickJoint(pts, 100, 100, 22, 'leftHand')).toBe('leftIndexProximal');
  });
});

describe('isJointShown', () => {
  it('hides fingers until that hand or one of its fingers is selected', () => {
    expect(isJointShown('leftIndexProximal', null)).toBe(false);
    expect(isJointShown('leftThumbMetacarpal', 'leftLowerArm')).toBe(false);
    expect(isJointShown('leftThumbMetacarpal', 'leftHand')).toBe(true);
    expect(isJointShown('leftLittleDistal', 'leftIndexIntermediate')).toBe(true);
    expect(isJointShown('rightIndexProximal', 'leftHand')).toBe(false);
  });
  it('always hides toes and shows the body joints', () => {
    expect(isJointShown('leftToes', 'leftFoot')).toBe(false);
    expect(isJointShown('rightToes', null)).toBe(false);
    expect(isJointShown('leftHand', null)).toBe(true);
    expect(isJointShown('hips', null)).toBe(true);
  });
});

describe('resolveHit (gizmo vs joints)', () => {
  const finger: HitTarget = { kind: 'joint', objectId: 'char-1', bone: 'leftIndexProximal' };
  const hand: HitTarget = { kind: 'joint', objectId: 'char-1', bone: 'leftHand' };
  const sel = { objectId: 'char-1', bone: 'leftHand' as const };
  it('a visible non-selected joint beats the free trackball disc', () => {
    expect(resolveHit('free', finger, sel)).toEqual(finger);
  });
  it('the selected joint itself does not beat the disc', () => {
    expect(resolveHit('free', hand, sel)).toEqual({ kind: 'gizmo', axis: 'free' });
  });
  it("the selected joint's own centre beats every ring: it resolves to the free disc", () => {
    // Edge-on axis rings draw straight through the joint, so without this the selected joint
    // could never be long-pressed (context menu) or trackball-dragged from its centre.
    for (const axis of ['x', 'y', 'z', 'view', 'free'] as const) {
      expect(resolveHit(axis, hand, sel)).toEqual({ kind: 'gizmo', axis: 'free' });
    }
  });
  it('without a gizmo under the pointer the selected joint is just a joint', () => {
    expect(resolveHit(null, hand, sel)).toEqual(hand);
  });
  it('axis rings and the view ring beat joints', () => {
    for (const axis of ['x', 'y', 'z', 'view'] as const) expect(resolveHit(axis, finger, sel)).toEqual({ kind: 'gizmo', axis });
  });
  it('a ring beats a joint unless the pointer is strictly nearer the joint centre', () => {
    expect(resolveHit('x', finger, sel, { ringPx: 0.5, jointPx: 9 })).toEqual({ kind: 'gizmo', axis: 'x' });
    expect(resolveHit('view', finger, sel, { ringPx: 4, jointPx: 4 })).toEqual({ kind: 'gizmo', axis: 'view' });
    expect(resolveHit('x', finger, sel, { ringPx: 6, jointPx: 1 })).toEqual(finger);
  });
  it('the selected centre still wins when it is nearer nothing else', () => {
    expect(resolveHit('x', hand, sel, { ringPx: 0, jointPx: 10 })).toEqual({ kind: 'gizmo', axis: 'free' });
  });
  it('falls back to the joint, or nothing', () => {
    expect(resolveHit(null, finger, sel)).toEqual(finger);
    expect(resolveHit(null, null, sel)).toBeNull();
    expect(resolveHit('free', null, sel)).toEqual({ kind: 'gizmo', axis: 'free' });
  });
});

describe('pickIkHandle & pickPoleHandle & resolveHit in IK mode', () => {
  const ikHand: HitTarget = { kind: 'ikHandle', effector: 'leftHand', objectId: 'char-1' };
  const poleArm: HitTarget = { kind: 'poleHandle', limb: 'leftArm', objectId: 'char-1' };
  const finger: HitTarget = { kind: 'joint', objectId: 'char-1', bone: 'leftIndexProximal' };
  const handJoint: HitTarget = { kind: 'joint', objectId: 'char-1', bone: 'leftHand' };
  const selHand = { objectId: 'char-1', bone: 'leftHand' as const };

  it('picks nearest unoccluded IK handle within radius', () => {
    const pts: IkHandleScreenPoint[] = [
      { effector: 'leftHand', x: 100, y: 100, depth: 3.0, pinned: false },
      { effector: 'rightHand', x: 102, y: 100, depth: 3.4, pinned: true },
    ];
    expect(pickIkHandle(pts, 102, 100, 22)?.effector).toBe('leftHand');
    expect(pickIkHandle(pts, 150, 100, 22)).toBeNull();
  });

  it('picks pole handle within radius when in front of camera', () => {
    const pole: PoleScreenPoint = {
      limb: 'leftArm',
      x: 200,
      y: 200,
      depth: 3.0,
      anchorX: 160,
      anchorY: 180,
      anchorDepth: 3.0,
    };
    expect(pickPoleHandle(pole, 210, 210, 22)?.limb).toBe('leftArm');
    expect(pickPoleHandle(pole, 230, 200, 22)).toBeNull();
    expect(pickPoleHandle({ ...pole, depth: -1 }, 200, 200, 22)).toBeNull();
  });

  it('in IK mode, selected IK handle beats edge-on ring & free disc, while closer finger joint beats IK handle', () => {
    expect(
      resolveHit('x', handJoint, selHand, { ringPx: 0, jointPx: 2 }, { handle: ikHand, handlePx: 2, pole: null }),
    ).toEqual(ikHand);

    expect(
      resolveHit(
        'free',
        finger,
        selHand,
        { ringPx: Infinity, jointPx: 1 },
        { handle: ikHand, handlePx: 12, pole: null },
      ),
    ).toEqual(finger);

    expect(
      resolveHit(
        'y',
        null,
        selHand,
        { ringPx: 2, jointPx: Infinity },
        { handle: null, pole: null },
      ),
    ).toEqual({ kind: 'gizmo', axis: 'y' });

    expect(
      resolveHit(null, null, selHand, undefined, { handle: null, pole: poleArm, polePx: 4 }),
    ).toEqual(poleArm);
  });
});
