import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, beforeAll } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RELAXED_POSE } from '../../src/doc/defaults';
import type { Quat } from '../../src/doc/types';
import { HUMAN_BONES, MIRROR, type HumanBone } from '../../src/rig/humanBones';
import {
  JOINT_LIMITS,
  clampBoneRotation,
  clampPose,
  decomposeSwingTwist,
  isWithinJointLimits,
} from '../../src/rig/jointLimits';
import { mirrorQuat } from '../../src/rig/poseOps';
import { VRM_TO_GAME_ENGINE } from '../../src/makehuman/vrmBones';

interface RigManifest {
  bones: Partial<Record<HumanBone, string>>;
}

function axisAngleQuat(x: number, y: number, z: number, angleRad: number): Quat {
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(x, y, z).normalize(), angleRad);
  return [q.x, q.y, q.z, q.w];
}

function expectSameRotation(a: Quat, b: Quat, eps = 1e-5): void {
  const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const s = dot < 0 ? -1 : 1;
  for (let i = 0; i < 4; i++) {
    expect(Math.abs(a[i]! - s * b[i]!)).toBeLessThan(eps);
  }
}

/**
 * The pre-engine mannequin: its rest skeleton is the MakeHuman engine's neutral skeleton (checked in
 * mannequinAsset.test.ts), so it stands in for it here without needing a built pack.
 */
const LEGACY_GLB = fileURLToPath(new URL('../../scripts/assets/reference/mannequin-v6.glb', import.meta.url));
const manifest: RigManifest = { bones: VRM_TO_GAME_ENGINE };

let glbScene: THREE.Group;
let bonesByHuman: Map<HumanBone, THREE.Bone>;
let restQuats: Map<HumanBone, THREE.Quaternion>;

beforeAll(async () => {
  const buf = readFileSync(LEGACY_GLB);
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
  glbScene = gltf.scene;
  glbScene.updateMatrixWorld(true);

  const byName = new Map<string, THREE.Bone>();
  glbScene.traverse((o) => {
    if ((o as THREE.Bone).isBone) byName.set(o.name, o as THREE.Bone);
  });

  bonesByHuman = new Map();
  restQuats = new Map();
  for (const hb of HUMAN_BONES) {
    const nodeName = manifest.bones[hb];
    if (!nodeName) continue;
    const bone = byName.get(nodeName);
    if (bone) {
      bonesByHuman.set(hb, bone);
      restQuats.set(hb, bone.quaternion.clone());
    }
  }
});

function withPoseAndMeasure(
  entries: Partial<Record<HumanBone, Quat>>,
  fn: () => void,
): void {
  for (const [hb, q] of Object.entries(entries) as [HumanBone, Quat][]) {
    const bone = bonesByHuman.get(hb)!;
    bone.quaternion.copy(restQuats.get(hb)!).multiply(new THREE.Quaternion(q[0], q[1], q[2], q[3]));
  }
  glbScene.updateMatrixWorld(true);
  try {
    fn();
  } finally {
    for (const hb of Object.keys(entries) as HumanBone[]) {
      bonesByHuman.get(hb)!.quaternion.copy(restQuats.get(hb)!);
    }
    glbScene.updateMatrixWorld(true);
  }
}

function worldAxisY(hb: HumanBone): THREE.Vector3 {
  return new THREE.Vector3().setFromMatrixColumn(bonesByHuman.get(hb)!.matrixWorld, 1).normalize();
}

function worldPos(hb: HumanBone): THREE.Vector3 {
  return bonesByHuman.get(hb)!.getWorldPosition(new THREE.Vector3());
}

describe('JOINT_LIMITS completeness and defaults', () => {
  it('covers all 52 HUMAN_BONES with valid limits', () => {
    expect(Object.keys(JOINT_LIMITS).length).toBe(52);
    for (const bone of HUMAN_BONES) {
      const lim = JOINT_LIMITS[bone];
      expect(lim).toBeDefined();
      expect(lim.swingPosX).toBeGreaterThanOrEqual(0);
      expect(lim.swingNegX).toBeGreaterThanOrEqual(0);
      expect(lim.swingPosZ).toBeGreaterThanOrEqual(0);
      expect(lim.swingNegZ).toBeGreaterThanOrEqual(0);
      expect(lim.twistMin).toBeLessThanOrEqual(0);
      expect(lim.twistMax).toBeGreaterThanOrEqual(0);
    }
    expect(JOINT_LIMITS.hips.unconstrained).toBe(true);
  });

  it('passes identity [0,0,0,1] and RELAXED_POSE for all 52 bones', () => {
    for (const bone of HUMAN_BONES) {
      expect(isWithinJointLimits(bone, [0, 0, 0, 1])).toBe(true);
      const q = RELAXED_POSE[bone];
      if (q) expect(isWithinJointLimits(bone, q)).toBe(true);
    }
  });
});

