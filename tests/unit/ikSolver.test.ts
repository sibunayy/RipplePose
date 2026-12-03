import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Euler, Quaternion, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { Quat, Vec3 } from '../../src/doc/types';
import { HUMAN_BONES, type HumanBone } from '../../src/rig/humanBones';
import { VRM_TO_GAME_ENGINE } from '../../src/makehuman/vrmBones';
import { clampBoneRotation, decomposeSwingTwist } from '../../src/rig/jointLimits';
import {
  EFFECTOR_TO_LIMB,
  IK_LIMB_CHAINS,
  SPINE_CHAIN,
  computeDefaultPole,
  enforceGroundContact,
  evaluateRigFk,
  solveHipsWithPins,
  solveSpineIk,
  solveTwoBoneIk,
  type ActivePin,
  type ClampBoneFn,
  type IkBoneRest,
  type IkRigData,
} from '../../src/rig/ikSolver';

function qFromEuler(x: number, y: number, z: number): Quaternion {
  return new Quaternion().setFromEuler(new Euler(x, y, z, 'XYZ')).normalize();
}

function quatAngle(a: Quat, b: Quat): number {
  const dot = Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]));
  return 2 * Math.acos(dot);
}

function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function expectSameQuat(actual: Quat, expected: Quat, eps = 1e-4): void {
  expect(quatAngle(actual, expected)).toBeLessThan(eps);
}

/**
 * Builds a synthetic VRM humanoid rig from desired character-root world bind joint positions and
 * non-identity world bind orientations, verifying bind-relative local `restPosition` & `restQuat`.
 */
