/**
 * Touch-first gesture arbiter. Pure: no DOM, no three. Feed it pointer samples (with an
 * explicit timestamp `t` in ms) and it answers with the intents they resolve to.
 *
 * State machine (one active gesture at a time):
 *   idle ──down──▶ pending   (single pointer on empty space, or a touch on a joint)
 *                  handle    (pen / mouse-left down on a hit: handleDragStart at once)
 *                  secondary (mouse right / middle, waiting for slop)
 *   pending ──move > TAP_SLOP──▶ orbit | handle (touch on a joint)
 *   pending ──touch held LONG_PRESS_MS inside LONG_PRESS_SLOP──▶ done (contextMenu; never on an axis/view ring)
 *   pending | orbit (touch) ──second touch down──▶ panZoom (no orbit delta on the transition)
 *   secondary ──move > TAP_SLOP──▶ pan (panZoom with scale 1); up inside slop (right) ▶ contextMenu
 *   panZoom ──one of its fingers up──▶ panZoom (re-formed from two remaining) | done
 *   any ──cancel / pen lands on touches──▶ done (handleDragCancel when a handle was dragging)
 *   done ──touch down while only touches remain──▶ panZoom (re-pinch, anchored on current positions)
 *   done ──all pointers up (ignored ones included)──▶ idle
 * Lost ups are recovered on the next down: a re-used id, a primary touch while touches are still
 * tracked, or a second pen / mouse cancels the stale pointers first.
 * A touch "tap session" runs alongside: all fingers up within TAP_MAX_MS of the first down,
 * none moved past TAP_SLOP_PX → 1 tap, 2 undo, 3 redo. Touches are palm-rejected while a pen
 * is down; touches already down when the pen lands are cancelled and stay ignored until lifted.
 */
import type { HumanBone } from '../rig/humanBones';

export const TAP_MAX_MS = 250;
export const TAP_SLOP_PX = 10;
export const PEN_DRAG_SLOP_PX = 5;
export const LONG_PRESS_MS = 500;
export const LONG_PRESS_SLOP_PX = 8;
export const HIT_RADIUS = { pen: 12, touch: 22, mouse: 8 } as const;

export type PointerType = 'pen' | 'touch' | 'mouse';

export type PointerSample = {
  id: number;
  type: PointerType;
  x: number;
  y: number;
  t: number;
  buttons: number;
  pressure: number;
  /**
   * PointerEvent.isPrimary. A primary touch down means no other finger is really down, so any
   * touch still tracked lost its up/cancel and is purged. Optional for synthetic samples.
   */
  isPrimary?: boolean;
};

/** A handle of the 3D prop manipulation gizmo (QOL-7). */
export type PropGizmoHandle = 'free' | 'axis-x' | 'axis-y' | 'axis-z' | 'rot-x' | 'rot-y' | 'rot-z';

export type HitTarget =
  | { kind: 'joint'; bone: HumanBone; objectId: string }
  | { kind: 'animalJoint'; bone: string; objectId: string }
  /** An IK handle of an animal (hips root, paws/feet/hooves, wing tips, head, chest, tail tip). */
  | { kind: 'animalIk'; bone: string; objectId: string }
  | { kind: 'gizmo'; axis: 'x' | 'y' | 'z' | 'view' | 'free' }
  | { kind: 'propGizmo'; handle: PropGizmoHandle }
  | {
      kind: 'ikHandle';
      effector: 'leftHand' | 'rightHand' | 'leftFoot' | 'rightFoot' | 'hips' | 'head' | 'chest';
      objectId: string;
    }
  | { kind: 'poleHandle'; limb: 'leftArm' | 'rightArm' | 'leftLeg' | 'rightLeg'; objectId: string }
  | { kind: 'dragLight'; lightId: string }
  | { kind: 'autoRigMarker'; markerId: string }
  | { kind: 'weightPaint'; objectId: string }
  | { kind: 'object'; objectId: string };

