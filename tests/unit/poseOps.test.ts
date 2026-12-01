import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { RELAXED_POSE } from '../../src/doc/defaults';
import type { Quat, Vec3 } from '../../src/doc/types';
import { HUMAN_BONES, type HumanBone } from '../../src/rig/humanBones';
import { isWithinJointLimits } from '../../src/rig/jointLimits';
import {
  HAND_FINGER_BONES,
  LIMB_GROUPS,
  applyHandPose,
  blendPoses,
  extractHandPose,
  limbOfBone,
  mirrorPose,
  mirrorQuat,
  resetFullPose,
  resetJoint,
  resetLimb,
  slerpQuat,
  type LimbGroup,
  type PoseSnapshot,
} from '../../src/rig/poseOps';

function axisAngleQuat(x: number, y: number, z: number, angleRad: number): Quat {
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(x, y, z).normalize(), angleRad);
  return [q.x, q.y, q.z, q.w];
}

function expectSameRotation(a: Quat, b: Quat, eps = 1e-6): void {
  const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const s = dot < 0 ? -1 : 1;
  for (let i = 0; i < 4; i++) {
    expect(Math.abs(a[i]! - s * b[i]!)).toBeLessThan(eps);
  }
}

describe('LIMB_GROUPS, HAND_FINGER_BONES & limbOfBone', () => {
  it('partitions all 52 HUMAN_BONES without overlap or omission', () => {
    const seen: HumanBone[] = [];
    for (const bones of Object.values(LIMB_GROUPS)) {
      seen.push(...bones);
    }
    expect(seen.length).toBe(52);
    expect(new Set(seen).size).toBe(52);
    for (const bone of HUMAN_BONES) {
      expect(seen).toContain(bone);
    }
  });

  it('has 15 left and 15 right finger bones in HAND_FINGER_BONES', () => {
    expect(HAND_FINGER_BONES.left.length).toBe(15);
    expect(HAND_FINGER_BONES.right.length).toBe(15);
    expect(HAND_FINGER_BONES.left.every((b) => b.startsWith('left'))).toBe(true);
    expect(HAND_FINGER_BONES.right.every((b) => b.startsWith('right'))).toBe(true);
  });

  it('maps every bone via limbOfBone consistently with LIMB_GROUPS', () => {
    expect(limbOfBone('hips')).toBe('spine');
    expect(limbOfBone('neck')).toBe('head');
    expect(limbOfBone('leftHand')).toBe('leftArm');
    expect(limbOfBone('rightFoot')).toBe('rightLeg');
    expect(limbOfBone('leftIndexDistal')).toBe('leftHand');
    expect(limbOfBone('rightThumbMetacarpal')).toBe('rightHand');

    for (const bone of HUMAN_BONES) {
      const group = limbOfBone(bone);
      expect(LIMB_GROUPS[group]).toContain(bone);
    }
  });
});

describe('mirrorQuat & mirrorPose', () => {
  it('mirrorPose(mirrorPose(p)) round-trips pose and rootOffset within 1e-6', () => {
    const pose: Partial<Record<HumanBone, Quat>> = {
      hips: axisAngleQuat(0.2, 0.9, -0.3, 0.6),
      spine: axisAngleQuat(0.1, 0.5, 0.4, 0.35),
      leftUpperArm: axisAngleQuat(0.3, -0.4, 0.5, 0.9),
      leftLowerArm: axisAngleQuat(1, 0, 0, 0.8),
      rightLowerLeg: axisAngleQuat(1, 0, 0, 1.1),
      leftIndexProximal: axisAngleQuat(1, 0, 0, 0.7),
    };
    const rootOffset: Vec3 = [0.18, -0.35, 0.09];

    const once = mirrorPose(pose, rootOffset);
    expect(once.rootOffset[0]).toBeCloseTo(-0.18, 6);
    expect(once.rootOffset[1]).toBeCloseTo(-0.35, 6);
    expect(once.rootOffset[2]).toBeCloseTo(0.09, 6);
    expect(once.pose.rightUpperArm).toBeDefined();
    expect(once.pose.leftUpperArm).toBeUndefined();
    expect(once.pose.leftLowerLeg).toBeDefined();
    expect(once.pose.rightLowerLeg).toBeUndefined();
    expect(once.pose.rightIndexProximal).toBeDefined();

    const twice = mirrorPose(once.pose, once.rootOffset);
    expect(Object.keys(twice.pose).sort()).toEqual(Object.keys(pose).sort());
    for (const bone of Object.keys(pose) as HumanBone[]) {
      expectSameRotation(twice.pose[bone]!, pose[bone]!, 1e-6);
    }
    expect(twice.rootOffset[0]).toBeCloseTo(rootOffset[0], 6);
    expect(twice.rootOffset[1]).toBeCloseTo(rootOffset[1], 6);
    expect(twice.rootOffset[2]).toBeCloseTo(rootOffset[2], 6);
  });

  it('keeps RELAXED_POSE mirror-symmetric', () => {
    const mirrored = mirrorPose(RELAXED_POSE);
    expect(Object.keys(mirrored.pose).sort()).toEqual(Object.keys(RELAXED_POSE).sort());
    for (const [bone, q] of Object.entries(RELAXED_POSE) as [HumanBone, Quat][]) {
      expectSameRotation(mirrored.pose[bone]!, q, 1e-6);
    }
    expect(mirrored.rootOffset).toEqual([0, 0, 0]);
  });

  it('mirrors center bones so leaning left becomes leaning right', () => {
    const leanLeft = axisAngleQuat(0, 0, -1, 0.4); // tips +Y toward +X (left)
    const leanRight = axisAngleQuat(0, 0, 1, 0.4); // tips +Y toward -X (right)
    expectSameRotation(mirrorQuat(leanLeft), leanRight, 1e-6);
    const mirrored = mirrorPose({ spine: leanLeft });
    expectSameRotation(mirrored.pose.spine!, leanRight, 1e-6);
  });
});