function createTestRig(): {
  rig: IkRigData;
  worldJoints: Record<HumanBone, Vec3>;
} {
  const specs: Array<{
    bone: HumanBone;
    parent: HumanBone | null;
    pos: Vec3;
    worldQ: Quaternion;
  }> = [
    { bone: 'hips', parent: null, pos: [0, 0.94, 0], worldQ: qFromEuler(0.03, 0.0, -0.02) },
    { bone: 'spine', parent: 'hips', pos: [0, 1.05, 0.01], worldQ: qFromEuler(-0.04, 0.02, 0.01) },
    { bone: 'chest', parent: 'spine', pos: [0, 1.21, 0.01], worldQ: qFromEuler(0.05, -0.02, 0.0) },
    { bone: 'upperChest', parent: 'chest', pos: [0, 1.35, 0.0], worldQ: qFromEuler(-0.02, 0.01, 0.02) },
    { bone: 'neck', parent: 'upperChest', pos: [0, 1.47, 0.01], worldQ: qFromEuler(0.06, 0.0, 0.0) },
    { bone: 'head', parent: 'neck', pos: [0, 1.56, 0.02], worldQ: qFromEuler(-0.03, 0.02, -0.01) },

    // Left arm (A-pose ~45 deg down, rotated bone frames)
    { bone: 'leftShoulder', parent: 'upperChest', pos: [0.06, 1.43, 0.0], worldQ: qFromEuler(0.1, 0.2, -1.3) },
    { bone: 'leftUpperArm', parent: 'leftShoulder', pos: [0.18, 1.42, -0.01], worldQ: qFromEuler(0.15, -0.1, -2.25) },
    { bone: 'leftLowerArm', parent: 'leftUpperArm', pos: [0.37, 1.23, -0.02], worldQ: qFromEuler(0.2, 0.05, -2.3) },
    { bone: 'leftHand', parent: 'leftLowerArm', pos: [0.54, 1.06, 0.0], worldQ: qFromEuler(0.0, 0.3, -2.35) },

    // Right arm (mirrored A-pose)
    { bone: 'rightShoulder', parent: 'upperChest', pos: [-0.06, 1.43, 0.0], worldQ: qFromEuler(0.1, -0.2, 1.3) },
    { bone: 'rightUpperArm', parent: 'rightShoulder', pos: [-0.18, 1.42, -0.01], worldQ: qFromEuler(0.15, 0.1, 2.25) },
    { bone: 'rightLowerArm', parent: 'rightUpperArm', pos: [-0.37, 1.23, -0.02], worldQ: qFromEuler(0.2, -0.05, 2.3) },
    { bone: 'rightHand', parent: 'rightLowerArm', pos: [-0.54, 1.06, 0.0], worldQ: qFromEuler(0.0, -0.3, 2.35) },

    // Left leg (non-identity rest frames pointing downward)
    { bone: 'leftUpperLeg', parent: 'hips', pos: [0.095, 0.89, 0.0], worldQ: qFromEuler(0.04, 0.12, 3.12) },
    { bone: 'leftLowerLeg', parent: 'leftUpperLeg', pos: [0.095, 0.49, 0.0], worldQ: qFromEuler(-0.03, 0.1, 3.13) },
    { bone: 'leftFoot', parent: 'leftLowerLeg', pos: [0.095, 0.08, -0.01], worldQ: qFromEuler(1.1, 0.05, 0.02) },
    { bone: 'leftToes', parent: 'leftFoot', pos: [0.095, 0.015, 0.13], worldQ: qFromEuler(1.55, 0.0, 0.0) },

    // Right leg
    { bone: 'rightUpperLeg', parent: 'hips', pos: [-0.095, 0.89, 0.0], worldQ: qFromEuler(0.04, -0.12, -3.12) },
    { bone: 'rightLowerLeg', parent: 'rightUpperLeg', pos: [-0.095, 0.49, 0.0], worldQ: qFromEuler(-0.03, -0.1, -3.13) },
    { bone: 'rightFoot', parent: 'rightLowerLeg', pos: [-0.095, 0.08, -0.01], worldQ: qFromEuler(1.1, -0.05, -0.02) },
    { bone: 'rightToes', parent: 'rightFoot', pos: [-0.095, 0.015, 0.13], worldQ: qFromEuler(1.55, 0.0, 0.0) },
  ];

  const worldByBone = new Map(specs.map((s) => [s.bone, s]));
  const bones: Partial<Record<HumanBone, IkBoneRest>> = {};
  const worldJoints = {} as Record<HumanBone, Vec3>;

  for (const s of specs) {
    worldJoints[s.bone] = s.pos;
    if (s.parent === null) {
      bones[s.bone] = {
        parent: null,
        restPosition: [...s.pos],
        restQuat: [s.worldQ.x, s.worldQ.y, s.worldQ.z, s.worldQ.w],
      };
    } else {
      const parentSpec = worldByBone.get(s.parent)!;
      const invParentQ = parentSpec.worldQ.clone().invert();
      const localPos = new Vector3(...s.pos)
        .sub(new Vector3(...parentSpec.pos))
        .applyQuaternion(invParentQ);
      const localQ = invParentQ.clone().multiply(s.worldQ).normalize();
      bones[s.bone] = {
        parent: s.parent,
        restPosition: [localPos.x, localPos.y, localPos.z],
        restQuat: [localQ.x, localQ.y, localQ.z, localQ.w],
      };
    }
  }

  return {
    rig: { bones, rootScale: 1, footSoleOffset: 0.08 },
    worldJoints,
  };
}

