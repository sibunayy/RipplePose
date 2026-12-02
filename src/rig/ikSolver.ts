import { Quaternion, Vector3 } from 'three';
import type { Quat, Vec3 } from '../doc/types';
import type { HumanBone } from './humanBones';
import { decomposeSwingTwist } from './jointLimits';

export type IkLimb = 'leftArm' | 'rightArm' | 'leftLeg' | 'rightLeg';
export type IkEffector = 'leftHand' | 'rightHand' | 'leftFoot' | 'rightFoot';

export interface IkBoneRest {
  parent: HumanBone | null;
  restPosition: Vec3;
  restQuat: Quat;
}

export interface IkRigData {
  bones: Partial<Record<HumanBone, IkBoneRest>>;
  rootScale: number;
  footSoleOffset: number;
}

export type ClampBoneFn = (bone: HumanBone, q: Quat) => Quat;

export const IK_LIMB_CHAINS: Record<
  IkLimb,
  { upper: HumanBone; lower: HumanBone; end: HumanBone; effector: IkEffector }
> = {
  leftArm: {
    upper: 'leftUpperArm',
    lower: 'leftLowerArm',
    end: 'leftHand',
    effector: 'leftHand',
  },
  rightArm: {
    upper: 'rightUpperArm',
    lower: 'rightLowerArm',
    end: 'rightHand',
    effector: 'rightHand',
  },
  leftLeg: {
    upper: 'leftUpperLeg',
    lower: 'leftLowerLeg',
    end: 'leftFoot',
    effector: 'leftFoot',
  },
  rightLeg: {
    upper: 'rightUpperLeg',
    lower: 'rightLowerLeg',
    end: 'rightFoot',
    effector: 'rightFoot',
  },
};

export const EFFECTOR_TO_LIMB: Record<IkEffector, IkLimb> = {
  leftHand: 'leftArm',
  rightHand: 'rightArm',
  leftFoot: 'leftLeg',
  rightFoot: 'rightLeg',
};

export const SPINE_CHAIN: readonly HumanBone[] = ['spine', 'chest', 'upperChest', 'neck', 'head'];

export interface FkResult {
  worldPos: Partial<Record<HumanBone, Vec3>>;
  worldQuat: Partial<Record<HumanBone, Quat>>;
}

export interface ActivePin {
  effector: IkEffector;
  position: Vec3;
  rotation?: Quat;
  polePos?: Vec3;
}

const IDENTITY_Q = new Quaternion(0, 0, 0, 1);
const TOE_SOLE_OFFSET = 0.015;
const SOFT_EXT_EPS = 0.002;
const SPINE_DAMPING = 0.55;
const SPINE_WEIGHTS: Record<'spine' | 'chest' | 'upperChest' | 'neck', number> = {
  spine: 1.0,
  chest: 1.0,
  upperChest: 0.9,
  neck: 0.75,
};

function normalizeQuat(q: Quat): Quat {
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  if (len < 1e-12 || !Number.isFinite(len)) return [0, 0, 0, 1];
  const inv = 1 / len;
  return [q[0] * inv, q[1] * inv, q[2] * inv, q[3] * inv];
}

function toLocalPose(
  targetWorldQ: Quaternion,
  parentWorldQ: Quaternion,
  restQ: Quaternion,
): Quat {
  const invParent = parentWorldQ.clone().invert();
  const invRest = restQ.clone().invert();
  const poseQ = invRest.multiply(invParent).multiply(targetWorldQ).normalize();
  return [poseQ.x, poseQ.y, poseQ.z, poseQ.w];
}

function getBindWorldQuat(rig: IkRigData, bone: HumanBone): Quaternion {
  const chain: IkBoneRest[] = [];
  let cur: HumanBone | null = bone;
  const seen = new Set<HumanBone>();
  while (cur !== null && !seen.has(cur)) {
    seen.add(cur);
    const rest: IkBoneRest | undefined = rig.bones[cur];
    if (!rest) break;
    chain.push(rest);
    cur = rest.parent;
  }
  const q = new Quaternion();
  const rq = new Quaternion();
  for (let i = chain.length - 1; i >= 0; i--) {
    const r = chain[i]!;
    rq.set(r.restQuat[0], r.restQuat[1], r.restQuat[2], r.restQuat[3]).normalize();
    q.multiply(rq);
  }
  return q.normalize();
}

