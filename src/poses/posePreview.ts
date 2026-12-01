import * as THREE from 'three';
import type { Quat, Vec3 } from '../doc/types';
import { HUMAN_BONES, HUMAN_PARENT, type HumanBone } from '../rig/humanBones';

interface RestNode {
  pos: Vec3;
  quat: Quat;
}

/**
 * Compact rest-pose hierarchy extracted from `public/models/mannequin.glb`
 * in character-root space (meters, Y-up, +Z forward, +X character left).
 */
const MANNEQUIN_REST: Record<HumanBone, RestNode> = {
  hips: { pos: [0, 0.87374, 0.0132], quat: [-0.22409, 0, 0, 0.97457] },
  spine: { pos: [0, 0.08868, 0], quat: [0.33379, 0, 0, 0.94265] },
  chest: { pos: [0, 0.06803, 0], quat: [-0.10259, 0, 0, 0.99472] },
  upperChest: { pos: [0, 0.07507, 0], quat: [-0.04731, 0, 0, 0.99888] },
  neck: { pos: [0, 0.31712, 0.03627], quat: [0.21921, 0, 0, 0.97568] },
  head: { pos: [0, 0.10821, 0], quat: [-0.20712, 0, 0, 0.97832] },
  leftShoulder: { pos: [0.02274, 0.24496, 0.04764], quat: [-0.00713, 0.01123, -0.75844, 0.6516] },
  rightShoulder: { pos: [-0.02274, 0.24496, 0.04764], quat: [-0.00713, -0.01123, 0.75844, 0.6516] },
  leftUpperArm: { pos: [0, 0.14906, 0], quat: [-0.00995, 0.01262, -0.33771, 0.94111] },
  rightUpperArm: { pos: [0, 0.14906, 0], quat: [-0.00995, -0.01262, 0.33771, 0.94111] },
  leftLowerArm: { pos: [0, 0.24215, 0], quat: [0.36667, 0.00118, 0.00264, 0.93035] },
  rightLowerArm: { pos: [0, 0.24215, 0], quat: [0.36667, -0.00118, -0.00264, 0.93035] },
  leftHand: { pos: [0, 0.23861, 0], quat: [0.1096, 0.41768, -0.01298, 0.90187] },
  rightHand: { pos: [0, 0.23861, 0], quat: [0.1096, -0.41768, 0.01298, 0.90187] },
  leftUpperLeg: { pos: [0.10138, -0.00366, -0.01097], quat: [-0.95811, -0.09164, 0.21397, 0.16684] },
  rightUpperLeg: { pos: [-0.10138, -0.00366, -0.01097], quat: [-0.95811, 0.09164, -0.21397, 0.16684] },
  leftLowerLeg: { pos: [0, 0.39444, 0], quat: [0.05886, 0.2319, -0.00828, 0.97092] },
  rightLowerLeg: { pos: [0, 0.39444, 0], quat: [0.05886, -0.2319, 0.00828, 0.97092] },
  leftFoot: { pos: [0, 0.4076, 0], quat: [-0.53518, 0, 0, 0.84474] },
  rightFoot: { pos: [0, 0.4076, 0], quat: [-0.53518, 0, 0, 0.84474] },
  leftToes: { pos: [0, 0.1315, 0], quat: [-0.26201, 0.01727, 0.02633, 0.96455] },
  rightToes: { pos: [0, 0.1315, 0], quat: [-0.26201, -0.01727, -0.02633, 0.96455] },
  leftThumbMetacarpal: { pos: [-0.01441, 0.03948, 0.01467], quat: [0.27468, 0.72652, 0.44041, 0.45028] },
  rightThumbMetacarpal: { pos: [0.01441, 0.03948, 0.01467], quat: [0.27468, -0.72652, -0.44041, 0.45028] },
  leftThumbProximal: { pos: [0, 0.03086, 0], quat: [0.06837, -0.01764, -0.18438, 0.98031] },
  rightThumbProximal: { pos: [0, 0.03086, 0], quat: [0.06837, 0.01764, 0.18438, 0.98031] },
  leftThumbDistal: { pos: [0, 0.03621, 0], quat: [0.14298, -0.00477, -0.03299, 0.98916] },
  rightThumbDistal: { pos: [0, 0.03621, 0], quat: [0.14298, 0.00477, 0.03299, 0.98916] },
  leftIndexProximal: { pos: [-0.01277, 0.10523, 0.0093], quat: [0.11244, 0.47275, -0.0034, 0.87399] },
  rightIndexProximal: { pos: [0.01277, 0.10523, 0.0093], quat: [0.11244, -0.47275, 0.0034, 0.87399] },
  leftIndexIntermediate: { pos: [0, 0.02583, 0], quat: [0.10877, 0.00286, 0.00613, 0.99404] },
  rightIndexIntermediate: { pos: [0, 0.02583, 0], quat: [0.10877, -0.00286, -0.00613, 0.99404] },
  leftIndexDistal: { pos: [0, 0.02308, 0], quat: [0.0631, 0.00009, 0.01872, 0.99783] },
  rightIndexDistal: { pos: [0, 0.02308, 0], quat: [0.0631, -0.00009, -0.01872, 0.99783] },
  leftMiddleProximal: { pos: [0.00327, 0.10152, -0.01143], quat: [0.10179, 0.40581, -0.1529, 0.89531] },
  rightMiddleProximal: { pos: [-0.00327, 0.10152, -0.01143], quat: [0.10179, -0.40581, 0.1529, 0.89531] },
  leftMiddleIntermediate: { pos: [0, 0.03383, 0], quat: [0.04646, 0.00142, 0.03657, 0.99825] },
  rightMiddleIntermediate: { pos: [0, 0.03383, 0], quat: [0.04646, -0.00142, -0.03657, 0.99825] },
  leftMiddleDistal: { pos: [0, 0.02762, 0], quat: [0.06828, 0.00001, -0.00591, 0.99765] },
  rightMiddleDistal: { pos: [0, 0.02762, 0], quat: [0.06828, -0.00001, 0.00591, 0.99765] },
  leftRingProximal: { pos: [0.01717, 0.09392, -0.02394], quat: [0.05611, 0.38273, -0.23127, 0.89269] },
  rightRingProximal: { pos: [-0.01717, 0.09392, -0.02394], quat: [0.05611, -0.38273, 0.23127, 0.89269] },
  leftRingIntermediate: { pos: [0, 0.02971, 0], quat: [0.05918, 0.00105, 0.04307, 0.99732] },
  rightRingIntermediate: { pos: [0, 0.02971, 0], quat: [0.05918, -0.00105, -0.04307, 0.99732] },
  leftRingDistal: { pos: [0, 0.0248, 0], quat: [0.06014, -0.00006, -0.02458, 0.99789] },
  rightRingDistal: { pos: [0, 0.0248, 0], quat: [0.06014, 0.00006, 0.02458, 0.99789] },
  leftLittleProximal: { pos: [0.03374, 0.08298, -0.03153], quat: [0.05074, 0.2861, -0.30446, 0.90713] },
  rightLittleProximal: { pos: [-0.03374, 0.08298, -0.03153], quat: [0.05074, -0.2861, 0.30446, 0.90713] },
  leftLittleIntermediate: { pos: [0, 0.0213, 0], quat: [0.08104, 0.001, 0.02486, 0.9964] },
  rightLittleIntermediate: { pos: [0, 0.0213, 0], quat: [0.08104, -0.001, -0.02486, 0.9964] },
  leftLittleDistal: { pos: [0, 0.01561, 0], quat: [-0.00892, 0.00001, -0.01128, 0.9999] },
  rightLittleDistal: { pos: [0, 0.01561, 0], quat: [-0.00892, -0.00001, 0.01128, 0.9999] },
};