async function loadMannequinIkRig(): Promise<IkRigData> {
  // The pre-engine mannequin: same rest skeleton as the engine's neutral body (mannequinAsset.test.ts).
  const manifest = { bones: VRM_TO_GAME_ENGINE as Partial<Record<HumanBone, string>> };
  const buf = readFileSync(fileURLToPath(new URL('../../scripts/assets/reference/mannequin-v6.glb', import.meta.url)));
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.parseAsync(
    buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    '',
  );
  gltf.scene.updateMatrixWorld(true);

  const byName = new Map<string, import('three').Bone>();
  gltf.scene.traverse((o) => {
    if ((o as import('three').Bone).isBone) byName.set(o.name, o as import('three').Bone);
  });

  const nodeToHuman = new Map<import('three').Object3D, HumanBone>();
  for (const hb of HUMAN_BONES) {
    const nodeName = manifest.bones[hb];
    if (nodeName) {
      const b = byName.get(nodeName);
      if (b) nodeToHuman.set(b, hb);
    }
  }

  const bones: Partial<Record<HumanBone, IkBoneRest>> = {};
  for (const [node, hb] of nodeToHuman.entries()) {
    const parentHb = node.parent ? (nodeToHuman.get(node.parent) ?? null) : null;
    bones[hb] = {
      parent: parentHb,
      restPosition: [node.position.x, node.position.y, node.position.z],
      restQuat: [node.quaternion.x, node.quaternion.y, node.quaternion.z, node.quaternion.w],
    };
  }

  const hipsNode = Array.from(nodeToHuman.entries()).find(([, hb]) => hb === 'hips')?.[0];
  const leftFootNode = Array.from(nodeToHuman.entries()).find(([, hb]) => hb === 'leftFoot')?.[0];
  const footPos = new Vector3();
  leftFootNode?.getWorldPosition(footPos);
  // Adjust hips restPosition to world space if parented under a root node
  if (hipsNode && bones.hips) {
    const hipsPos = new Vector3();
    const hipsQuat = new Quaternion();
    hipsNode.getWorldPosition(hipsPos);
    hipsNode.getWorldQuaternion(hipsQuat);
    bones.hips.restPosition = [hipsPos.x, hipsPos.y, hipsPos.z];
    bones.hips.restQuat = [hipsQuat.x, hipsQuat.y, hipsQuat.z, hipsQuat.w];
  }

  return {
    bones,
    rootScale: 1,
    footSoleOffset: Math.max(0.05, footPos.y),
  };
}