/**
 * Evaluates character-root-space FK positions and orientations for every bone in `rig.bones`,
 * traversing parents before children.
 */
export function evaluateRigFk(
  rig: IkRigData,
  pose: Partial<Record<HumanBone, Quat>>,
  rootOffset: Vec3 = [0, 0, 0],
): FkResult {
  const worldPos: Partial<Record<HumanBone, Vec3>> = {};
  const worldQuat: Partial<Record<HumanBone, Quat>> = {};
  const visiting = new Set<HumanBone>();

  const tmpPos = new Vector3();
  const tmpParentPos = new Vector3();
  const tmpParentQ = new Quaternion();
  const tmpRestQ = new Quaternion();
  const tmpPoseQ = new Quaternion();
  const tmpWorldQ = new Quaternion();

  const evaluate = (bone: HumanBone): void => {
    if (worldPos[bone] !== undefined) return;
    const rest = rig.bones[bone];
    if (!rest) return;

    if (visiting.has(bone)) return;
    visiting.add(bone);

    const hasParent = rest.parent !== null && rig.bones[rest.parent] !== undefined;
    if (hasParent && rest.parent !== null) {
      evaluate(rest.parent);
    }

    tmpRestQ.set(rest.restQuat[0], rest.restQuat[1], rest.restQuat[2], rest.restQuat[3]).normalize();
    const pq = pose[bone];
    if (pq) {
      tmpPoseQ.set(pq[0], pq[1], pq[2], pq[3]).normalize();
      tmpRestQ.multiply(tmpPoseQ);
    }

    if (hasParent && rest.parent !== null) {
      const pPos = worldPos[rest.parent]!;
      const pQ = worldQuat[rest.parent]!;
      tmpParentPos.set(pPos[0], pPos[1], pPos[2]);
      tmpParentQ.set(pQ[0], pQ[1], pQ[2], pQ[3]);

      tmpPos.set(rest.restPosition[0], rest.restPosition[1], rest.restPosition[2]);
      tmpPos.applyQuaternion(tmpParentQ).add(tmpParentPos);

      tmpWorldQ.copy(tmpParentQ).multiply(tmpRestQ).normalize();
    } else {
      const addRoot = bone === 'hips' || rest.parent === null;
      tmpPos.set(
        rest.restPosition[0] + (addRoot ? rootOffset[0] : 0),
        rest.restPosition[1] + (addRoot ? rootOffset[1] : 0),
        rest.restPosition[2] + (addRoot ? rootOffset[2] : 0),
      );
      tmpWorldQ.copy(tmpRestQ).normalize();
    }

    worldPos[bone] = [tmpPos.x, tmpPos.y, tmpPos.z];
    worldQuat[bone] = [tmpWorldQ.x, tmpWorldQ.y, tmpWorldQ.z, tmpWorldQ.w];
    visiting.delete(bone);
  };

  for (const bone of Object.keys(rig.bones) as HumanBone[]) {
    evaluate(bone);
  }

  return { worldPos, worldQuat };
}