export type Intent =
  | { kind: 'orbit'; dx: number; dy: number }
  | { kind: 'panZoom'; dx: number; dy: number; scale: number }
  | { kind: 'wheelZoom'; delta: number }
  | { kind: 'tap'; x: number; y: number; type: PointerSample['type'] }
  | {
      kind: 'handleDragStart' | 'handleDrag';
      x: number;
      y: number;
      target: HitTarget;
      pressure?: number;
      pointerType?: PointerType;
    }
  | { kind: 'handleDragEnd'; x: number; y: number; target: HitTarget }
  | { kind: 'handleDragCancel'; target: HitTarget }
  | { kind: 'undo' }
  | { kind: 'redo' }
  | { kind: 'contextMenu'; x: number; y: number; type: PointerSample['type'] };

export type HitTestFn = (x: number, y: number, type: PointerSample['type']) => HitTarget | null;

export interface GestureArbiter {
  down(s: PointerSample): Intent[];
  move(s: PointerSample): Intent[];
  up(s: PointerSample): Intent[];
  cancel(id: number): Intent[];
  tick(t: number): Intent[];
  /** Wheel deltaY (px); not a pointer gesture, so it needs no state. */
  wheel(delta: number): Intent[];
}

interface Ptr {
  type: PointerSample['type'];
  sx: number;
  sy: number;
  st: number;
  x: number;
  y: number;
  /** Largest distance from the start point so far. */
  maxD: number;
  ignored: boolean;
}

type Mode =
  | { k: 'idle' }
  | { k: 'pending'; id: number; target: HitTarget | null }
  | { k: 'orbit'; id: number }
  | { k: 'handle'; id: number; target: HitTarget }
  | { k: 'secondary'; id: number; button: 'right' | 'middle' }
  | { k: 'pan'; id: number }
  | { k: 'panZoom'; a: number; b: number; cx: number; cy: number; dist: number; held: boolean }
  | { k: 'done' };

const LEFT = 1;
const RIGHT = 2;
const MIDDLE = 4;