describe('ikSolver', () => {
  it('exports expected chain constants and evaluates bind FK accurately', () => {
    expect(IK_LIMB_CHAINS.leftArm).toEqual({
      upper: 'leftUpperArm',
      lower: 'leftLowerArm',
      end: 'leftHand',
      effector: 'leftHand',
    });
    expect(EFFECTOR_TO_LIMB.rightFoot).toBe('rightLeg');
    expect(SPINE_CHAIN).toEqual(['spine', 'chest', 'upperChest', 'neck', 'head']);

    const { rig, worldJoints } = createTestRig();
    const fk = evaluateRigFk(rig, {});
    for (const [bone, expected] of Object.entries(worldJoints) as [HumanBone, Vec3][]) {
      expect(dist3(fk.worldPos[bone]!, expected)).toBeLessThan(1e-6);
    }
  });

  it('1. converges reachable left & right arm targets within < 1e-3 m and bends elbow toward pole', () => {
    const { rig } = createTestRig();
    const inputPose: Partial<Record<HumanBone, Quat>> = {};

    for (const limb of ['leftArm', 'rightArm'] as const) {
      const side = limb === 'leftArm' ? 1 : -1;
      const targetPos: Vec3 = [side * 0.24, 1.32, 0.14];
      const polePos = computeDefaultPole(rig, inputPose, limb);
      const solved = solveTwoBoneIk({ rig, pose: inputPose, limb, targetPos });

      // Input pose was not mutated.
      expect(inputPose).toEqual({});

      const fk = evaluateRigFk(rig, solved);
      const { upper, lower, end } = IK_LIMB_CHAINS[limb];
      expect(dist3(fk.worldPos[end]!, targetPos)).toBeLessThan(1e-3);

      // Elbow lies on the pole side of the shoulder->hand line (backward -Z / outward).
      const u = new Vector3(...fk.worldPos[end]!).sub(new Vector3(...fk.worldPos[upper]!)).normalize();
      const toElbow = new Vector3(...fk.worldPos[lower]!).sub(new Vector3(...fk.worldPos[upper]!));
      const toPole = new Vector3(...polePos).sub(new Vector3(...fk.worldPos[upper]!));
      const elbowPerp = toElbow.addScaledVector(u, -toElbow.dot(u));
      const polePerp = toPole.addScaledVector(u, -toPole.dot(u));
      expect(elbowPerp.dot(polePerp)).toBeGreaterThan(0);
      expect(fk.worldPos[lower]![2]).toBeLessThan(fk.worldPos[upper]![2]);
    }
  });

  it('2. converges reachable leg targets within < 1e-3 m and bends knee forward (+Z)', () => {
    const { rig } = createTestRig();

    for (const limb of ['leftLeg', 'rightLeg'] as const) {
      const side = limb === 'leftLeg' ? 1 : -1;
      const targetPos: Vec3 = [side * 0.11, 0.32, 0.12];
      const solved = solveTwoBoneIk({ rig, pose: {}, limb, targetPos });

      const fk = evaluateRigFk(rig, solved);
      const { upper, lower, end } = IK_LIMB_CHAINS[limb];
      expect(dist3(fk.worldPos[end]!, targetPos)).toBeLessThan(1e-3);
      expect(fk.worldPos[lower]![2]).toBeGreaterThan(
        Math.max(fk.worldPos[upper]![2], fk.worldPos[end]![2]),
      );
    }
  });

  it('3. handles over-extended targets smoothly with zero NaN and soft-extension distance L1 + L2 - 0.002', () => {
    const { rig } = createTestRig();
    const fk0 = evaluateRigFk(rig, {});
    const upper = new Vector3(...fk0.worldPos.leftUpperArm!);
    const lower = new Vector3(...fk0.worldPos.leftLowerArm!);
    const end = new Vector3(...fk0.worldPos.leftHand!);
    const l1 = upper.distanceTo(lower);
    const l2 = lower.distanceTo(end);

    const farTarget: Vec3 = [1.4, 1.8, 1.1];
    const solved = solveTwoBoneIk({ rig, pose: {}, limb: 'leftArm', targetPos: farTarget });

    for (const q of Object.values(solved)) {
      expect(q!.every(Number.isFinite)).toBe(true);
      expect(Math.hypot(...q!)).toBeCloseTo(1, 5);
    }

    const fk = evaluateRigFk(rig, solved);
    const solvedEnd = new Vector3(...fk.worldPos.leftHand!);
    const span = solvedEnd.clone().sub(upper);
    expect(span.length()).toBeCloseTo(l1 + l2 - 0.002, 4);

    const targetDir = new Vector3(...farTarget).sub(upper).normalize();
    expect(span.normalize().dot(targetDir)).toBeGreaterThan(0.9999);
  });

  it('4. moving polePos swings elbow/knee around upper->end axis while keeping effector on target < 1e-3 m', () => {
    const { rig } = createTestRig();
    const targetPos: Vec3 = [0.24, 1.32, 0.25];

    const poleBack: Vec3 = [0.2, 1.35, -1.0];
    const poleOut: Vec3 = [1.2, 1.35, 0.1];
    const poleUp: Vec3 = [0.2, 2.4, 0.1];

    const sBack = solveTwoBoneIk({ rig, pose: {}, limb: 'leftArm', targetPos, polePos: poleBack });
    const sOut = solveTwoBoneIk({ rig, pose: {}, limb: 'leftArm', targetPos, polePos: poleOut });
    const sUp = solveTwoBoneIk({ rig, pose: {}, limb: 'leftArm', targetPos, polePos: poleUp });

    const fkBack = evaluateRigFk(rig, sBack);
    const fkOut = evaluateRigFk(rig, sOut);
    const fkUp = evaluateRigFk(rig, sUp);

    expect(dist3(fkBack.worldPos.leftHand!, targetPos)).toBeLessThan(1e-3);
    expect(dist3(fkOut.worldPos.leftHand!, targetPos)).toBeLessThan(1e-3);
    expect(dist3(fkUp.worldPos.leftHand!, targetPos)).toBeLessThan(1e-3);

    const eBack = fkBack.worldPos.leftLowerArm!;
    const eOut = fkOut.worldPos.leftLowerArm!;
    const eUp = fkUp.worldPos.leftLowerArm!;

    expect(dist3(eBack, eOut)).toBeGreaterThan(0.1);
    expect(dist3(eOut, eUp)).toBeGreaterThan(0.1);
    expect(eOut[0]).toBeGreaterThan(eBack[0] + 0.05);
    expect(eUp[1]).toBeGreaterThan(eBack[1] + 0.05);
  });

  it('5. preserveEndWorldQuat locks foot/hand world orientation within < 1e-4 while limb bends', () => {
    const { rig } = createTestRig();
    const fk0 = evaluateRigFk(rig, {});
    const flatFootQ = fk0.worldQuat.leftFoot!;
    const targetPos: Vec3 = [0.095, 0.28, 0.14];

    const solved = solveTwoBoneIk({
      rig,
      pose: {},
      limb: 'leftLeg',
      targetPos,
      preserveEndWorldQuat: flatFootQ,
    });

    const fk = evaluateRigFk(rig, solved);
    expect(dist3(fk.worldPos.leftFoot!, targetPos)).toBeLessThan(1e-3);
    expectSameQuat(fk.worldQuat.leftFoot!, flatFootQ, 1e-4);
    expect(quatAngle(solved.leftLowerLeg!, [0, 0, 0, 1])).toBeGreaterThan(0.3);
  });

  it('6. solveHipsWithPins crouching -0.25m keeps both pinned feet planted < 2e-3 m with knees flexing forward', () => {
    const { rig } = createTestRig();
    const fk0 = evaluateRigFk(rig, {});

    const pins: ActivePin[] = [
      {
        effector: 'leftFoot',
        position: fk0.worldPos.leftFoot!,
        rotation: fk0.worldQuat.leftFoot!,
      },
      {
        effector: 'rightFoot',
        position: fk0.worldPos.rightFoot!,
        rotation: fk0.worldQuat.rightFoot!,
      },
    ];

    const res = solveHipsWithPins({
      rig,
      pose: {},
      rootOffset: [0, 0, 0],
      newRootOffset: [0, -0.25, 0],
      pins,
      groundContact: true,
    });

    const fk = evaluateRigFk(rig, res.pose, res.rootOffset);
    expect(fk.worldPos.hips![1]).toBeCloseTo(fk0.worldPos.hips![1] - 0.25, 3);
    expect(dist3(fk.worldPos.leftFoot!, pins[0]!.position)).toBeLessThan(2e-3);
    expect(dist3(fk.worldPos.rightFoot!, pins[1]!.position)).toBeLessThan(2e-3);
    expectSameQuat(fk.worldQuat.leftFoot!, pins[0]!.rotation!, 1e-4);
    expectSameQuat(fk.worldQuat.rightFoot!, pins[1]!.rotation!, 1e-4);
    expect(fk.worldPos.leftLowerLeg![2]).toBeGreaterThan(fk0.worldPos.leftLowerLeg![2] + 0.15);
    expect(fk.worldPos.rightLowerLeg![2]).toBeGreaterThan(fk0.worldPos.rightLowerLeg![2] + 0.15);
  });

  it('7. solveSpineIk dragging head forward/sideways reduces distance and distributes bend across multiple spine bones', () => {
    const { rig } = createTestRig();
    const fk0 = evaluateRigFk(rig, {});
    const head0 = fk0.worldPos.head!;
    const targetPos: Vec3 = [head0[0] + 0.12, head0[1] - 0.06, head0[2] + 0.22];
    const initialDist = dist3(head0, targetPos);

    const solved = solveSpineIk({
      rig,
      pose: {},
      targetBone: 'head',
      targetPos,
    });

    const fk = evaluateRigFk(rig, solved);
    const finalDist = dist3(fk.worldPos.head!, targetPos);
    expect(finalDist).toBeLessThan(initialDist * 0.2);

    const activeJoints = (['spine', 'chest', 'upperChest', 'neck'] as const).filter(
      (b) => quatAngle(solved[b] ?? [0, 0, 0, 1], [0, 0, 0, 1]) > 0.02,
    );
    expect(activeJoints.length).toBeGreaterThanOrEqual(3);
  });

  it('8. enforceGroundContact lifts hips when a foot or toe drops below y = 0', () => {
    const { rig } = createTestRig();

    // Case A: hips pushed down below floor level.
    const dropped = enforceGroundContact({
      rig,
      pose: {},
      rootOffset: [0, -0.18, 0],
    });
    const fkA = evaluateRigFk(rig, dropped.pose, dropped.rootOffset);
    expect(fkA.worldPos.leftFoot![1] - rig.footSoleOffset).toBeGreaterThanOrEqual(-1e-4);
    expect(fkA.worldPos.rightFoot![1] - rig.footSoleOffset).toBeGreaterThanOrEqual(-1e-4);
    expect(fkA.worldPos.leftToes![1] - 0.015).toBeGreaterThanOrEqual(-1e-4);
    expect(dropped.rootOffset[1]).toBeCloseTo(0, 4);

    // Case B: left leg rotated downward at hips while rootOffset is [0,0,0], plus right foot pinned on floor.
    const fk0 = evaluateRigFk(rig, {});
    const qDip = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.25);
    const dippedPose: Partial<Record<HumanBone, Quat>> = {
      leftUpperLeg: [qDip.x, qDip.y, qDip.z, qDip.w],
    };
    const rightPin: ActivePin = {
      effector: 'rightFoot',
      position: fk0.worldPos.rightFoot!,
      rotation: fk0.worldQuat.rightFoot!,
    };
    const grounded = enforceGroundContact({
      rig,
      pose: dippedPose,
      rootOffset: [0, 0, 0],
      pins: [rightPin],
    });
    const fkB = evaluateRigFk(rig, grounded.pose, grounded.rootOffset);
    const minSole = Math.min(
      fkB.worldPos.leftFoot![1] - rig.footSoleOffset,
      fkB.worldPos.rightFoot![1] - rig.footSoleOffset,
      fkB.worldPos.leftToes![1] - 0.015,
      fkB.worldPos.rightToes![1] - 0.015,
    );
    expect(minSole).toBeGreaterThanOrEqual(-1e-4);
    expect(dist3(fkB.worldPos.rightFoot!, rightPin.position)).toBeLessThan(2e-3);
  });

  it('9. clampBone callback is honored during 2-bone and spine solves', () => {
    const { rig } = createTestRig();

    // Clamp every bone's rotation angle from identity to at most 0.35 rad.
    const maxAngle = 0.35;
    const clampMaxAngle: ClampBoneFn = (_bone, q) => {
      const qn = new Quaternion(q[0], q[1], q[2], q[3]).normalize();
      const w = Math.min(1, Math.abs(qn.w));
      const angle = 2 * Math.acos(w);
      if (angle <= maxAngle || angle < 1e-8) return [qn.x, qn.y, qn.z, qn.w];
      const clamped = new Quaternion().slerpQuaternions(new Quaternion(), qn, maxAngle / angle);
      return [clamped.x, clamped.y, clamped.z, clamped.w];
    };

    const armPose = solveTwoBoneIk({
      rig,
      pose: {},
      limb: 'leftArm',
      targetPos: [0.1, 1.65, 0.35],
      clampBone: clampMaxAngle,
    });
    expect(quatAngle(armPose.leftUpperArm!, [0, 0, 0, 1])).toBeLessThanOrEqual(maxAngle + 1e-5);
    expect(quatAngle(armPose.leftLowerArm!, [0, 0, 0, 1])).toBeLessThanOrEqual(maxAngle + 1e-5);

    // Clamp spine: lock neck to identity and cap other spine bones to 0.12 rad.
    const clampSpine: ClampBoneFn = (bone, q) => {
      if (bone === 'neck') return [0, 0, 0, 1];
      const qn = new Quaternion(q[0], q[1], q[2], q[3]).normalize();
      const w = Math.min(1, Math.abs(qn.w));
      const angle = 2 * Math.acos(w);
      if (angle <= 0.12 || angle < 1e-8) return [qn.x, qn.y, qn.z, qn.w];
      const clamped = new Quaternion().slerpQuaternions(new Quaternion(), qn, 0.12 / angle);
      return [clamped.x, clamped.y, clamped.z, clamped.w];
    };

    const fk0 = evaluateRigFk(rig, {});
    const head0 = fk0.worldPos.head!;
    const headTarget: Vec3 = [head0[0] + 0.15, head0[1] - 0.1, head0[2] + 0.28];
    const spinePose = solveSpineIk({
      rig,
      pose: {},
      targetBone: 'head',
      targetPos: headTarget,
      clampBone: clampSpine,
    });

    expectSameQuat(spinePose.neck!, [0, 0, 0, 1], 1e-6);
    for (const b of ['spine', 'chest', 'upperChest'] as const) {
      expect(quatAngle(spinePose[b]!, [0, 0, 0, 1])).toBeLessThanOrEqual(0.12 + 1e-5);
    }
    const fkSpine = evaluateRigFk(rig, spinePose);
    expect(dist3(fkSpine.worldPos.head!, headTarget)).toBeLessThan(dist3(head0, headTarget));
  });

  it('10. deep crouch (-0.35m) with pinned feet & joint limits bends knees > 50 deg and never clips floor', async () => {
    const rig = await loadMannequinIkRig();
    const fk0 = evaluateRigFk(rig, {});

    const pins: ActivePin[] = [
      {
        effector: 'leftFoot',
        position: fk0.worldPos.leftFoot!,
        rotation: fk0.worldQuat.leftFoot!,
      },
      {
        effector: 'rightFoot',
        position: fk0.worldPos.rightFoot!,
        rotation: fk0.worldQuat.rightFoot!,
      },
    ];

    const res = solveHipsWithPins({
      rig,
      pose: {},
      rootOffset: [0, 0, 0],
      newRootOffset: [0, -0.35, 0],
      pins,
      groundContact: true,
      clampBone: clampBoneRotation,
    });

    const fk = evaluateRigFk(rig, res.pose, res.rootOffset);

    // Hips lowered cleanly and stayed above minimum floor clearance
    expect(fk.worldPos.hips![1]).toBeLessThan(fk0.worldPos.hips![1] - 0.25);
    expect(fk.worldPos.hips![1]).toBeGreaterThanOrEqual(rig.footSoleOffset + 0.08 - 1e-4);

    // Both knees bent > 50 deg (never locked straight!)
    for (const side of ['left', 'right'] as const) {
      const upper = new Vector3(...fk.worldPos[`${side}UpperLeg`]!);
      const lower = new Vector3(...fk.worldPos[`${side}LowerLeg`]!);
      const foot = new Vector3(...fk.worldPos[`${side}Foot`]!);
      const thighDir = lower.clone().sub(upper).normalize();
      const calfDir = foot.clone().sub(lower).normalize();
      const kneeBendDeg = (thighDir.angleTo(calfDir) * 180) / Math.PI;
      expect(kneeBendDeg).toBeGreaterThan(50);
    }

    // Feet and toes stay on/above y = 0
    const minSoleY = Math.min(
      fk.worldPos.leftFoot![1] - rig.footSoleOffset,
      fk.worldPos.rightFoot![1] - rig.footSoleOffset,
      fk.worldPos.leftToes![1] - 0.015,
      fk.worldPos.rightToes![1] - 0.015,
    );
    expect(minSoleY).toBeGreaterThanOrEqual(-0.005);
  });

  it('11. reaching hand toward face bends elbow organically down/outward and preserves forearm twist', async () => {
    const rig = await loadMannequinIkRig();
    const fk0 = evaluateRigFk(rig, {});
    const headPos = fk0.worldPos.head!;
    const qTwist = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.6);
    const initialPose: Partial<Record<HumanBone, Quat>> = {
      leftLowerArm: [qTwist.x, qTwist.y, qTwist.z, qTwist.w],
    };
    const faceTarget: Vec3 = [headPos[0] + 0.06, headPos[1] - 0.06, headPos[2] + 0.14];

    const solved = solveTwoBoneIk({
      rig,
      pose: initialPose,
      limb: 'leftArm',
      targetPos: faceTarget,
      clampBone: clampBoneRotation,
    });

    const fk = evaluateRigFk(rig, solved);
    expect(dist3(fk.worldPos.leftHand!, faceTarget)).toBeLessThan(0.02);

    const shoulder = fk.worldPos.leftUpperArm!;
    const elbow = fk.worldPos.leftLowerArm!;
    // Elbow bends organically downward and outward, not jammed behind the back
    expect(elbow[1]).toBeLessThan(shoulder[1]);
    expect(elbow[0]).toBeGreaterThan(faceTarget[0]);
    expect(elbow[2]).toBeGreaterThan(shoulder[2] - 0.15);

    // Forearm pronation/supination twist is preserved cleanly without snapping
    const { twistAngle } = decomposeSwingTwist(solved.leftLowerArm!);
    expect(Math.abs(twistAngle - 0.6)).toBeLessThan(0.15);
  });
});