const SVG_W = 120;
const SVG_H = 140;
const PAD = 12;

const _v = new THREE.Vector3();
const _qr = new THREE.Quaternion();
const _ql = new THREE.Quaternion();

export interface PreviewFkResult {
  positions: Record<HumanBone, THREE.Vector3>;
  quats: Record<HumanBone, THREE.Quaternion>;
}

/** Evaluates character-root-space FK positions & orientations against the mannequin rest skeleton. */
export function evaluateMannequinFk(
  pose: Partial<Record<HumanBone, Quat>>,
  rootOffset: Vec3 = [0, 0, 0],
): PreviewFkResult {
  const positions = {} as Record<HumanBone, THREE.Vector3>;
  const quats = {} as Record<HumanBone, THREE.Quaternion>;

  for (const bone of HUMAN_BONES) {
    const rest = MANNEQUIN_REST[bone];
    const parent = HUMAN_PARENT[bone];
    const p = new THREE.Vector3(rest.pos[0], rest.pos[1], rest.pos[2]);
    _qr.set(rest.quat[0], rest.quat[1], rest.quat[2], rest.quat[3]).normalize();
    const pq = pose[bone];
    if (pq) {
      _ql.set(pq[0], pq[1], pq[2], pq[3]);
      if (Number.isFinite(_ql.lengthSq()) && _ql.lengthSq() > 1e-12) {
        _ql.normalize();
        _qr.multiply(_ql);
      }
    }

    if (parent !== null) {
      const pp = positions[parent];
      const pqWorld = quats[parent];
      p.applyQuaternion(pqWorld).add(pp);
      const wq = pqWorld.clone().multiply(_qr).normalize();
      positions[bone] = p;
      quats[bone] = wq;
    } else {
      const ox = Number.isFinite(rootOffset[0]) ? rootOffset[0] : 0;
      const oy = Number.isFinite(rootOffset[1]) ? rootOffset[1] : 0;
      const oz = Number.isFinite(rootOffset[2]) ? rootOffset[2] : 0;
      p.set(p.x + ox, p.y + oy, p.z + oz);
      positions[bone] = p;
      quats[bone] = _qr.clone().normalize();
    }
  }

  return { positions, quats };
}