export function createGestureArbiter(hitTest: HitTestFn): GestureArbiter {
  const ptrs = new Map<number, Ptr>();
  let mode: Mode = { k: 'idle' };
  let taps: { start: number; count: number; valid: boolean } | null = null;

  const active = () => [...ptrs.entries()].filter(([, p]) => !p.ignored);
  const activeTouches = () => active().filter(([, p]) => p.type === 'touch');
  const penDown = () => active().some(([, p]) => p.type === 'pen');
  const modeId = (): number | null =>
    mode.k === 'pending' || mode.k === 'orbit' || mode.k === 'handle' || mode.k === 'secondary' || mode.k === 'pan'
      ? mode.id
      : null;
  const modeType = (): PointerSample['type'] | null => {
    if (mode.k === 'panZoom') return 'touch';
    const id = modeId();
    return id === null ? null : (ptrs.get(id)?.type ?? null);
  };

  const pinchOf = (a: number, b: number) => {
    const pa = ptrs.get(a)!;
    const pb = ptrs.get(b)!;
    return { cx: (pa.x + pb.x) / 2, cy: (pa.y + pb.y) / 2, dist: Math.max(1, Math.hypot(pa.x - pb.x, pa.y - pb.y)) };
  };
  const startPanZoom = (a: number, b: number, held: boolean) => {
    mode = { k: 'panZoom', a, b, ...pinchOf(a, b), held };
  };
  const tapWindowOpen = (t: number) => !!taps && taps.valid && t - taps.start <= TAP_MAX_MS;
  const dragIntent = (
    kind: 'handleDragStart' | 'handleDrag',
    x: number,
    y: number,
    target: HitTarget,
    s: PointerSample,
  ): Intent =>
    target.kind === 'weightPaint'
      ? { kind, x, y, target, pressure: s.pressure, pointerType: s.type }
      : { kind, x, y, target };

  /** Abandon the current gesture; only a handle drag has anything to roll back. */
  const abandon = (): Intent[] => {
    const out: Intent[] = mode.k === 'handle' ? [{ kind: 'handleDragCancel', target: mode.target }] : [];
    mode = { k: 'done' };
    return out;
  };
  const settle = () => {
    if (active().length === 0) mode = { k: 'idle' };
  };

  function down(s: PointerSample): Intent[] {
    const p: Ptr = { type: s.type, sx: s.x, sy: s.y, st: s.t, x: s.x, y: s.y, maxD: 0, ignored: false };
    const out: Intent[] = [];
    // Recover from lost pointerup/pointercancel events: a re-used id, a primary touch while
    // touches are still tracked, or a second pen/mouse (there is only one of each) means the
    // tracked pointers are stale. Cancel them so the arbiter can never wedge.
    for (const [id, q] of [...ptrs.entries()]) {
      const stale =
        id === s.id ||
        (s.type === 'touch' ? s.isPrimary === true && q.type === 'touch' : q.type === s.type);
      if (stale) out.push(...cancel(id));
    }

    if (s.type === 'touch') {
      // Palm rejection, and touches never join a pen / mouse gesture.
      const other = modeType();
      if (penDown() || (other !== null && other !== 'touch')) {
        ptrs.set(s.id, { ...p, ignored: true });
        return out;
      }
      const others = activeTouches();
      if (mode.k === 'done' && others.length > 0 && active().length === others.length) {
        // Re-pinch: a finger lands again after a pinch dropped to one finger (or after a
        // long-press). Anchor a fresh panZoom on the current positions, so nothing jumps.
        ptrs.set(s.id, p);
        if (taps) taps.valid = false;
        startPanZoom(others[0]![0], s.id, false);
        return out;
      }
      if (mode.k === 'handle' && (mode.target.kind === 'dragLight' || mode.target.kind === 'propGizmo')) {
        // A second finger while aiming a light or dragging a prop gizmo cancels the active drag
        // cleanly (emitting handleDragCancel → cancelEdit) and hands over to pinch/pan.
        const first = mode.id;
        ptrs.set(s.id, p);
        if (taps) taps.valid = false;
        const cancelled = abandon();
        startPanZoom(first, s.id, false);
        return [...out, ...cancelled];
      }
      if (mode.k === 'handle' && mode.target.kind === 'weightPaint') {
        // A second finger during finger-paint ends the stroke cleanly and hands over
        // to 2-finger pinch/pan (or a quick 2-finger tap Undo).
        const first = mode.id;
        const firstPtr = ptrs.get(first);
        const target = mode.target;
        ptrs.set(s.id, p);
        if (taps) {
          taps.count++;
          if (s.t - taps.start > TAP_MAX_MS) taps.valid = false;
        }
        startPanZoom(first, s.id, tapWindowOpen(s.t));
        return [...out, { kind: 'handleDragEnd', x: firstPtr?.x ?? s.x, y: firstPtr?.y ?? s.y, target }];
      }
      if (mode.k === 'handle' || mode.k === 'done') {
        // A stray finger during a touch handle drag (or a finished gesture) is ignored.
        ptrs.set(s.id, { ...p, ignored: true });
        if (taps) taps.valid = false;
        return out;
      }
      ptrs.set(s.id, p);
      if (mode.k === 'idle') {
        taps = { start: s.t, count: 1, valid: true };
        const target = hitTest(s.x, s.y, 'touch');
        if (target?.kind === 'weightPaint') {
          mode = { k: 'handle', id: s.id, target };
          return [...out, dragIntent('handleDragStart', s.x, s.y, target, s)];
        }
        mode = { k: 'pending', id: s.id, target };
        return out;
      }
      if (taps) {
        taps.count++;
        if (s.t - taps.start > TAP_MAX_MS) taps.valid = false;
      }
      if (mode.k === 'pending' || mode.k === 'orbit') {
        startPanZoom(mode.id, s.id, tapWindowOpen(s.t));
      }
      // panZoom: an extra finger only counts towards a multi-finger tap.
      return out;
    }

    // Pen or mouse.
    if (s.type === 'pen') {
      const touches = activeTouches();
      if (touches.length > 0) {
        if (modeType() === 'touch') out.push(...abandon());
        for (const [, t] of touches) t.ignored = true;
        taps = null;
        mode = { k: 'idle' };
      }
    }
    if (mode.k !== 'idle') {
      ptrs.set(s.id, { ...p, ignored: true }); // one gesture at a time
      return out;
    }
    ptrs.set(s.id, p);

    if (s.type === 'mouse' && !(s.buttons & LEFT)) {
      if (s.buttons & RIGHT) mode = { k: 'secondary', id: s.id, button: 'right' };
      else if (s.buttons & MIDDLE) mode = { k: 'secondary', id: s.id, button: 'middle' };
      else p.ignored = true;
      return out;
    }
    const target = hitTest(s.x, s.y, s.type);
    if (target) {
      const penLongPressTarget =
        s.type === 'pen' &&
        (target.kind === 'joint' ||
          target.kind === 'ikHandle' ||
          target.kind === 'animalIk' ||
          (target.kind === 'gizmo' && target.axis === 'free'));
      if (penLongPressTarget) {
        // Apple Pencil on a joint/IK/free-disc waits inside a 5px slop so long-press can open the menu,
        // while any drag > 5px transitions to handleDragStart + handleDrag immediately.
        mode = { k: 'pending', id: s.id, target };
      } else {
        mode = { k: 'handle', id: s.id, target };
        out.push(dragIntent('handleDragStart', s.x, s.y, target, s));
      }
    } else {
      mode = { k: 'pending', id: s.id, target: null };
    }
    return out;
  }

  function move(s: PointerSample): Intent[] {
    const p = ptrs.get(s.id);
    if (!p || p.ignored) return [];
    const px = p.x;
    const py = p.y;
    p.x = s.x;
    p.y = s.y;
    const d = Math.hypot(s.x - p.sx, s.y - p.sy);
    p.maxD = Math.max(p.maxD, d);
    if (p.type === 'touch' && taps && d > TAP_SLOP_PX) taps.valid = false;

    switch (mode.k) {
      case 'pending': {
        const slop = p.type === 'pen' ? PEN_DRAG_SLOP_PX : TAP_SLOP_PX;
        if (mode.id !== s.id || d <= slop) return [];
        const target = mode.target;
        if (target) {
          mode = { k: 'handle', id: s.id, target };
          return [
            dragIntent('handleDragStart', p.sx, p.sy, target, s),
            dragIntent('handleDrag', s.x, s.y, target, s),
          ];
        }
        mode = { k: 'orbit', id: s.id };
        return [{ kind: 'orbit', dx: s.x - p.sx, dy: s.y - p.sy }];
      }
      case 'orbit':
        return mode.id === s.id ? [{ kind: 'orbit', dx: s.x - px, dy: s.y - py }] : [];
      case 'handle':
        return mode.id === s.id ? [dragIntent('handleDrag', s.x, s.y, mode.target, s)] : [];
      case 'secondary':
        if (mode.id !== s.id || d <= TAP_SLOP_PX) return [];
        mode = { k: 'pan', id: s.id };
        return [{ kind: 'panZoom', dx: s.x - p.sx, dy: s.y - p.sy, scale: 1 }];
      case 'pan':
        return mode.id === s.id ? [{ kind: 'panZoom', dx: s.x - px, dy: s.y - py, scale: 1 }] : [];
      case 'panZoom': {
        if (s.id !== mode.a && s.id !== mode.b) return [];
        if (mode.held) {
          if (tapWindowOpen(s.t)) return []; // might still be a two/three-finger tap
          if (taps) taps.valid = false;
          mode.held = false;
        }
        const now = pinchOf(mode.a, mode.b);
        const out: Intent = { kind: 'panZoom', dx: now.cx - mode.cx, dy: now.cy - mode.cy, scale: now.dist / mode.dist };
        Object.assign(mode, now);
        return [out];
      }
      default:
        return [];
    }
  }

  function up(s: PointerSample): Intent[] {
    const p = ptrs.get(s.id);
    if (!p) return [];
    ptrs.delete(s.id);
    if (p.ignored) {
      settle();
      return [];
    }
    p.x = s.x;
    p.y = s.y;
    const d = Math.hypot(s.x - p.sx, s.y - p.sy);
    const slop = p.type === 'pen' ? PEN_DRAG_SLOP_PX : TAP_SLOP_PX;
    const quick = s.t - p.st <= TAP_MAX_MS && d <= slop;
    const out: Intent[] = [];

    switch (mode.k) {
      case 'pending':
        if (mode.id === s.id) {
          // Touch taps are resolved by the tap session below.
          if (p.type !== 'touch' && quick) out.push({ kind: 'tap', x: s.x, y: s.y, type: p.type });
          mode = { k: 'done' };
        }
        break;
      case 'orbit':
      case 'pan':
        if (mode.id === s.id) mode = { k: 'done' };
        break;
      case 'handle':
        if (mode.id === s.id) {
          out.push({ kind: 'handleDragEnd', x: s.x, y: s.y, target: mode.target });
          if (p.type !== 'touch' && quick) out.push({ kind: 'tap', x: s.x, y: s.y, type: p.type });
          mode = { k: 'done' };
        }
        break;
      case 'secondary':
        if (mode.id === s.id) {
          if (mode.button === 'right' && d <= TAP_SLOP_PX) out.push({ kind: 'contextMenu', x: s.x, y: s.y, type: p.type });
          mode = { k: 'done' };
        }
        break;
      case 'panZoom':
        if (s.id === mode.a || s.id === mode.b) {
          const rest = activeTouches().map(([id]) => id);
          if (rest.length >= 2) startPanZoom(rest[0]!, rest[1]!, mode.held);
          else mode = { k: 'done' };
        }
        break;
      default:
        break;
    }

    if (p.type === 'touch' && activeTouches().length === 0 && taps) {
      if (taps.valid && s.t - taps.start <= TAP_MAX_MS) {
        if (taps.count === 1) out.push({ kind: 'tap', x: s.x, y: s.y, type: 'touch' });
        else if (taps.count === 2) out.push({ kind: 'undo' });
        else if (taps.count === 3) out.push({ kind: 'redo' });
      }
      taps = null;
    }
    settle();
    return out;
  }

  function cancel(id: number): Intent[] {
    const p = ptrs.get(id);
    if (!p) return [];
    ptrs.delete(id);
    if (p.ignored) {
      settle();
      return [];
    }
    if (p.type === 'touch') taps = null;
    let out: Intent[] = [];
    const involved = modeId() === id || (mode.k === 'panZoom' && (mode.a === id || mode.b === id));
    if (involved) out = abandon();
    settle();
    return out;
  }

  function tick(t: number): Intent[] {
    if (mode.k !== 'pending') return [];
    // A finger resting on a gizmo ring or pole handle is lining up a drag, not asking for a menu.
    // The free disc (over the selected joint), joints, and IK effector handles (human and animal)
    // still long-press.
    if (mode.target?.kind === 'gizmo' && mode.target.axis !== 'free') return [];
    if (mode.target?.kind === 'propGizmo') return [];
    if (mode.target?.kind === 'poleHandle') return [];
    if (mode.target?.kind === 'object' || mode.target?.kind === 'animalJoint') return [];
    // A finger held on a light, auto-rig marker, or weight-paint surface never opens a menu.
    if (mode.target?.kind === 'dragLight') return [];
    if (mode.target?.kind === 'autoRigMarker' || mode.target?.kind === 'weightPaint') return [];
    const p = ptrs.get(mode.id);
    if (!p || (p.type !== 'touch' && p.type !== 'pen')) return [];
    const longPressSlop = p.type === 'pen' ? PEN_DRAG_SLOP_PX : LONG_PRESS_SLOP_PX;
    if (t - p.st < LONG_PRESS_MS || p.maxD > longPressSlop) return [];
    mode = { k: 'done' };
    taps = null;
    return [{ kind: 'contextMenu', x: p.x, y: p.y, type: p.type }];
  }

  return {
    down,
    move,
    up,
    cancel,
    tick,
    wheel: (delta) => (delta === 0 ? [] : [{ kind: 'wheelZoom', delta }]),
  };
}