describe('slerpQuat & blendPoses', () => {
  it('slerpQuat returns exact endpoints at t<=0 and t>=1, midpoint at t=0.5, and shortest path for antipodal quats', () => {
    const a = axisAngleQuat(0, 1, 0, 0.2);
    const b = axisAngleQuat(0, 1, 0, 1.0);
    expectSameRotation(slerpQuat(a, b, 0), a);
    expectSameRotation(slerpQuat(a, b, -0.5), a);
    expectSameRotation(slerpQuat(a, b, 1), b);
    expectSameRotation(slerpQuat(a, b, 1.5), b);

    const mid = slerpQuat(a, b, 0.5);
    expectSameRotation(mid, axisAngleQuat(0, 1, 0, 0.6), 1e-6);

    // Antipodal q and -q represent the same rotation: slerp at 0.5 must stay at q (no 180° flip!).
    const negA: Quat = [-a[0], -a[1], -a[2], -a[3]];
    const antiMid = slerpQuat(a, negA, 0.5);
    expectSameRotation(antiMid, a, 1e-6);
  });

  it('blendPoses interpolates union of bones, rootOffset, and optionally clamps limits', () => {
    const a: PoseSnapshot = {
      pose: {
        spine: axisAngleQuat(1, 0, 0, 0.2),
        leftUpperArm: axisAngleQuat(0, 0, 1, 0.4),
      },
      rootOffset: [0, 0, 0],
    };
    const b: PoseSnapshot = {
      pose: {
        spine: axisAngleQuat(1, 0, 0, 0.6),
        // Missing leftUpperArm in b -> blends toward identity [0,0,0,1]
        // Out-of-limit knee hyperextension
        leftLowerLeg: axisAngleQuat(1, 0, 0, -1.2),
      },
      rootOffset: [0.2, -0.4, 0.1],
    };

    const at0 = blendPoses(a, b, 0);
    expectSameRotation(at0.pose.spine!, a.pose.spine!);
    expectSameRotation(at0.pose.leftUpperArm!, a.pose.leftUpperArm!);
    expectSameRotation(at0.pose.leftLowerLeg!, [0, 0, 0, 1]);
    expect(at0.rootOffset).toEqual([0, 0, 0]);

    const at1 = blendPoses(a, b, 1);
    expectSameRotation(at1.pose.spine!, b.pose.spine!);
    expectSameRotation(at1.pose.leftUpperArm!, [0, 0, 0, 1]);
    expectSameRotation(at1.pose.leftLowerLeg!, b.pose.leftLowerLeg!);
    expect(at1.rootOffset).toEqual([0.2, -0.4, 0.1]);

    const atHalf = blendPoses(a, b, 0.5);
    expectSameRotation(atHalf.pose.spine!, axisAngleQuat(1, 0, 0, 0.4), 1e-6);
    expectSameRotation(atHalf.pose.leftUpperArm!, axisAngleQuat(0, 0, 1, 0.2), 1e-6);
    expect(atHalf.rootOffset[0]).toBeCloseTo(0.1, 6);
    expect(atHalf.rootOffset[1]).toBeCloseTo(-0.2, 6);
    expect(atHalf.rootOffset[2]).toBeCloseTo(0.05, 6);

    const clamped = blendPoses(a, b, 1, { clampLimits: true });
    expect(isWithinJointLimits('leftLowerLeg', clamped.pose.leftLowerLeg!)).toBe(true);
  });
});