function tipAlongLocalY(
  origin: THREE.Vector3,
  worldQ: THREE.Quaternion,
  dist: number,
): THREE.Vector3 {
  return _v.set(0, dist, 0).applyQuaternion(worldQ).add(origin).clone();
}

interface CapsuleSeg {
  a: THREE.Vector3;
  b: THREE.Vector3;
  rA: number;
  rB: number;
  shade: number; // 0 = darker shadow, 1 = lighter clay
}

function f2(n: number): string {
  return (Number.isFinite(n) ? n : 0).toFixed(2);
}

/**
 * Generates an SVG path for a tapered capsule from `(ax, ay, ra)` to `(bx, by, rb)`
 * in 2D screen space, using the exact outer tangents + circular caps.
 */
function capsulePath(
  ax: number,
  ay: number,
  ra: number,
  bx: number,
  by: number,
  rb: number,
): string {
  const dx = bx - ax;
  const dy = by - ay;
  const dist = Math.hypot(dx, dy);

  if (dist <= Math.abs(ra - rb) + 0.05) {
    const cx = dist < 1e-4 ? ax : ra >= rb ? ax : bx;
    const cy = dist < 1e-4 ? ay : ra >= rb ? ay : by;
    const r = Math.max(ra, rb, 0.5);
    return `M${f2(cx - r)},${f2(cy)}A${f2(r)},${f2(r)} 0 1,0 ${f2(cx + r)},${f2(cy)}A${f2(r)},${f2(r)} 0 1,0 ${f2(cx - r)},${f2(cy)}Z`;
  }

  const ux = dx / dist;
  const uy = dy / dist;
  const cosAlpha = Math.max(-0.999, Math.min(0.999, (ra - rb) / dist));
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

  // Normal directions for the two outer tangents
  const n1x = ux * cosAlpha - uy * sinAlpha;
  const n1y = uy * cosAlpha + ux * sinAlpha;
  const n2x = ux * cosAlpha + uy * sinAlpha;
  const n2y = uy * cosAlpha - ux * sinAlpha;

  const p1x = ax + ra * n1x;
  const p1y = ay + ra * n1y;
  const p2x = bx + rb * n1x;
  const p2y = by + rb * n1y;
  const p3x = bx + rb * n2x;
  const p3y = by + rb * n2y;
  const p4x = ax + ra * n2x;
  const p4y = ay + ra * n2y;

  const largeA = cosAlpha < 0 ? 1 : 0;
  const largeB = cosAlpha > 0 ? 1 : 0;

  return (
    `M${f2(p1x)},${f2(p1y)}` +
    `L${f2(p2x)},${f2(p2y)}` +
    `A${f2(rb)},${f2(rb)} 0 ${largeB},0 ${f2(p3x)},${f2(p3y)}` +
    `L${f2(p4x)},${f2(p4y)}` +
    `A${f2(ra)},${f2(ra)} 0 ${largeA},0 ${f2(p1x)},${f2(p1y)}Z`
  );
}

