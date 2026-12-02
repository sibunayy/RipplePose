import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { Quat } from '../../src/doc/types';
import { HUMAN_BONES, HUMAN_PARENT, type HumanBone } from '../../src/rig/humanBones';
import {
  CANONICAL_LIMB_DIR,
  CANONICAL_REST_WORLD_QUAT,
  getCanonicalRestWorldQuat,
  LIMB_POSTURE_BONES,
} from '../../src/rig/canonicalRest';
import {
  applyRetargetedPose,
  buildSkeletonRetarget,
  canonicalDeltaFromTargetLocal,
  canonicalWorldFrameForBone,
  retargetWorldDeltaToCanonical,
} from '../../src/rig/skeletonRetarget';

const IDENTITY = new THREE.Quaternion();

function buildCanonicalSkeleton(): {
  root: THREE.Object3D;
  bones: Partial<Record<HumanBone, THREE.Bone>>;
  restLocal: Partial<Record<HumanBone, THREE.Quaternion>>;
} {
  const root = new THREE.Object3D();
  const bones: Partial<Record<HumanBone, THREE.Bone>> = {};
  const restLocal: Partial<Record<HumanBone, THREE.Quaternion>> = {};

  // Build core + limb hierarchy using exact CANONICAL_REST_WORLD_QUAT and CANONICAL_LIMB_DIR.
  const chain: HumanBone[] = [
    'hips',
    'spine',
    'chest',
    'upperChest',
    'neck',
    'head',
    'leftShoulder',
    'leftUpperArm',
    'leftLowerArm',
    'leftHand',
    'rightShoulder',
    'rightUpperArm',
    'rightLowerArm',
    'rightHand',
    'leftUpperLeg',
    'leftLowerLeg',
    'leftFoot',
    'rightUpperLeg',
    'rightLowerLeg',
    'rightFoot',
  ];

  const worldPos: Partial<Record<HumanBone, THREE.Vector3>> = {
    hips: new THREE.Vector3(0, 1.0, 0),
    spine: new THREE.Vector3(0, 1.12, 0),
    chest: new THREE.Vector3(0, 1.25, 0),
    upperChest: new THREE.Vector3(0, 1.38, 0),
    neck: new THREE.Vector3(0, 1.52, 0),
    head: new THREE.Vector3(0, 1.62, 0),
    leftShoulder: new THREE.Vector3(0.05, 1.44, 0),
    leftUpperArm: new THREE.Vector3(0.18, 1.44, 0),
    rightShoulder: new THREE.Vector3(-0.05, 1.44, 0),
    rightUpperArm: new THREE.Vector3(-0.18, 1.44, 0),
    leftUpperLeg: new THREE.Vector3(0.1, 0.95, 0),
    rightUpperLeg: new THREE.Vector3(-0.1, 0.95, 0),
  };

  const addChildOffset = (parent: HumanBone, child: HumanBone, len: number) => {
    const dir = CANONICAL_LIMB_DIR[parent]!;
    worldPos[child] = worldPos[parent]!.clone().add(new THREE.Vector3(dir[0], dir[1], dir[2]).multiplyScalar(len));
  };
  addChildOffset('leftUpperArm', 'leftLowerArm', 0.28);
  addChildOffset('leftLowerArm', 'leftHand', 0.25);
  addChildOffset('rightUpperArm', 'rightLowerArm', 0.28);
  addChildOffset('rightLowerArm', 'rightHand', 0.25);
  addChildOffset('leftUpperLeg', 'leftLowerLeg', 0.42);
  addChildOffset('leftLowerLeg', 'leftFoot', 0.40);
  addChildOffset('rightUpperLeg', 'rightLowerLeg', 0.42);
  addChildOffset('rightLowerLeg', 'rightFoot', 0.40);

  for (const hb of chain) {
    const bone = new THREE.Bone();
    bone.name = hb;
    bones[hb] = bone;

    const parentHb = HUMAN_PARENT[hb];
    const parentObj = parentHb && bones[parentHb] ? bones[parentHb]! : root;
    parentObj.add(bone);

    const wq = getCanonicalRestWorldQuat(hb);
    const parentWq = parentHb && bones[parentHb] ? getCanonicalRestWorldQuat(parentHb) : new THREE.Quaternion();
    const localQ = parentWq.clone().invert().multiply(wq).normalize();
    bone.quaternion.copy(localQ);
    restLocal[hb] = localQ.clone();

    const pWorld = worldPos[hb]!;
    const pParentWorld = parentHb && worldPos[parentHb] ? worldPos[parentHb]! : new THREE.Vector3();
    const localPos = pWorld.clone().sub(pParentWorld).applyQuaternion(parentWq.clone().invert());
    bone.position.copy(localPos);
  }

  root.updateWorldMatrix(true, true);
  return { root, bones, restLocal };
}

