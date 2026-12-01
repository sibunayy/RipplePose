import type { AnimalJointScreenPoint } from '../character/AnimalFigure';
import type { JointScreenPoint } from '../character/Mannequin';
import type { HitTarget } from '../input/gestureArbiter';
import type { HumanBone } from '../rig/humanBones';
import type { IkLimb } from '../rig/ikSolver';
import type { GizmoAxis } from './gizmoMath';
import type { IkHandleEffector, IkHandleScreenPoint, PoleScreenPoint } from './ikDrag';

/** Screen-distance window (px) inside which the joint nearer the camera wins. */
export const TIE_PX = 4;
/**
 * A candidate this much (m) further from the camera than the nearest candidate under the pointer
 * is treated as hidden behind the body (e.g. the far shoulder seen from the side).
 */
export const OCCLUSION_DEPTH_M = 0.25;

const FINGER = /(Thumb|Index|Middle|Ring|Little)(Metacarpal|Proximal|Intermediate|Distal)$/;

/** The hand a finger bone belongs to, or null for any other bone. */
export function handOfFinger(bone: HumanBone): HumanBone | null {
  if (!FINGER.test(bone)) return null;
  return bone.startsWith('left') ? 'leftHand' : 'rightHand';
}

/**
 * Whether a joint gets a handle (and can be picked). Finger joints only show once their hand, or
 * one of that hand's fingers, is selected, so a whole hand isn't covered in tiny targets; toes are
 * always hidden in Phase 1.
 */
export function isJointShown(bone: HumanBone, selected: HumanBone | null): boolean {
  if (bone === 'leftToes' || bone === 'rightToes') return false;
  const hand = handOfFinger(bone);
  if (!hand) return true;
  if (!selected) return false;
  return selected === hand || handOfFinger(selected) === hand;
}

/**
 * Nearest shown joint within `radiusPx` of (x, y), in front of the camera. Candidates more than
 * OCCLUSION_DEPTH_M behind the nearest-to-camera candidate are dropped; among those left, any
 * within TIE_PX of the nearest on screen compete on depth (closer to the camera wins).
 */
export function pickJoint(
  points: readonly JointScreenPoint[],
  x: number,
  y: number,
  radiusPx: number,
  selected: HumanBone | null = null,
): HumanBone | null {
  const cands: { bone: HumanBone; d: number; depth: number }[] = [];
  let minDepth = Infinity;
  for (const p of points) {
    if (!(p.depth > 0) || !isJointShown(p.bone, selected)) continue;
    const d = Math.hypot(p.x - x, p.y - y);
    if (!(d <= radiusPx)) continue;
    cands.push({ bone: p.bone, d, depth: p.depth });
    minDepth = Math.min(minDepth, p.depth);
  }
  const front = cands.filter((c) => c.depth - minDepth <= OCCLUSION_DEPTH_M);
  if (front.length === 0) return null;
  const nearestD = Math.min(...front.map((c) => c.d));
  let best: (typeof front)[number] | null = null;
  for (const c of front) {
    if (c.d - nearestD > TIE_PX) continue;
    if (!best || c.depth < best.depth || (c.depth === best.depth && c.d < best.d)) best = c;
  }
  return best?.bone ?? null;
}

/**
 * Nearest animal joint within `radiusPx` of (x, y), in front of the camera, using the same
 * occlusion and depth-tie rules as `pickJoint`.
 */
export function pickAnimalJoint(
  points: readonly AnimalJointScreenPoint[],
  x: number,
  y: number,
  radiusPx: number,
): string | null {
  const cands: { bone: string; d: number; depth: number }[] = [];
  let minDepth = Infinity;
  for (const p of points) {
    if (!(p.depth > 0)) continue;
    const d = Math.hypot(p.x - x, p.y - y);
    if (!(d <= radiusPx)) continue;
    cands.push({ bone: p.bone, d, depth: p.depth });
    minDepth = Math.min(minDepth, p.depth);
  }
  const front = cands.filter((c) => c.depth - minDepth <= OCCLUSION_DEPTH_M);
  if (front.length === 0) return null;
  const nearestD = Math.min(...front.map((c) => c.d));
  let best: (typeof front)[number] | null = null;
  for (const c of front) {
    if (c.d - nearestD > TIE_PX) continue;
    if (!best || c.depth < best.depth || (c.depth === best.depth && c.d < best.d)) best = c;
  }
  return best?.bone ?? null;
}