function shadeToColor(shade: number, depthNorm: number): string {
  // Blend between shadow clay (#8c8780) and highlight clay (#d3cec6)
  const t = Math.max(0, Math.min(1, 0.25 + 0.5 * shade + 0.25 * depthNorm));
  const r = Math.round(140 + (212 - 140) * t);
  const g = Math.round(135 + (207 - 135) * t);
  const b = Math.round(128 + (199 - 128) * t);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

function renderHandThumbnailSvg(pose: Partial<Record<HumanBone, Quat>>): string {
  // Evaluate canonical left hand anchored at origin with palm facing slightly 3/4 toward viewer.
  const fk = evaluateMannequinFk(pose, [0, 0, 0]);
  const handPos = fk.positions.leftHand;
  const handQ = fk.quats.leftHand;

  // Build an orthonormal hand-local view basis:
  // In mannequin.glb, leftHand local +Y points along fingers, +Z points into palm (-X world), +X toward pinky/ulnar.
  // Transform every joint into hand-local coordinates, then tilt 22 deg yaw & 10 deg pitch.
  const invHandQ = handQ.clone().invert();
  const viewQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.14, 0.36, 0, 'XYZ'));

  const toView = (worldP: THREE.Vector3): THREE.Vector3 => {
    const local = worldP.clone().sub(handPos).applyQuaternion(invHandQ);
    // In hand-local: +Y = fingers up, +Z = out of palm toward viewer, -X = thumb side (left on screen!).
    return local.applyQuaternion(viewQ);
  };

  const segments: CapsuleSeg[] = [];
  const palmCenter = new THREE.Vector3(0, 0.042, 0).applyQuaternion(viewQ);
  const wristBase = new THREE.Vector3(0, 0.0, 0).applyQuaternion(viewQ);

  // Palm block (wrist -> knuckles)
  segments.push({ a: wristBase, b: palmCenter, rA: 0.025, rB: 0.036, shade: 0.55 });
  segments.push({
    a: toView(fk.positions.leftIndexProximal),
    b: toView(fk.positions.leftLittleProximal),
    rA: 0.015,
    rB: 0.013,
    shade: 0.45,
  });
  segments.push({
    a: wristBase,
    b: toView(fk.positions.leftThumbMetacarpal),
    rA: 0.017,
    rB: 0.014,
    shade: 0.52,
  });

  const fingers: Array<{ bones: [HumanBone, HumanBone, HumanBone]; tipLen: number; r: [number, number, number, number] }> = [
    {
      bones: ['leftThumbMetacarpal', 'leftThumbProximal', 'leftThumbDistal'],
      tipLen: 0.024,
      r: [0.0135, 0.0115, 0.01, 0.0085],
    },
    {
      bones: ['leftIndexProximal', 'leftIndexIntermediate', 'leftIndexDistal'],
      tipLen: 0.02,
      r: [0.0105, 0.0095, 0.0085, 0.0072],
    },
    {
      bones: ['leftMiddleProximal', 'leftMiddleIntermediate', 'leftMiddleDistal'],
      tipLen: 0.022,
      r: [0.011, 0.0098, 0.0088, 0.0074],
    },
    {
      bones: ['leftRingProximal', 'leftRingIntermediate', 'leftRingDistal'],
      tipLen: 0.02,
      r: [0.0102, 0.0092, 0.0082, 0.0068],
    },
    {
      bones: ['leftLittleProximal', 'leftLittleIntermediate', 'leftLittleDistal'],
      tipLen: 0.017,
      r: [0.009, 0.008, 0.0072, 0.006],
    },
  ];

  for (const f of fingers) {
    const p0 = toView(fk.positions[f.bones[0]]);
    const p1 = toView(fk.positions[f.bones[1]]);
    const p2 = toView(fk.positions[f.bones[2]]);
    const tipWorld = tipAlongLocalY(fk.positions[f.bones[2]], fk.quats[f.bones[2]], f.tipLen);
    const p3 = toView(tipWorld);

    segments.push({ a: palmCenter, b: p0, rA: 0.018, rB: f.r[0], shade: 0.42 });
    segments.push({ a: p0, b: p1, rA: f.r[0], rB: f.r[1], shade: 0.72 });
    segments.push({ a: p1, b: p2, rA: f.r[1], rB: f.r[2], shade: 0.8 });
    segments.push({ a: p2, b: p3, rA: f.r[2], rB: f.r[3], shade: 0.88 });
  }

  return projectAndBuildSvg(segments, null);
}