function computeDefaultPoleFromFk(
  rig: IkRigData,
  fk: FkResult,
  limb: IkLimb,
  targetPos?: Vec3,
): Vec3 {
  const chain = IK_LIMB_CHAINS[limb];
  const pUpper = fk.worldPos[chain.upper];
  const pLower = fk.worldPos[chain.lower];
  const pEnd = fk.worldPos[chain.end];
  if (!pUpper || !pLower || !pEnd) return [0, 0, 0];

  const a = new Vector3(pUpper[0], pUpper[1], pUpper[2]);
  const b = new Vector3(pLower[0], pLower[1], pLower[2]);
  const c = new Vector3(pEnd[0], pEnd[1], pEnd[2]);
  const tgt = targetPos ? new Vector3(targetPos[0], targetPos[1], targetPos[2]) : c;

  const l1 = a.distanceTo(b);
  const l2 = b.distanceTo(c);
  const scale = Math.max(0.4, l1 + l2);

  const isArm = limb === 'leftArm' || limb === 'rightArm';
  const refBone: HumanBone = isArm
    ? rig.bones.upperChest
      ? 'upperChest'
      : rig.bones.chest
        ? 'chest'
        : rig.bones.spine
          ? 'spine'
          : 'hips'
    : 'hips';

  const deltaWorld = new Quaternion();
  const refCur = fk.worldQuat[refBone];
  if (refCur && rig.bones[refBone]) {
    const bindQ = getBindWorldQuat(rig, refBone);
    deltaWorld.set(refCur[0], refCur[1], refCur[2], refCur[3]).multiply(bindQ.invert()).normalize();
  }

  const chord = tgt.clone().sub(a);
  const chordLen = chord.length();

  let localDir: Vector3;
  if (isArm) {
    const side = limb === 'leftArm' ? 1 : -1;
    const uLocal =
      chordLen > 1e-6
        ? chord.clone().divideScalar(chordLen).applyQuaternion(deltaWorld.clone().invert())
        : new Vector3(side * 0.6, -0.7, 0.3).normalize();
    const fwd = Math.max(
      0,
      Math.min(1, uLocal.z * 0.8 + side * -uLocal.x * 0.5 + Math.max(0, uLocal.y + 0.3) * 0.5),
    );
    localDir = new Vector3(
      side * (0.35 + 0.20 * fwd),
      -0.45 - 0.37 * fwd,
      -0.82 + 1.07 * fwd,
    ).normalize();
  } else {
    const side = limb === 'leftLeg' ? 1 : -1;
    localDir = new Vector3(side * 0.22, 0, 1).normalize();
  }

  const poleDir = localDir.applyQuaternion(deltaWorld).normalize();
  if (chordLen > 1e-6) {
    const chordUnit = chord.divideScalar(chordLen);
    const perp = poleDir.clone().addScaledVector(chordUnit, -poleDir.dot(chordUnit));
    if (perp.lengthSq() < 1e-4) {
      const fallbacks = [
        new Vector3(0, 1, 0),
        new Vector3(limb.startsWith('left') ? 1 : -1, 0, 0),
        new Vector3(0, 0, 1),
      ];
      for (const fb of fallbacks) {
        const candidate = fb.applyQuaternion(deltaWorld);
        const candPerp = candidate.clone().addScaledVector(chordUnit, -candidate.dot(chordUnit));
        if (candPerp.lengthSq() >= 1e-4) {
          poleDir.copy(candPerp.normalize());
          break;
        }
      }
    }
  }

  const out = a.clone().addScaledVector(poleDir, scale);
  return [out.x, out.y, out.z];
}

/**
 * Computes an anatomically natural default pole position in character-root space for `limb`
 * (elbows backward/slightly outward relative to torso; knees forward +Z relative to hips).
 */
export function computeDefaultPole(
  rig: IkRigData,
  pose: Partial<Record<HumanBone, Quat>>,
  limb: IkLimb,
  rootOffset: Vec3 = [0, 0, 0],
): Vec3 {
  const fk = evaluateRigFk(rig, pose, rootOffset);
  return computeDefaultPoleFromFk(rig, fk, limb);
}

/**
 * Analytical 2-bone IK solver using the Law of Cosines in the `(upperPos, targetPos, polePos)`
 * plane, with soft-extension clamping, optional joint-limit clamping + 1-pass refinement, and
 * optional end-effector world orientation preservation.
 */