describe('resetJoint, resetLimb & resetFullPose', () => {
  it('resetJoint restores RELAXED_POSE entry or removes non-relaxed entry immutably', () => {
    const custom: Partial<Record<HumanBone, Quat>> = {
      leftUpperArm: axisAngleQuat(1, 0, 0, 1.0),
      head: axisAngleQuat(0, 1, 0, 0.5),
    };
    const r1 = resetJoint(custom, 'leftUpperArm');
    expectSameRotation(r1.leftUpperArm!, RELAXED_POSE.leftUpperArm!);
    expect(custom.leftUpperArm).not.toEqual(RELAXED_POSE.leftUpperArm); // immutable

    const r2 = resetJoint(custom, 'head');
    expect(r2.head).toBeUndefined();
    expect(custom.head).toBeDefined();
  });

  it('resetLimb accepts either a HumanBone or a LimbGroup and resets only that limb', () => {
    const pose: Partial<Record<HumanBone, Quat>> = {
      leftUpperArm: axisAngleQuat(1, 0, 0, 1.2),
      leftHand: axisAngleQuat(0, 0, 1, 0.4),
      rightUpperArm: axisAngleQuat(1, 0, 0, 1.1),
      leftIndexProximal: axisAngleQuat(1, 0, 0, 0.9),
      head: axisAngleQuat(0, 1, 0, 0.3),
    };

    const byBone = resetLimb(pose, 'leftLowerArm');
    expectSameRotation(byBone.leftUpperArm!, RELAXED_POSE.leftUpperArm!);
    expectSameRotation(byBone.leftLowerArm!, RELAXED_POSE.leftLowerArm!);
    expect(byBone.leftHand).toBeUndefined();
    // Unrelated limbs & fingers untouched
    expectSameRotation(byBone.rightUpperArm!, pose.rightUpperArm!);
    expectSameRotation(byBone.leftIndexProximal!, pose.leftIndexProximal!);
    expectSameRotation(byBone.head!, pose.head!);

    const byGroup = resetLimb(pose, 'leftHand' satisfies LimbGroup);
    expect(byGroup.leftIndexProximal).toBeUndefined();
    expectSameRotation(byGroup.leftUpperArm!, pose.leftUpperArm!);
  });

  it('resetFullPose returns a fresh clone of RELAXED_POSE and zero rootOffset', () => {
    const a = resetFullPose();
    const b = resetFullPose();
    expect(a.pose).toEqual(RELAXED_POSE);
    expect(a.rootOffset).toEqual([0, 0, 0]);
    expect(a.pose).not.toBe(RELAXED_POSE);
    expect(a.pose).not.toBe(b.pose);
    a.pose.leftUpperArm![0] = 999;
    expect(b.pose.leftUpperArm![0]).toBe(RELAXED_POSE.leftUpperArm![0]);
  });
});

describe('extractHandPose & applyHandPose', () => {
  it('extracts left or right hand into canonical left* finger keys and applies to left, right, or both', () => {
    const curl = axisAngleQuat(1, 0, 0, 0.9);
    const thumbOpp = axisAngleQuat(0.2, 0.3, -0.5, 0.7);
    const sourcePose: Partial<Record<HumanBone, Quat>> = {
      ...RELAXED_POSE,
      leftThumbMetacarpal: thumbOpp,
      leftIndexProximal: curl,
      rightRingProximal: axisAngleQuat(1, 0.1, 0.2, 0.8),
    };

    const leftExtracted = extractHandPose(sourcePose, 'left');
    expect(Object.keys(leftExtracted).sort()).toEqual(['leftIndexProximal', 'leftThumbMetacarpal']);
    expectSameRotation(leftExtracted.leftThumbMetacarpal!, thumbOpp);

    // Extracting right normalizes into left* keys with mirrorQuat
    const rightExtracted = extractHandPose(sourcePose, 'right');
    expect(Object.keys(rightExtracted)).toEqual(['leftRingProximal']);
    expectSameRotation(rightExtracted.leftRingProximal!, mirrorQuat(sourcePose.rightRingProximal!));

    // Apply leftExtracted to 'right' -> sets mirrored right* fingers, clears previous rightRingProximal
    const appliedRight = applyHandPose(sourcePose, leftExtracted, 'right');
    expect(appliedRight.rightRingProximal).toBeUndefined();
    expectSameRotation(appliedRight.rightThumbMetacarpal!, mirrorQuat(thumbOpp));
    expectSameRotation(appliedRight.rightIndexProximal!, mirrorQuat(curl));
    // Left fingers and arms untouched
    expectSameRotation(appliedRight.leftIndexProximal!, curl);
    expectSameRotation(appliedRight.leftUpperArm!, RELAXED_POSE.leftUpperArm!);

    // Apply to 'left' -> clears omitted fingers on left, keeps right untouched
    const appliedLeft = applyHandPose(sourcePose, { leftMiddleProximal: curl }, 'left');
    expect(appliedLeft.leftIndexProximal).toBeUndefined();
    expectSameRotation(appliedLeft.leftMiddleProximal!, curl);
    expectSameRotation(appliedLeft.rightRingProximal!, sourcePose.rightRingProximal!);

    // Apply to 'both' -> sets both hands symmetrically
    const appliedBoth = applyHandPose(sourcePose, leftExtracted, 'both');
    expectSameRotation(appliedBoth.leftThumbMetacarpal!, thumbOpp);
    expectSameRotation(appliedBoth.rightThumbMetacarpal!, mirrorQuat(thumbOpp));
    expectSameRotation(appliedBoth.leftIndexProximal!, curl);
    expectSameRotation(appliedBoth.rightIndexProximal!, mirrorQuat(curl));
    expect(appliedBoth.rightRingProximal).toBeUndefined();
  });
});
