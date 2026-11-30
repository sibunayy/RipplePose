import type { JointScreenPoint } from '../character/Mannequin';
import type { HitTarget } from '../input/gestureArbiter';
import type { HumanBone } from '../rig/humanBones';
import type { GizmoAxis } from './gizmoMath';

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

/** How far (px) the pointer is from the ring the gizmo reported and from the picked joint. */
export interface HitDistances {
  ringPx: number;
  jointPx: number;
}

/**
 * The one hit order for every pointer path (taps, drags, long-presses):
 *  1. the selected joint's own centre (it is the picked joint) → the free disc, beating the rings:
 *     edge-on axis rings draw straight through the joint, and the centre must stay grabbable
 *     (trackball drag, long-press for the joint menu);
 *  2. axis rings and the view ring beat other joints, unless the pointer is strictly nearer the
 *     joint's centre than the ring's line (`near`): with a hand selected, every finger joint lies
 *     within a few px of the hand's edge-on X ring, so without this no finger could be picked;
 *  3. a shown joint other than the selected one beats the free disc (a Pencil tap on a
 *     neighbouring joint inside the disc selects it rather than nudging the selected joint);
 *  4. then the disc; then nothing.
 * `gizmo` is what the gizmo reports under the pointer (null when there is no gizmo or the pointer
 * is outside it). `joint` must already be filtered to shown joints (pickJoint does that).
 */
export function resolveHit(
  gizmo: GizmoAxis | null,
  joint: HitTarget | null,
  selection: { objectId: string; bone: HumanBone } | null,
  near?: HitDistances,
): HitTarget | null {
  const isSelected =
    joint?.kind === 'joint' && !!selection && joint.objectId === selection.objectId && joint.bone === selection.bone;
  if (gizmo && isSelected) return { kind: 'gizmo', axis: 'free' };
  if (gizmo && gizmo !== 'free' && !(joint && near && near.jointPx < near.ringPx)) return { kind: 'gizmo', axis: gizmo };
  if (joint) return joint;
  return gizmo ? { kind: 'gizmo', axis: gizmo } : null;
}