export function solveTwoBoneIk(params: {
  rig: IkRigData;
  pose: Partial<Record<HumanBone, Quat>>;
  rootOffset?: Vec3;
  limb: IkLimb;
  targetPos: Vec3;
  polePos?: Vec3;
  preserveEndWorldQuat?: Quat;
  clampBone?: ClampBoneFn;
}): Partial<Record<HumanBone, Quat>> {
  const {
    rig,
    pose,
    rootOffset = [0, 0, 0],
    limb,
    targetPos,
    polePos,
    preserveEndWorldQuat,
    clampBone,
  } = params;

  const out: Partial<Record<HumanBone, Quat>> = { ...pose };
  const chain = IK_LIMB_CHAINS[limb];
  const upperRest = rig.bones[chain.upper];
  const lowerRest = rig.bones[chain.lower];
  const endRest = rig.bones[chain.end];
  if (!upperRest || !lowerRest || !endRest) return out;

  const fk = evaluateRigFk(rig, out, rootOffset);
  const pA = fk.worldPos[chain.upper];
  const pB = fk.worldPos[chain.lower];
  const pC = fk.worldPos[chain.end];
  const qA = fk.worldQuat[chain.upper];
  const qB = fk.worldQuat[chain.lower];
  if (!pA || !pB || !pC || !qA || !qB) return out;

  const a = new Vector3(pA[0], pA[1], pA[2]);
  const b = new Vector3(pB[0], pB[1], pB[2]);
  const c = new Vector3(pC[0], pC[1], pC[2]);

  const l1 = a.distanceTo(b);
  const l2 = b.distanceTo(c);
  if (l1 < 1e-6 || l2 < 1e-6) return out;

  const target = new Vector3(targetPos[0], targetPos[1], targetPos[2]);
  const toTarget = target.clone().sub(a);
  const rawDist = toTarget.length();

  const eps = Math.min(SOFT_EXT_EPS, 0.05 * (l1 + l2));
  const minDist = Math.abs(l1 - l2) + eps;
  const maxDist = Math.max(minDist, l1 + l2 - eps);
  const d = Math.min(maxDist, Math.max(minDist, rawDist));

  const u = new Vector3();
  if (rawDist > 1e-6) {
    u.copy(toTarget).divideScalar(rawDist);
  } else {
    const curSpan = c.clone().sub(a);
    if (curSpan.lengthSq() > 1e-10) u.copy(curSpan.normalize());
    else u.set(0, -1, 0);
  }

  const poleVec = polePos
    ? new Vector3(polePos[0], polePos[1], polePos[2])
    : new Vector3(...computeDefaultPoleFromFk(rig, fk, limb, targetPos));
  const toPole = poleVec.clone().sub(a);
  const poleProj = toPole.addScaledVector(u, -toPole.dot(u));

  const v = new Vector3();
  if (poleProj.lengthSq() > 1e-10) {
    v.copy(poleProj.normalize());
  } else {
    const curBend = b.clone().sub(a);
    curBend.addScaledVector(u, -curBend.dot(u));
    if (curBend.lengthSq() > 1e-10) {
      v.copy(curBend.normalize());
    } else {
      const ref = Math.abs(u.x) < 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
      v.crossVectors(u, ref).normalize();
    }
  }

  const cosAlpha = Math.min(1, Math.max(-1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)));
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

  const bSolved = a
    .clone()
    .addScaledVector(u, l1 * cosAlpha)
    .addScaledVector(v, l1 * sinAlpha);
  const cSolved = a.clone().addScaledVector(u, d);

  const parentUpperQ =
    upperRest.parent && fk.worldQuat[upperRest.parent]
      ? new Quaternion(...fk.worldQuat[upperRest.parent]!).normalize()
      : new Quaternion();
  const restUpperQ = new Quaternion(...upperRest.restQuat).normalize();
  const restLowerQ = new Quaternion(...lowerRest.restQuat).normalize();

  const dirUpperCur = b.clone().sub(a).normalize();
  const dirUpperTgt = bSolved.clone().sub(a).normalize();
  const dirLowerTgt = cSolved.clone().sub(bSolved).normalize();

  const q1 = new Quaternion().setFromUnitVectors(dirUpperCur, dirUpperTgt);
  const qUpperCur = new Quaternion(qA[0], qA[1], qA[2], qA[3]).normalize();
  const qUpperSwing = q1.clone().multiply(qUpperCur).normalize();

  // Twist-align the upper bone around dirUpperTgt so the lower bone's rest +X hinge axis
  // lies on targetHinge = v x u (keeps knee/elbow flexion in-plane and prevents hinge clamping collapse).
  let qUpperSolved = qUpperSwing.clone();
  const targetHinge = new Vector3().crossVectors(v, u);
  if (targetHinge.lengthSq() > 1e-10) {
    const curHinge = new Vector3(1, 0, 0)
      .applyQuaternion(restLowerQ)
      .applyQuaternion(qUpperSwing);
    curHinge.addScaledVector(dirUpperTgt, -curHinge.dot(dirUpperTgt));
    const tgtHingeProj = targetHinge
      .clone()
      .addScaledVector(dirUpperTgt, -targetHinge.dot(dirUpperTgt));
    if (curHinge.lengthSq() > 1e-10 && tgtHingeProj.lengthSq() > 1e-10) {
      curHinge.normalize();
      tgtHingeProj.normalize();
      const cosA = Math.min(1, Math.max(-1, curHinge.dot(tgtHingeProj)));
      const sinA = new Vector3().crossVectors(curHinge, tgtHingeProj).dot(dirUpperTgt);
      const qTwist = new Quaternion().setFromAxisAngle(dirUpperTgt, Math.atan2(sinA, cosA));
      qUpperSolved = qTwist.multiply(qUpperSwing).normalize();
    }
  }

  let poseUpper = toLocalPose(qUpperSolved, parentUpperQ, restUpperQ);
  if (clampBone) {
    poseUpper = normalizeQuat(clampBone(chain.upper, poseUpper));
  }

  let qUpperFinalWorld = parentUpperQ
    .clone()
    .multiply(restUpperQ)
    .multiply(new Quaternion(...poseUpper))
    .normalize();

  const qLowerRestWorld = qUpperFinalWorld.clone().multiply(restLowerQ).normalize();
  const dirLowerRestWorld = new Vector3(...endRest.restPosition)
    .applyQuaternion(qLowerRestWorld)
    .normalize();
  const qLowerSwingWorld = new Quaternion()
    .setFromUnitVectors(dirLowerRestWorld, dirLowerTgt)
    .multiply(qLowerRestWorld)
    .normalize();

  let poseLower = toLocalPose(qLowerSwingWorld, qUpperFinalWorld, restLowerQ);
  const prevLower = out[chain.lower];
  if ((limb === 'leftArm' || limb === 'rightArm') && prevLower) {
    const { twist: prevTwist } = decomposeSwingTwist(prevLower);
    const combined = new Quaternion(...poseLower)
      .multiply(new Quaternion(...prevTwist))
      .normalize();
    poseLower = [combined.x, combined.y, combined.z, combined.w];
  }
  if (clampBone) {
    poseLower = normalizeQuat(clampBone(chain.lower, poseLower));
  }

  let qLowerFinalWorld = qUpperFinalWorld
    .clone()
    .multiply(restLowerQ)
    .multiply(new Quaternion(...poseLower))
    .normalize();

  // Lightweight 1-pass upper refinement after clamping so end effector tracks target closely.
  if (clampBone) {
    const lowerPos = a
      .clone()
      .add(new Vector3(...lowerRest.restPosition).applyQuaternion(qUpperFinalWorld));
    const endPos = lowerPos
      .clone()
      .add(new Vector3(...endRest.restPosition).applyQuaternion(qLowerFinalWorld));

    const curVec = endPos.sub(a);
    const tgtVec = target.clone().sub(a);
    if (curVec.lengthSq() > 1e-10 && tgtVec.lengthSq() > 1e-10) {
      curVec.normalize();
      tgtVec.normalize();
      if (curVec.dot(tgtVec) < 1 - 1e-5) {
        const qRefine = new Quaternion().setFromUnitVectors(curVec, tgtVec);
        const qUpperRefinedWorld = qRefine.multiply(qUpperFinalWorld).normalize();
        poseUpper = normalizeQuat(
          clampBone(chain.upper, toLocalPose(qUpperRefinedWorld, parentUpperQ, restUpperQ)),
        );
        qUpperFinalWorld = parentUpperQ
          .clone()
          .multiply(restUpperQ)
          .multiply(new Quaternion(...poseUpper))
          .normalize();
        qLowerFinalWorld = qUpperFinalWorld
          .clone()
          .multiply(restLowerQ)
          .multiply(new Quaternion(...poseLower))
          .normalize();
      }
    }
  }

  out[chain.upper] = poseUpper;
  out[chain.lower] = poseLower;

  if (preserveEndWorldQuat) {
    const targetEndQ = new Quaternion(...preserveEndWorldQuat).normalize();
    const restEndQ = new Quaternion(...endRest.restQuat).normalize();
    let poseEnd = toLocalPose(targetEndQ, qLowerFinalWorld, restEndQ);
    if (clampBone) {
      poseEnd = normalizeQuat(clampBone(chain.end, poseEnd));
    }
    out[chain.end] = poseEnd;
  }

  return out;
}