/** Nearest visible IK effector within `radiusPx` of (x, y), using the same tie/occlusion rules as `pickJoint`. */
export function pickIkHandle(
  points: readonly IkHandleScreenPoint[],
  x: number,
  y: number,
  radiusPx: number,
): { effector: IkHandleEffector; d: number } | null {
  const cands: { effector: IkHandleEffector; d: number; depth: number }[] = [];
  let minDepth = Infinity;
  for (const p of points) {
    if (!(p.depth > 0)) continue;
    const d = Math.hypot(p.x - x, p.y - y);
    if (!(d <= radiusPx)) continue;
    cands.push({ effector: p.effector, d, depth: p.depth });
    minDepth = Math.min(minDepth, p.depth);
  }
  const front = cands.filter((c) => c.depth - minDepth <= OCCLUSION_DEPTH_M);
  if (front.length === 0) return null;
  const nearestD = Math.min(...front.map((c) => c.d));
  let best: (typeof front)[number] | null = null;
  for (const c of front) {
    if (c.d - nearestD > TIE_PX) continue;
    if (!best || c.depth < best.depth || (c.depth === best.depth && c.d < best.d)) best = c;
  }
  return best ? { effector: best.effector, d: best.d } : null;
}

/** Active pole handle hit test within `radiusPx` of (x, y). */
export function pickPoleHandle(
  pole: PoleScreenPoint | null,
  x: number,
  y: number,
  radiusPx: number,
): { limb: IkLimb; d: number } | null {
  if (!pole || !(pole.depth > 0)) return null;
  const d = Math.hypot(pole.x - x, pole.y - y);
  return d <= radiusPx ? { limb: pole.limb, d } : null;
}

/** How far (px) the pointer is from the ring the gizmo reported and from the picked joint. */
export interface HitDistances {
  ringPx: number;
  jointPx: number;
}

export interface IkHitInfo {
  handle: Extract<HitTarget, { kind: 'ikHandle' }> | null;
  handlePx?: number;
  pole: Extract<HitTarget, { kind: 'poleHandle' }> | null;
  polePx?: number;
}

/**
 * The one hit order for every pointer path (taps, drags, long-presses):
 *  1. the selected joint's own centre (it is the picked joint) → the free disc (or selected IK handle in IK mode),
 *     beating the rings: edge-on axis rings draw straight through the joint, and the centre must stay grabbable;
 *  2. axis rings and the view ring beat other joints/handles, unless the pointer is strictly nearer the
 *     joint's/handle's centre than the ring's line (`near`);
 *  3. in IK mode, active pole handle and IK effector handles (with closer non-effector joints like fingers winning
 *     when nearer the pointer);
 *  4. a shown joint other than the selected one beats the free disc;
 *  5. then the disc; then nothing.
 */
export function resolveHit(
  gizmo: GizmoAxis | null,
  joint: HitTarget | null,
  selection: { objectId: string; bone: string } | null,
  near?: HitDistances,
  ik?: IkHitInfo,
  objectHit?: Extract<HitTarget, { kind: 'object' }> | null,
): HitTarget | null {
  const isJointLike = joint?.kind === 'joint' || joint?.kind === 'animalJoint';
  const isSelected =
    isJointLike && !!selection && joint.objectId === selection.objectId && joint.bone === selection.bone;

  if (ik && (ik.handle || ik.pole)) {
    const ringPx = near?.ringPx ?? Infinity;
    const jointPx = near?.jointPx ?? Infinity;
    const isSelectedIk =
      !!ik.handle && !!selection && ik.handle.objectId === selection.objectId && ik.handle.effector === selection.bone;
    const jointBeatsIk =
      !!joint &&
      joint.kind === 'joint' &&
      (!ik.handle || (joint.bone !== ik.handle.effector && jointPx < (ik.handlePx ?? Infinity)));

    if (ik.pole) {
      const polePx = ik.polePx ?? Infinity;
      if (gizmo && gizmo !== 'free' && polePx >= ringPx) {
        if (joint && !isSelected && jointPx < ringPx) return joint;
        return { kind: 'gizmo', axis: gizmo };
      }
      if (isJointLike && !isSelected && jointPx < polePx && (!ik.handle || joint.bone !== ik.handle.effector)) {
        return joint;
      }
      return ik.pole;
    }

    if (ik.handle) {
      const handlePx = ik.handlePx ?? Infinity;
      if (isSelectedIk) {
        if (jointBeatsIk && (!gizmo || gizmo === 'free' || jointPx < ringPx)) return joint;
        return ik.handle;
      }
      if (gizmo && gizmo !== 'free' && handlePx >= ringPx) {
        if (joint && !isSelected && jointPx < ringPx) return joint;
        return { kind: 'gizmo', axis: gizmo };
      }
      if (jointBeatsIk) return joint;
      return ik.handle;
    }
  }

  if (gizmo && isSelected) return { kind: 'gizmo', axis: 'free' };
  if (gizmo && gizmo !== 'free' && !(joint && near && near.jointPx < near.ringPx)) return { kind: 'gizmo', axis: gizmo };
  if (joint) return joint;
  if (gizmo) return { kind: 'gizmo', axis: gizmo };
  return objectHit ?? null;
}