function renderBodyThumbnailSvg(
  pose: Partial<Record<HumanBone, Quat>>,
  rootOffset: Vec3,
): string {
  const fk = evaluateMannequinFk(pose, rootOffset);
  const p = fk.positions;
  const q = fk.quats;

  // 3/4 front-right-slightly-above orthographic camera
  const camQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.18, -0.44, 0, 'XYZ'));
  const toCam = (v: THREE.Vector3): THREE.Vector3 => v.clone().applyQuaternion(camQ);

  const headTop = tipAlongLocalY(p.head, q.head, 0.145);
  const leftHandTip = tipAlongLocalY(p.leftHand, q.leftHand, 0.13);
  const rightHandTip = tipAlongLocalY(p.rightHand, q.rightHand, 0.13);
  const leftToeTip = tipAlongLocalY(p.leftToes, q.leftToes, 0.055);
  const rightToeTip = tipAlongLocalY(p.rightToes, q.rightToes, 0.055);

  const segments: CapsuleSeg[] = [
    // Torso & head
    { a: toCam(p.hips), b: toCam(p.spine), rA: 0.105, rB: 0.092, shade: 0.65 },
    { a: toCam(p.spine), b: toCam(p.upperChest), rA: 0.095, rB: 0.118, shade: 0.75 },
    { a: toCam(p.upperChest), b: toCam(p.neck), rA: 0.078, rB: 0.044, shade: 0.6 },
    { a: toCam(p.neck), b: toCam(p.head), rA: 0.042, rB: 0.046, shade: 0.65 },
    { a: toCam(p.head), b: toCam(headTop), rA: 0.088, rB: 0.084, shade: 0.92 },

    // Left arm
    { a: toCam(p.upperChest), b: toCam(p.leftUpperArm), rA: 0.058, rB: 0.052, shade: 0.62 },
    { a: toCam(p.leftUpperArm), b: toCam(p.leftLowerArm), rA: 0.048, rB: 0.038, shade: 0.72 },
    { a: toCam(p.leftLowerArm), b: toCam(p.leftHand), rA: 0.036, rB: 0.025, shade: 0.78 },
    { a: toCam(p.leftHand), b: toCam(leftHandTip), rA: 0.026, rB: 0.018, shade: 0.85 },

    // Right arm
    { a: toCam(p.upperChest), b: toCam(p.rightUpperArm), rA: 0.058, rB: 0.052, shade: 0.62 },
    { a: toCam(p.rightUpperArm), b: toCam(p.rightLowerArm), rA: 0.048, rB: 0.038, shade: 0.72 },
    { a: toCam(p.rightLowerArm), b: toCam(p.rightHand), rA: 0.036, rB: 0.025, shade: 0.78 },
    { a: toCam(p.rightHand), b: toCam(rightHandTip), rA: 0.026, rB: 0.018, shade: 0.85 },

    // Left leg
    { a: toCam(p.hips), b: toCam(p.leftUpperLeg), rA: 0.075, rB: 0.068, shade: 0.55 },
    { a: toCam(p.leftUpperLeg), b: toCam(p.leftLowerLeg), rA: 0.068, rB: 0.047, shade: 0.68 },
    { a: toCam(p.leftLowerLeg), b: toCam(p.leftFoot), rA: 0.045, rB: 0.031, shade: 0.64 },
    { a: toCam(p.leftFoot), b: toCam(leftToeTip), rA: 0.033, rB: 0.021, shade: 0.72 },

    // Right leg
    { a: toCam(p.hips), b: toCam(p.rightUpperLeg), rA: 0.075, rB: 0.068, shade: 0.55 },
    { a: toCam(p.rightUpperLeg), b: toCam(p.rightLowerLeg), rA: 0.068, rB: 0.047, shade: 0.68 },
    { a: toCam(p.rightLowerLeg), b: toCam(p.rightFoot), rA: 0.045, rB: 0.031, shade: 0.64 },
    { a: toCam(p.rightFoot), b: toCam(rightToeTip), rA: 0.033, rB: 0.021, shade: 0.72 },
  ];

  // Floor shadow projected at y = 0 directly beneath hips XZ
  const floorAnchor = toCam(new THREE.Vector3(p.hips.x, 0, p.hips.z));
  return projectAndBuildSvg(segments, floorAnchor);
}