/**
 * Damped, stiffness-weighted CCD solver across the spine chain from `spine` up to `targetBone`,
 * distributing bend smoothly across all links and honoring `clampBone` on each step.
 */
export function solveSpineIk(params: {
  rig: IkRigData;
  pose: Partial<Record<HumanBone, Quat>>;
  rootOffset?: Vec3;
  targetBone: 'chest' | 'upperChest' | 'neck' | 'head';
  targetPos: Vec3;
  clampBone?: ClampBoneFn;
  iterations?: number;
}): Partial<Record<HumanBone, Quat>> {
  const {
    rig,
    pose,
    rootOffset = [0, 0, 0],
    targetBone,
    targetPos,
    clampBone,
    iterations = 10,
  } = params;

  const out: Partial<Record<HumanBone, Quat>> = { ...pose };
  if (!rig.bones[targetBone]) return out;

  const endIdx = SPINE_CHAIN.indexOf(targetBone);
  if (endIdx <= 0) return out;

  const pivots = SPINE_CHAIN.slice(0, endIdx).filter(
    (b): b is 'spine' | 'chest' | 'upperChest' | 'neck' => Boolean(rig.bones[b]),
  );
  if (pivots.length === 0) return out;

  const sumWeights = pivots.reduce((acc, b) => acc + SPINE_WEIGHTS[b], 0);
  const weightScale = SPINE_DAMPING / Math.max(1, sumWeights * 0.6);

  const target = new Vector3(targetPos[0], targetPos[1], targetPos[2]);
  const pJoint = new Vector3();
  const pEff = new Vector3();
  const vCur = new Vector3();
  const vTgt = new Vector3();
  const qFull = new Quaternion();
  const qStep = new Quaternion();
  const curWorld = new Quaternion();
  const parentWorld = new Quaternion();
  const restQ = new Quaternion();

  for (let iter = 0; iter < iterations; iter++) {
    const checkFk = evaluateRigFk(rig, out, rootOffset);
    const effInit = checkFk.worldPos[targetBone];
    if (!effInit) break;
    pEff.set(effInit[0], effInit[1], effInit[2]);
    if (pEff.distanceToSquared(target) < 1e-8) break;

    for (const pivot of pivots) {
      const fk = evaluateRigFk(rig, out, rootOffset);
      const jPos = fk.worldPos[pivot];
      const ePos = fk.worldPos[targetBone];
      const jWorldQ = fk.worldQuat[pivot];
      const rest = rig.bones[pivot];
      if (!jPos || !ePos || !jWorldQ || !rest) continue;

      pJoint.set(jPos[0], jPos[1], jPos[2]);
      pEff.set(ePos[0], ePos[1], ePos[2]);
      vCur.copy(pEff).sub(pJoint);
      vTgt.copy(target).sub(pJoint);

      if (vCur.lengthSq() < 1e-10 || vTgt.lengthSq() < 1e-10) continue;
      vCur.normalize();
      vTgt.normalize();
      if (vCur.dot(vTgt) > 1 - 1e-10) continue;

      const alpha = Math.min(1, weightScale * SPINE_WEIGHTS[pivot]);
      qFull.setFromUnitVectors(vCur, vTgt);
      qStep.slerpQuaternions(IDENTITY_Q, qFull, alpha);

      curWorld.set(jWorldQ[0], jWorldQ[1], jWorldQ[2], jWorldQ[3]).normalize();
      const newWorld = qStep.clone().multiply(curWorld).normalize();

      if (rest.parent && fk.worldQuat[rest.parent]) {
        const pw = fk.worldQuat[rest.parent]!;
        parentWorld.set(pw[0], pw[1], pw[2], pw[3]).normalize();
      } else {
        parentWorld.identity();
      }
      restQ.set(rest.restQuat[0], rest.restQuat[1], rest.restQuat[2], rest.restQuat[3]).normalize();

      let poseQ = toLocalPose(newWorld, parentWorld, restQ);
      if (clampBone) {
        poseQ = normalizeQuat(clampBone(pivot, poseQ));
      }
      out[pivot] = poseQ;
    }
  }

  return out;
}