function buildTwistedTPoseSkeleton(twistAngle: number): {
  root: THREE.Object3D;
  bones: Partial<Record<HumanBone, THREE.Bone>>;
} {
  const root = new THREE.Object3D();
  // Rotate root itself to also verify rootWorldInv handling.
  root.quaternion.setFromEuler(new THREE.Euler(0.1, -0.35, 0.05));
  const bones: Partial<Record<HumanBone, THREE.Bone>> = {};

  // T-pose world positions in root space: arms straight out along ±X!
  const worldPos: Partial<Record<HumanBone, THREE.Vector3>> = {
    hips: new THREE.Vector3(0, 1.0, 0),
    spine: new THREE.Vector3(0, 1.12, 0),
    chest: new THREE.Vector3(0, 1.25, 0),
    upperChest: new THREE.Vector3(0, 1.38, 0),
    neck: new THREE.Vector3(0, 1.52, 0),
    head: new THREE.Vector3(0, 1.62, 0),
    leftShoulder: new THREE.Vector3(0.05, 1.44, 0),
    leftUpperArm: new THREE.Vector3(0.18, 1.44, 0),
    leftLowerArm: new THREE.Vector3(0.46, 1.44, 0),
    leftHand: new THREE.Vector3(0.71, 1.44, 0),
    rightShoulder: new THREE.Vector3(-0.05, 1.44, 0),
    rightUpperArm: new THREE.Vector3(-0.18, 1.44, 0),
    rightLowerArm: new THREE.Vector3(-0.46, 1.44, 0),
    rightHand: new THREE.Vector3(-0.71, 1.44, 0),
    leftUpperLeg: new THREE.Vector3(0.1, 0.95, 0),
    leftLowerLeg: new THREE.Vector3(0.1, 0.53, 0),
    leftFoot: new THREE.Vector3(0.1, 0.13, 0),
    rightUpperLeg: new THREE.Vector3(-0.1, 0.95, 0),
    rightLowerLeg: new THREE.Vector3(-0.1, 0.53, 0),
    rightFoot: new THREE.Vector3(-0.1, 0.13, 0),
  };

  // Arbitrary Mixamo/VRM-like local axis twists per bone.
  const worldQuats: Partial<Record<HumanBone, THREE.Quaternion>> = {};
  const chain = Object.keys(worldPos) as HumanBone[];

  chain.forEach((hb, idx) => {
    const bone = new THREE.Bone();
    bone.name = `mixamo_${hb}`;
    bones[hb] = bone;

    const parentHb = HUMAN_PARENT[hb];
    const parentObj = parentHb && bones[parentHb] ? bones[parentHb]! : root;
    parentObj.add(bone);

    const twist = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(
        twistAngle * ((idx % 3) - 1),
        twistAngle * (((idx + 1) % 3) - 1),
        twistAngle * (((idx + 2) % 3) - 1),
      ),
    );
    worldQuats[hb] = twist;

    const parentWq = parentHb && worldQuats[parentHb] ? worldQuats[parentHb]! : new THREE.Quaternion();
    bone.quaternion.copy(parentWq).invert().multiply(twist).normalize();

    const pWorld = worldPos[hb]!;
    const pParentWorld = parentHb && worldPos[parentHb] ? worldPos[parentHb]! : new THREE.Vector3();
    bone.position.copy(pWorld).sub(pParentWorld).applyQuaternion(parentWq.clone().invert());
  });

  root.updateWorldMatrix(true, true);
  return { root, bones };
}