describe('decomposeSwingTwist', () => {
  it('reconstructs q = swing * twist and handles antipodal -q', () => {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4, -0.7, 0.25, 'YXZ'));
    const tuple: Quat = [q.x, q.y, q.z, q.w];
    const { swing, twist, twistAngle } = decomposeSwingTwist(tuple);
    const recon = new THREE.Quaternion(...swing).multiply(new THREE.Quaternion(...twist));
    expectSameRotation([recon.x, recon.y, recon.z, recon.w], tuple, 1e-6);
    expect(Math.abs(swing[1])).toBeLessThan(1e-6);

    const neg = decomposeSwingTwist([-tuple[0], -tuple[1], -tuple[2], -tuple[3]]);
    expect(neg.twistAngle).toBeCloseTo(twistAngle, 6);
  });

  it('handles 180-degree swing and 180-degree twist singularities without NaN', () => {
    for (const q of [
      [1, 0, 0, 0],
      [0, 0, 1, 0],
      [0, 1, 0, 0],
      [0, -1, 0, 0],
      [0, 0, 0, 0],
    ] as Quat[]) {
      const res = decomposeSwingTwist(q);
      expect(res.swing.every(Number.isFinite)).toBe(true);
      expect(res.twist.every(Number.isFinite)).toBe(true);
      expect(Number.isFinite(res.twistAngle)).toBe(true);
    }
  });

  it('supports a custom twistAxis', () => {
    const q = axisAngleQuat(1, 0, 0, 0.8);
    const res = decomposeSwingTwist(q, [1, 0, 0]);
    expect(res.twistAngle).toBeCloseTo(0.8, 6);
    expectSameRotation(res.swing, [0, 0, 0, 1], 1e-6);
  });
});

describe('mannequin.glb anatomical elbow & knee verification', () => {
  it('allows elbow flexion forward and clamps backwards hyperextension back to ~0 deg', () => {
    for (const side of ['left', 'right'] as const) {
      const upper: HumanBone = `${side}UpperArm`;
      const lower: HumanBone = `${side}LowerArm`;
      const hand: HumanBone = `${side}Hand`;

      // +60 deg around local +X flexes the elbow forward (43 rest + 60 = 103 deg bend).
      const flexQ = axisAngleQuat(1, 0, 0, (60 * Math.PI) / 180);
      expect(isWithinJointLimits(lower, flexQ)).toBe(true);

      let restHandDist = 0;
      let flexedHandDist = 0;
      withPoseAndMeasure({}, () => {
        restHandDist = worldPos(hand).distanceTo(worldPos(upper));
      });
      withPoseAndMeasure({ [lower]: flexQ }, () => {
        flexedHandDist = worldPos(hand).distanceTo(worldPos(upper));
      });
      expect(flexedHandDist).toBeLessThan(restHandDist);

      // -90 deg around local +X tries to hyperextend 47 deg backwards past straight.
      const hyperQ = axisAngleQuat(1, 0, 0, (-90 * Math.PI) / 180);
      expect(isWithinJointLimits(lower, hyperQ)).toBe(false);

      const clamped = clampBoneRotation(lower, hyperQ);
      expect(isWithinJointLimits(lower, clamped)).toBe(true);

      withPoseAndMeasure({ [lower]: clamped }, () => {
        const bendDeg = (worldAxisY(upper).angleTo(worldAxisY(lower)) * 180) / Math.PI;
        expect(bendDeg).toBeLessThan(1.5);
      });
    }
  });

  it('allows knee flexion backward and clamps forward hyperextension back to ~0 deg', () => {
    for (const side of ['left', 'right'] as const) {
      const upper: HumanBone = `${side}UpperLeg`;
      const lower: HumanBone = `${side}LowerLeg`;
      const foot: HumanBone = `${side}Foot`;

      // +90 deg around local +X bends the knee backward (6.8 rest + 90 = 96.8 deg bend).
      const flexQ = axisAngleQuat(1, 0, 0, (90 * Math.PI) / 180);
      expect(isWithinJointLimits(lower, flexQ)).toBe(true);

      let restFootZ = 0;
      let flexedFootZ = 0;
      withPoseAndMeasure({}, () => {
        restFootZ = worldPos(foot).z;
      });
      withPoseAndMeasure({ [lower]: flexQ }, () => {
        flexedFootZ = worldPos(foot).z;
      });
      expect(flexedFootZ).toBeLessThan(restFootZ - 0.25);

      // -45 deg around local +X tries to bend the knee forward ~38 deg past straight.
      const hyperQ = axisAngleQuat(1, 0, 0, (-45 * Math.PI) / 180);
      expect(isWithinJointLimits(lower, hyperQ)).toBe(false);

      const clamped = clampBoneRotation(lower, hyperQ);
      expect(isWithinJointLimits(lower, clamped)).toBe(true);

      withPoseAndMeasure({ [lower]: clamped }, () => {
        const bendDeg = (worldAxisY(upper).angleTo(worldAxisY(lower)) * 180) / Math.PI;
        expect(bendDeg).toBeLessThan(1.5);
      });
    }
  });

  it('allows hip flexion forward (-X) and restricts hip backward extension (+X)', () => {
    const forwardKick = axisAngleQuat(1, 0, 0, (-90 * Math.PI) / 180);
    const backwardKick = axisAngleQuat(1, 0, 0, (90 * Math.PI) / 180);
    expect(isWithinJointLimits('leftUpperLeg', forwardKick)).toBe(true);
    expect(isWithinJointLimits('leftUpperLeg', backwardKick)).toBe(false);
    expect(isWithinJointLimits('rightUpperLeg', mirrorQuat(forwardKick))).toBe(true);
    expect(isWithinJointLimits('rightUpperLeg', mirrorQuat(backwardKick))).toBe(false);
  });
});