/**
 * Ensures neither feet (`footSoleOffset`) nor toes (`0.015m`) sink below `y = 0` by lifting
 * `rootOffset[1]` when needed, then re-solves any active pins at or above `rig.footSoleOffset`.
 */
export function enforceGroundContact(params: {
  rig: IkRigData;
  pose: Partial<Record<HumanBone, Quat>>;
  rootOffset: Vec3;
  pins?: ActivePin[];
  clampBone?: ClampBoneFn;
}): { pose: Partial<Record<HumanBone, Quat>>; rootOffset: Vec3 } {
  const { rig, pose, rootOffset, pins, clampBone } = params;
  let nextPose: Partial<Record<HumanBone, Quat>> = { ...pose };
  let nextRootOffset: Vec3 = [rootOffset[0], rootOffset[1], rootOffset[2]];

  for (let iter = 0; iter < 3; iter++) {
    const fk = evaluateRigFk(rig, nextPose, nextRootOffset);
    let minY = Infinity;

    for (const foot of ['leftFoot', 'rightFoot'] as const) {
      const pos = fk.worldPos[foot];
      if (pos) {
        minY = Math.min(minY, pos[1] - rig.footSoleOffset);
      }
    }
    for (const toe of ['leftToes', 'rightToes'] as const) {
      const pos = fk.worldPos[toe];
      if (pos) {
        minY = Math.min(minY, pos[1] - TOE_SOLE_OFFSET);
      }
    }

    if (!Number.isFinite(minY) || minY >= -1e-4) {
      break;
    }

    nextRootOffset = [nextRootOffset[0], nextRootOffset[1] - minY, nextRootOffset[2]];
    if (pins && pins.length > 0) {
      for (const pin of pins) {
        if (pin.position[1] >= rig.footSoleOffset - 0.01) {
          const isFoot = pin.effector === 'leftFoot' || pin.effector === 'rightFoot';
          const targetPos: Vec3 = isFoot
            ? [pin.position[0], Math.max(rig.footSoleOffset, pin.position[1]), pin.position[2]]
            : pin.position;
          nextPose = solveTwoBoneIk({
            rig,
            pose: nextPose,
            rootOffset: nextRootOffset,
            limb: EFFECTOR_TO_LIMB[pin.effector],
            targetPos,
            polePos: pin.polePos,
            preserveEndWorldQuat: pin.rotation,
            clampBone,
          });
        }
      }
    }
  }

  // Final safety pass: if re-solving pins still left a foot or toe below y = 0, lift rootOffset
  // so nothing ever clips through the floor.
  const finalFk = evaluateRigFk(rig, nextPose, nextRootOffset);
  let finalMinY = Infinity;
  for (const foot of ['leftFoot', 'rightFoot'] as const) {
    const pos = finalFk.worldPos[foot];
    if (pos) finalMinY = Math.min(finalMinY, pos[1] - rig.footSoleOffset);
  }
  for (const toe of ['leftToes', 'rightToes'] as const) {
    const pos = finalFk.worldPos[toe];
    if (pos) finalMinY = Math.min(finalMinY, pos[1] - TOE_SOLE_OFFSET);
  }
  if (Number.isFinite(finalMinY) && finalMinY < -1e-4) {
    nextRootOffset = [nextRootOffset[0], nextRootOffset[1] - finalMinY, nextRootOffset[2]];
  }

  return { pose: nextPose, rootOffset: nextRootOffset };
}