describe('skeletonRetarget', () => {
  it('Test 1: Mannequin identity check — basisConv & postureAlign are identity and pose matches restLocal * pose', () => {
    const { root, bones, restLocal } = buildCanonicalSkeleton();
    const retarget = buildSkeletonRetarget(root, bones);

    for (const [hb, entry] of Object.entries(retarget.entries)) {
      expect(entry, `missing entry for ${hb}`).toBeDefined();
      expect(entry!.postureAlign.angleTo(IDENTITY)).toBeLessThan(1e-4);
      expect(entry!.basisConv.angleTo(IDENTITY)).toBeLessThan(1e-4);
      expect(entry!.basisConvInv.angleTo(IDENTITY)).toBeLessThan(1e-4);
      expect(entry!.alignedRestLocal.angleTo(restLocal[hb as HumanBone]!)).toBeLessThan(1e-4);
    }

    const pose: Partial<Record<HumanBone, Quat>> = {
      leftUpperArm: [0.3, -0.2, 0.1, 0.9273618],
      spine: [0.1, 0.05, -0.02, 0.993529],
      leftLowerLeg: [0.5, 0, 0, 0.8660254],
    };

    applyRetargetedPose(retarget, pose);

    for (const [hb, q] of Object.entries(pose) as [HumanBone, Quat][]) {
      const expected = restLocal[hb]!.clone().multiply(new THREE.Quaternion(q[0], q[1], q[2], q[3]).normalize());
      expect(bones[hb]!.quaternion.angleTo(expected)).toBeLessThan(1e-5);
    }
  });

  it('Test 2: T-pose & arbitrary-axis skeleton aligns to mannequin A-pose and matches world arm direction under canonical pose', () => {
    const canonical = buildCanonicalSkeleton();
    const canonicalRetarget = buildSkeletonRetarget(canonical.root, canonical.bones);

    const twisted = buildTwistedTPoseSkeleton(Math.PI / 2);
    const twistedRetarget = buildSkeletonRetarget(twisted.root, twisted.bones);

    // Rest pose ({}): T-pose arms should drop down to match the mannequin's A-pose arm direction.
    applyRetargetedPose(canonicalRetarget, {});
    applyRetargetedPose(twistedRetarget, {});
    canonical.root.updateWorldMatrix(true, true);
    twisted.root.updateWorldMatrix(true, true);

    const getBoneDirInRoot = (
      root: THREE.Object3D,
      a: THREE.Bone,
      b: THREE.Bone,
    ): THREE.Vector3 => {
      const rootInv = new THREE.Quaternion();
      root.getWorldQuaternion(rootInv).invert();
      const pa = new THREE.Vector3();
      const pb = new THREE.Vector3();
      a.getWorldPosition(pa);
      b.getWorldPosition(pb);
      return pb.sub(pa).applyQuaternion(rootInv).normalize();
    };

    const restDirCan = getBoneDirInRoot(canonical.root, canonical.bones.leftUpperArm!, canonical.bones.leftLowerArm!);
    const restDirTw = getBoneDirInRoot(twisted.root, twisted.bones.leftUpperArm!, twisted.bones.leftLowerArm!);
    expect(restDirCan.angleTo(restDirTw)).toBeLessThan(1e-3);

    // Apply forward/upward canonical arm raise quaternion to both skeletons.
    const armRaise = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.9, 0.25, -0.4));
    const pose: Partial<Record<HumanBone, Quat>> = {
      leftUpperArm: [armRaise.x, armRaise.y, armRaise.z, armRaise.w],
      leftLowerArm: [0.4, 0.1, -0.1, 0.9055385],
    };

    applyRetargetedPose(canonicalRetarget, pose);
    applyRetargetedPose(twistedRetarget, pose);
    canonical.root.updateWorldMatrix(true, true);
    twisted.root.updateWorldMatrix(true, true);

    const posedUpperDirCan = getBoneDirInRoot(
      canonical.root,
      canonical.bones.leftUpperArm!,
      canonical.bones.leftLowerArm!,
    );
    const posedUpperDirTw = getBoneDirInRoot(
      twisted.root,
      twisted.bones.leftUpperArm!,
      twisted.bones.leftLowerArm!,
    );
    expect(posedUpperDirCan.angleTo(posedUpperDirTw)).toBeLessThan(1e-3);

    const posedLowerDirCan = getBoneDirInRoot(
      canonical.root,
      canonical.bones.leftLowerArm!,
      canonical.bones.leftHand!,
    );
    const posedLowerDirTw = getBoneDirInRoot(
      twisted.root,
      twisted.bones.leftLowerArm!,
      twisted.bones.leftHand!,
    );
    expect(posedLowerDirCan.angleTo(posedLowerDirTw)).toBeLessThan(1e-3);
  });

  it('Test 3: Exact round-trip inverse via canonicalDeltaFromTargetLocal', () => {
    const twisted = buildTwistedTPoseSkeleton(1.1);
    const retarget = buildSkeletonRetarget(twisted.root, twisted.bones);

    const testQuats: Quat[] = [
      [0, 0, 0, 1],
      [0.35, -0.22, 0.41, 0.813019],
      [-0.5, 0.5, -0.5, 0.5],
      [0.12, 0.68, -0.33, 0.643661],
    ];

    for (const [hb, entry] of Object.entries(retarget.entries) as [HumanBone, NonNullable<typeof retarget.entries[HumanBone]>][]) {
      for (const qIn of testQuats) {
        const qNorm = new THREE.Quaternion(qIn[0], qIn[1], qIn[2], qIn[3]).normalize();
        applyRetargetedPose(retarget, { [hb]: [qNorm.x, qNorm.y, qNorm.z, qNorm.w] });

        const recovered = canonicalDeltaFromTargetLocal(entry, entry.node.quaternion);
        const qOut = new THREE.Quaternion(recovered[0], recovered[1], recovered[2], recovered[3]).normalize();
        const dot = Math.abs(qNorm.dot(qOut));
        expect(dot).toBeGreaterThan(0.9999);
      }
    }
  });

  it('Test 4: World-delta FK helper (retargetWorldDeltaToCanonical & canonicalWorldFrameForBone)', () => {
    const twisted = buildTwistedTPoseSkeleton(0.85);
    const retarget = buildSkeletonRetarget(twisted.root, twisted.bones);
    const entry = retarget.entries.leftUpperArm!;

    const initialPose: Quat = [0.2, -0.15, 0.3, 0.9205976];
    applyRetargetedPose(retarget, { leftUpperArm: initialPose });
    twisted.root.updateWorldMatrix(true, true);

    const startWorldQuat = new THREE.Quaternion();
    entry.node.getWorldQuaternion(startWorldQuat);

    // Check canonicalWorldFrameForBone relationship: boneWorldQuat = frame * pose0 * basisConv.
    const frame = canonicalWorldFrameForBone(entry, startWorldQuat, initialPose);
    const reconstructed = frame
      .clone()
      .multiply(new THREE.Quaternion(...initialPose).normalize())
      .multiply(entry.basisConv)
      .normalize();
    expect(reconstructed.angleTo(startWorldQuat)).toBeLessThan(1e-5);

    // Apply an arbitrary world-space rotation delta.
    const worldDelta = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0.3, 0.8, -0.5).normalize(),
      0.73,
    );
    const expectedWorldQuat = worldDelta.clone().multiply(startWorldQuat).normalize();

    const nextCanonicalPose = retargetWorldDeltaToCanonical(entry, worldDelta, startWorldQuat, initialPose);
    applyRetargetedPose(retarget, { leftUpperArm: nextCanonicalPose });
    twisted.root.updateWorldMatrix(true, true);

    const actualWorldQuat = new THREE.Quaternion();
    entry.node.getWorldQuaternion(actualWorldQuat);
    expect(actualWorldQuat.angleTo(expectedWorldQuat)).toBeLessThan(1e-5);
  });

  it('Test 5: Live mannequin verification — CANONICAL_REST_WORLD_QUAT covers all 52 HUMAN_BONES with unit quaternions', () => {
    expect(HUMAN_BONES.length).toBe(52);
    for (const hb of HUMAN_BONES) {
      const q = CANONICAL_REST_WORLD_QUAT[hb];
      expect(q, `missing ${hb}`).toBeDefined();
      const len = Math.hypot(q[0], q[1], q[2], q[3]);
      expect(Math.abs(len - 1)).toBeLessThan(1e-5);
    }

    for (const lb of LIMB_POSTURE_BONES) {
      const d = CANONICAL_LIMB_DIR[lb];
      expect(d, `missing limb dir ${lb}`).toBeDefined();
      const len = Math.hypot(d![0], d![1], d![2]);
      expect(Math.abs(len - 1)).toBeLessThan(1e-5);
    }
  });

  it('Test 6: T-pose & A-pose retargeting preserves bone lengths with zero disconnection and bounded elbow rotation', () => {
    const tPose = buildTwistedTPoseSkeleton(0.4);
    const tRetarget = buildSkeletonRetarget(tPose.root, tPose.bones);

    const aPose = buildCanonicalSkeleton();
    const aRetarget = buildSkeletonRetarget(aPose.root, aPose.bones);

    const measureBoneLengths = (bones: Partial<Record<HumanBone, THREE.Bone>>) => {
      const pairs: [HumanBone, HumanBone][] = [
        ['leftUpperArm', 'leftLowerArm'],
        ['leftLowerArm', 'leftHand'],
        ['rightUpperArm', 'rightLowerArm'],
        ['rightLowerArm', 'rightHand'],
        ['leftUpperLeg', 'leftLowerLeg'],
        ['leftLowerLeg', 'leftFoot'],
      ];
      return pairs.map(([a, b]) => {
        const pa = new THREE.Vector3();
        const pb = new THREE.Vector3();
        bones[a]!.getWorldPosition(pa);
        bones[b]!.getWorldPosition(pb);
        return pa.distanceTo(pb);
      });
    };

    const restLengthsT = measureBoneLengths(tPose.bones);
    const restLengthsA = measureBoneLengths(aPose.bones);

    // Apply an extreme over-flexed / twisted elbow & arm pose with clamp: true
    const extremeElbow = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 2.4, 3.0)); // >155 deg bend + >110 deg twist
    const extremePose: Partial<Record<HumanBone, Quat>> = {
      leftUpperArm: [0.3, -0.2, 0.1, 0.9273618],
      leftLowerArm: [extremeElbow.x, extremeElbow.y, extremeElbow.z, extremeElbow.w],
      rightLowerArm: [0, 0, -0.8, 0.6], // backwards hyperextension attempt
    };

    applyRetargetedPose(tRetarget, extremePose, { clamp: true });
    applyRetargetedPose(aRetarget, extremePose, { clamp: true });
    tPose.root.updateWorldMatrix(true, true);
    aPose.root.updateWorldMatrix(true, true);

    const posedLengthsT = measureBoneLengths(tPose.bones);
    const posedLengthsA = measureBoneLengths(aPose.bones);
    for (let i = 0; i < restLengthsT.length; i++) {
      expect(posedLengthsT[i]).toBeCloseTo(restLengthsT[i]!, 5);
      expect(posedLengthsA[i]).toBeCloseTo(restLengthsA[i]!, 5);
    }

    // Elbow rotation relative to aligned rest is bounded (never > 155 deg)
    const entryL = tRetarget.entries.leftLowerArm!;
    const deltaL = entryL.alignedRestLocal.clone().invert().multiply(entryL.node.quaternion);
    const angleL = 2 * Math.acos(Math.min(1, Math.abs(deltaL.w)));
    expect(angleL).toBeLessThanOrEqual((155 * Math.PI) / 180 + 1e-3);
  });
});