function projectAndBuildSvg(
  segments: CapsuleSeg[],
  floorAnchor: THREE.Vector3 | null,
): string {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const s of segments) {
    minX = Math.min(minX, s.a.x - s.rA, s.b.x - s.rB);
    maxX = Math.max(maxX, s.a.x + s.rA, s.b.x + s.rB);
    minY = Math.min(minY, s.a.y - s.rA, s.b.y - s.rB);
    maxY = Math.max(maxY, s.a.y + s.rA, s.b.y + s.rB);
    const midZ = (s.a.z + s.b.z) * 0.5;
    minZ = Math.min(minZ, midZ);
    maxZ = Math.max(maxZ, midZ);
  }

  if (floorAnchor) {
    minY = Math.min(minY, floorAnchor.y - 0.04);
    maxY = Math.max(maxY, floorAnchor.y + 0.04);
  }

  const spanX = Math.max(1e-4, maxX - minX);
  const spanY = Math.max(1e-4, maxY - minY);
  const availW = SVG_W - PAD * 2;
  const availH = SVG_H - PAD * 2;
  const scale = Math.min(availW / spanX, availH / spanY);

  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;

  const sx = (wx: number): number => SVG_W * 0.5 + (wx - cx) * scale;
  const sy = (wy: number): number => SVG_H * 0.5 - (wy - cy) * scale;

  const sorted = segments
    .map((s) => ({
      seg: s,
      depth: (s.a.z + s.b.z) * 0.5,
    }))
    .sort((u, v) => u.depth - v.depth);

  const zSpan = Math.max(1e-4, maxZ - minZ);

  let paths = '';
  if (floorAnchor) {
    const fx = sx(floorAnchor.x);
    const fy = sy(floorAnchor.y);
    const rx = Math.max(14, Math.min(40, 0.28 * scale));
    const ry = Math.max(4, rx * 0.26);
    paths += `<ellipse cx="${f2(fx)}" cy="${f2(fy)}" rx="${f2(rx)}" ry="${f2(ry)}" fill="#111216" opacity="0.65"/>`;
  }

  for (const item of sorted) {
    const { a, b, rA, rB, shade } = item.seg;
    const depthNorm = (item.depth - minZ) / zSpan;
    const fill = shadeToColor(shade, depthNorm);
    const d = capsulePath(
      sx(a.x),
      sy(a.y),
      Math.max(0.8, rA * scale),
      sx(b.x),
      sy(b.y),
      Math.max(0.8, rB * scale),
    );
    paths += `<path d="${d}" fill="${fill}" stroke="#18191d" stroke-width="0.7" stroke-linejoin="round"/>`;
  }

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SVG_W} ${SVG_H}" width="${SVG_W}" height="${SVG_H}">` +
    `<rect width="${SVG_W}" height="${SVG_H}" rx="10" fill="#1e1f23"/>` +
    paths +
    `</svg>`
  );
}

/**
 * Renders a compact, zero-WebGL 2D clay-capsule silhouette SVG for any body or hand pose.
 */
export function renderPoseThumbnailSvg(
  pose: Partial<Record<HumanBone, Quat>>,
  rootOffset: Vec3 = [0, 0, 0],
  handOnly = false,
): string {
  return handOnly ? renderHandThumbnailSvg(pose) : renderBodyThumbnailSvg(pose, rootOffset);
}

const THUMBNAIL_CACHE_MAX = 256;
const thumbnailUrlCache = new Map<string, string>();

/**
 * Returns a memoized `data:image/svg+xml` URL for a pose preset ID.
 */
export function getPoseThumbnailUrl(
  id: string,
  pose: Partial<Record<HumanBone, Quat>>,
  rootOffset: Vec3 = [0, 0, 0],
  handOnly = false,
): string {
  const cached = thumbnailUrlCache.get(id);
  if (cached) return cached;
  const svg = renderPoseThumbnailSvg(pose, rootOffset, handOnly);
  const url = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  if (thumbnailUrlCache.size >= THUMBNAIL_CACHE_MAX) {
    const oldest = thumbnailUrlCache.keys().next().value;
    if (oldest !== undefined) thumbnailUrlCache.delete(oldest);
  }
  thumbnailUrlCache.set(id, url);
  return url;
}