/**
 * Moves hips to `newRootOffset`, re-solves all active pins via `solveTwoBoneIk`, and optionally
 * enforces floor contact (`groundContact`) while keeping pinned effectors planted.
 */
export function solveHipsWithPins(params: {
  rig: IkRigData;
  pose: Partial<Record<HumanBone, Quat>>;
  rootOffset: Vec3;
  newRootOffset: Vec3;
  pins: ActivePin[];
  groundContact?: boolean;
  clampBone?: ClampBoneFn;
}): { pose: Partial<Record<HumanBone, Quat>>; rootOffset: Vec3 } {
  const { rig, pose, newRootOffset, pins, groundContact = false, clampBone } = params;
  let nextPose: Partial<Record<HumanBone, Quat>> = { ...pose };
  let nextRootOffset: Vec3 = [newRootOffset[0], newRootOffset[1], newRootOffset[2]];

  if (groundContact) {
    let minFootPinY = Infinity;
    for (const pin of pins) {
      if (pin.effector === 'leftFoot' || pin.effector === 'rightFoot') {
        if (pin.position[1] < minFootPinY) minFootPinY = pin.position[1];
      }
    }
    if (Number.isFinite(minFootPinY)) {
      const hipsRestY = rig.bones.hips?.restPosition[1] ?? 0;
      const minRootOffsetY = minFootPinY + 0.08 - hipsRestY;
      if (nextRootOffset[1] < minRootOffsetY) {
        nextRootOffset[1] = minRootOffsetY;
      }
    }
  }

  for (const pin of pins) {
    nextPose = solveTwoBoneIk({
      rig,
      pose: nextPose,
      rootOffset: nextRootOffset,
      limb: EFFECTOR_TO_LIMB[pin.effector],
      targetPos: pin.position,
      polePos: pin.polePos,
      preserveEndWorldQuat: pin.rotation,
      clampBone,
    });
  }

  if (groundContact) {
    const beforeLiftY = nextRootOffset[1];
    const grounded = enforceGroundContact({
      rig,
      pose: nextPose,
      rootOffset: nextRootOffset,
      pins,
      clampBone,
    });
    nextPose = grounded.pose;
    nextRootOffset = grounded.rootOffset;

    // Re-solve hand pins that might sit below footSoleOffset if the hips lifted.
    if (nextRootOffset[1] !== beforeLiftY) {
      for (const pin of pins) {
        if (
          (pin.effector === 'leftHand' || pin.effector === 'rightHand') &&
          pin.position[1] < rig.footSoleOffset
        ) {
          nextPose = solveTwoBoneIk({
            rig,
            pose: nextPose,
            rootOffset: nextRootOffset,
            limb: EFFECTOR_TO_LIMB[pin.effector],
            targetPos: pin.position,
            polePos: pin.polePos,
            preserveEndWorldQuat: pin.rotation,
            clampBone,
          });
        }
      }
    }
  }

  return { pose: nextPose, rootOffset: nextRootOffset };
}