describe('clampBoneRotation, clampPose & mirror symmetry', () => {
  const probes: Quat[] = [
    axisAngleQuat(1, 0, 0, 2.5),
    axisAngleQuat(1, 0, 0, -2.5),
    axisAngleQuat(0, 0, 1, 2.2),
    axisAngleQuat(0, 0, 1, -2.2),
    axisAngleQuat(0, 1, 0, 2.9),
    axisAngleQuat(0, 1, 0, -2.9),
    axisAngleQuat(0.6, 0.7, -0.4, 2.6),
    axisAngleQuat(-0.5, 0.3, 0.8, 1.9),
    [1, 0, 0, 0],
    [0, 0, 1, 0],
  ];

  it('always returns a normalized rotation within limits without NaN', () => {
    for (const bone of HUMAN_BONES) {
      for (const q of probes) {
        const clamped = clampBoneRotation(bone, q);
        expect(clamped.every(Number.isFinite)).toBe(true);
        expect(Math.hypot(...clamped)).toBeCloseTo(1, 6);
        expect(isWithinJointLimits(bone, clamped)).toBe(true);
      }
    }
  });

  it('leaves hips unconstrained', () => {
    const flip = axisAngleQuat(0.3, -0.7, 0.5, 2.9);
    expectSameRotation(clampBoneRotation('hips', flip), flip);
  });

  it('satisfies clampBoneRotation(MIRROR[b], mirrorQuat(q)) == mirrorQuat(clampBoneRotation(b, q)) for all 52 bones', () => {
    for (const bone of HUMAN_BONES) {
      const mirroredBone = MIRROR[bone];
      for (const q of probes) {
        const lhs = clampBoneRotation(mirroredBone, mirrorQuat(q));
        const rhs = mirrorQuat(clampBoneRotation(bone, q));
        expectSameRotation(lhs, rhs, 1e-5);
      }
    }
  });

  it('clampPose clamps all present bones immutably', () => {
    const input: Partial<Record<HumanBone, Quat>> = {
      leftLowerArm: axisAngleQuat(1, 0, 0, -1.8),
      spine: axisAngleQuat(0, 1, 0, 2.0),
    };
    const origArm = [...input.leftLowerArm!];
    const clamped = clampPose(input);
    expect(input.leftLowerArm).toEqual(origArm);
    expect(isWithinJointLimits('leftLowerArm', clamped.leftLowerArm!)).toBe(true);
    expect(isWithinJointLimits('spine', clamped.spine!)).toBe(true);
  });

  it('hinge-safe ellipse projection preserves ~90 deg knee/elbow bend with off-plane swing & twist', () => {
    for (const bone of ['leftLowerLeg', 'rightLowerLeg', 'leftLowerArm', 'rightLowerArm'] as const) {
      // 90 deg flexion (+X) combined with 15 deg off-plane Z swing and 25 deg Y twist
      const q = new THREE.Quaternion()
        .setFromEuler(new THREE.Euler(Math.PI / 2, 0.44, 0.26, 'YXZ'))
        .normalize();
      const input: Quat = [q.x, q.y, q.z, q.w];
      const clamped = clampBoneRotation(bone, input);

      expect(isWithinJointLimits(bone, clamped)).toBe(true);

      // Primary flexion angle (~90 deg) must be preserved, not collapsed toward zero.
      const { swing } = decomposeSwingTwist(clamped);
      const localYRotated = new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(...swing));
      const flexionDeg = (Math.atan2(localYRotated.z, localYRotated.y) * 180) / Math.PI;
      expect(flexionDeg).toBeGreaterThan(80);
    }
  });

  it('exposes expanded squat adduction and ankle dorsiflexion limits symmetrically', () => {
    const deg45 = (45 * Math.PI) / 180;
    expect(JOINT_LIMITS.leftUpperLeg.swingNegX).toBeCloseTo(deg45, 6);
    expect(JOINT_LIMITS.rightUpperLeg.swingPosX).toBeCloseTo(deg45, 6);
    expect(JOINT_LIMITS.leftFoot.swingNegZ).toBeCloseTo(deg45, 6);
    expect(JOINT_LIMITS.rightFoot.swingNegZ).toBeCloseTo(deg45, 6);
  });
});
