import { describe, expect, it } from 'vitest';
import {
  HIT_RADIUS,
  LONG_PRESS_MS,
  LONG_PRESS_SLOP_PX,
  PEN_DRAG_SLOP_PX,
  TAP_MAX_MS,
  TAP_SLOP_PX,
  createGestureArbiter,
  type HitTarget,
  type Intent,
  type PointerSample,
} from '../../src/input/gestureArbiter';

const JOINT: HitTarget = { kind: 'joint', bone: 'leftHand', objectId: 'char-1' };
/** Joint lives in the 100×100 box at the origin; everything else is empty space. */
const hitTest = (x: number, y: number) => (x < 100 && y < 100 ? JOINT : null);

function s(
  id: number,
  type: PointerSample['type'],
  x: number,
  y: number,
  t: number,
  extra: Partial<PointerSample> = {},
): PointerSample {
  return { id, type, x, y, t, buttons: 1, pressure: 0.5, ...extra };
}
const touch = (id: number, x: number, y: number, t: number) => s(id, 'touch', x, y, t);
const pen = (id: number, x: number, y: number, t: number) => s(id, 'pen', x, y, t);
const kinds = (intents: Intent[]) => intents.map((i) => i.kind);

describe('gesture arbiter constants', () => {
  it('uses the specified thresholds', () => {
    expect(TAP_MAX_MS).toBe(250);
    expect(TAP_SLOP_PX).toBe(10);
    expect(LONG_PRESS_MS).toBe(500);
    expect(LONG_PRESS_SLOP_PX).toBe(8);
    expect(HIT_RADIUS).toEqual({ pen: 12, touch: 22, mouse: 8 });
  });
});

describe('gesture arbiter', () => {
  it('one touch drag on empty space orbits', () => {
    const a = createGestureArbiter(hitTest);
    expect(a.down(touch(1, 300, 300, 0))).toEqual([]);
    const first = a.move(touch(1, 320, 305, 16));
    expect(first).toEqual([{ kind: 'orbit', dx: 20, dy: 5 }]);
    expect(a.move(touch(1, 330, 300, 32))).toEqual([{ kind: 'orbit', dx: 10, dy: -5 }]);
    expect(a.up(touch(1, 330, 300, 48))).toEqual([]);
  });

  it('small touch jitter does not orbit before the slop is exceeded', () => {
    const a = createGestureArbiter(hitTest);
    a.down(touch(1, 300, 300, 0));
    expect(a.move(touch(1, 303, 302, 16))).toEqual([]);
  });

  it('orbit upgrades to panZoom when second touch lands', () => {
    const a = createGestureArbiter(hitTest);
    a.down(touch(1, 300, 300, 0));
    expect(kinds(a.move(touch(1, 340, 300, 300)))).toEqual(['orbit']);
    const onDown = a.down(touch(2, 500, 300, 320));
    expect(onDown.some((i) => i.kind === 'orbit')).toBe(false);
    // The first finger's next move belongs to the two-finger gesture, never to orbit.
    const next = a.move(touch(1, 330, 300, 336));
    expect(next.some((i) => i.kind === 'orbit')).toBe(false);
    expect(kinds(next)).toEqual(['panZoom']);
    const pz = next[0] as Extract<Intent, { kind: 'panZoom' }>;
    expect(pz.dx).toBeCloseTo(-5);
    expect(pz.scale).toBeCloseTo(170 / 160);
    // Lifting one finger never falls back to orbit.
    a.up(touch(2, 500, 300, 350));
    expect(a.move(touch(1, 200, 300, 366))).toEqual([]);
    expect(a.up(touch(1, 200, 300, 380))).toEqual([]);
  });

  it('two-finger tap undoes', () => {
    const a = createGestureArbiter(hitTest);
    expect(a.down(touch(1, 300, 300, 0))).toEqual([]);
    expect(a.down(touch(2, 400, 300, 20))).toEqual([]);
    expect(a.move(touch(1, 302, 301, 60))).toEqual([]);
    expect(a.up(touch(1, 302, 301, 120))).toEqual([]);
    expect(a.up(touch(2, 400, 300, 140))).toEqual([{ kind: 'undo' }]);
  });

  it('three-finger tap redoes', () => {
    const a = createGestureArbiter(hitTest);
    a.down(touch(1, 300, 300, 0));
    a.down(touch(2, 400, 300, 10));
    a.down(touch(3, 500, 300, 20));
    expect(a.up(touch(1, 300, 300, 100))).toEqual([]);
    expect(a.up(touch(2, 400, 300, 110))).toEqual([]);
    expect(a.up(touch(3, 500, 300, 120))).toEqual([{ kind: 'redo' }]);
  });

  it('a slow two-finger tap is not an undo', () => {
    const a = createGestureArbiter(hitTest);
    a.down(touch(1, 300, 300, 0));
    a.down(touch(2, 400, 300, 10));
    a.up(touch(1, 300, 300, 200));
    expect(a.up(touch(2, 400, 300, TAP_MAX_MS + 1))).toEqual([]);
  });

  it('two-finger pinch is not a tap', () => {
    const a = createGestureArbiter(hitTest);
    a.down(touch(1, 300, 300, 0));
    a.down(touch(2, 400, 300, 10));
    const out = [...a.move(touch(1, 280, 300, 30)), ...a.move(touch(2, 420, 300, 40))];
    expect(out.length).toBeGreaterThan(0);
    expect(out.every((i) => i.kind === 'panZoom')).toBe(true);
    const total = out.reduce((p, i) => p * (i as Extract<Intent, { kind: 'panZoom' }>).scale, 1);
    expect(total).toBeCloseTo(140 / 100);
    expect(a.up(touch(1, 280, 300, 60))).toEqual([]);
    expect(a.up(touch(2, 420, 300, 70))).toEqual([]);
  });

  it('one-finger tap emits tap', () => {
    const a = createGestureArbiter(hitTest);
    a.down(touch(1, 300, 300, 0));
    expect(a.up(touch(1, 302, 300, 100))).toEqual([{ kind: 'tap', x: 302, y: 300, type: 'touch' }]);
  });

  it('long press emits contextMenu after 500ms', () => {
    const a = createGestureArbiter(hitTest);
    a.down(touch(1, 300, 300, 0));
    expect(a.tick(LONG_PRESS_MS - 1)).toEqual([]);
    expect(a.move(touch(1, 300 + LONG_PRESS_SLOP_PX - 1, 300, 200))).toEqual([]);
    expect(a.tick(LONG_PRESS_MS)).toEqual([{ kind: 'contextMenu', x: 300 + LONG_PRESS_SLOP_PX - 1, y: 300, type: 'touch' }]);
    expect(a.tick(LONG_PRESS_MS + 100)).toEqual([]);
    // After the menu, the finger neither orbits nor taps.
    expect(a.move(touch(1, 400, 300, 700))).toEqual([]);
    expect(a.up(touch(1, 400, 300, 720))).toEqual([]);
  });

  it('a touch held still on a gizmo ring (axis or view) never long-presses: the later drag still rotates', () => {
    for (const axis of ['x', 'y', 'z', 'view'] as const) {
      const ring: HitTarget = { kind: 'gizmo', axis };
      const a = createGestureArbiter((x) => (x < 100 ? ring : null));
      a.down(touch(1, 50, 50, 0));
      expect(a.tick(LONG_PRESS_MS + 200)).toEqual([]);
      expect(kinds(a.move(touch(1, 50, 50 + TAP_SLOP_PX + 2, 800)))).toEqual(['handleDragStart', 'handleDrag']);
    }
  });

  it('a long press on the free trackball disc (the selected joint) still opens the menu', () => {
    const disc: HitTarget = { kind: 'gizmo', axis: 'free' };
    const a = createGestureArbiter((x) => (x < 100 ? disc : null));
    a.down(touch(1, 50, 50, 0));
    expect(a.tick(LONG_PRESS_MS)).toEqual([{ kind: 'contextMenu', x: 50, y: 50, type: 'touch' }]);
  });

  it('long press is cancelled by moving past its slop', () => {
    const a = createGestureArbiter(hitTest);
    a.down(touch(1, 300, 300, 0));
    a.move(touch(1, 300 + LONG_PRESS_SLOP_PX + 1, 300, 100));
    a.move(touch(1, 300, 300, 200));
    expect(a.tick(LONG_PRESS_MS + 10)).toEqual([]);
  });

  it('touches are ignored while a pen is down', () => {
    const a = createGestureArbiter(hitTest);
    a.down(pen(10, 300, 300, 0));
    expect(a.down(touch(1, 600, 600, 10))).toEqual([]);
    expect(a.move(touch(1, 700, 600, 30))).toEqual([]);
    expect(a.down(touch(2, 800, 600, 40))).toEqual([]);
    expect(a.up(touch(2, 800, 600, 60))).toEqual([]);
    expect(a.up(touch(1, 700, 600, 80))).toEqual([]);
    // The pen keeps orbiting undisturbed.
    expect(kinds(a.move(pen(10, 340, 300, 90)))).toEqual(['orbit']);
  });

  it('a touch that began before the pen is cancelled when the pen lands', () => {
    const a = createGestureArbiter(hitTest);
    a.down(touch(1, 300, 300, 0));
    a.move(touch(1, 340, 300, 20));
    a.down(pen(10, 600, 600, 40));
    expect(a.move(touch(1, 400, 300, 50))).toEqual([]);
    expect(a.up(touch(1, 400, 300, 60))).toEqual([]);
    expect(kinds(a.move(pen(10, 640, 600, 70)))).toEqual(['orbit']);
  });

  it('pen landing cancels a touch handle drag', () => {
    const a = createGestureArbiter(hitTest);
    a.down(touch(1, 50, 50, 0));
    expect(kinds(a.move(touch(1, 80, 50, 20)))).toEqual(['handleDragStart', 'handleDrag']);
    expect(a.down(pen(10, 600, 600, 40))).toEqual([{ kind: 'handleDragCancel', target: JOINT }]);
  });

  it('pen down on joint starts handle drag once past pen slop', () => {
    const a = createGestureArbiter(hitTest);
    expect(a.down(pen(10, 50, 50, 0))).toEqual([]);
    expect(a.move(pen(10, 60, 55, 16))).toEqual([
      { kind: 'handleDragStart', x: 50, y: 50, target: JOINT },
      { kind: 'handleDrag', x: 60, y: 55, target: JOINT },
    ]);
    expect(a.up(pen(10, 90, 55, 400))).toEqual([{ kind: 'handleDragEnd', x: 90, y: 55, target: JOINT }]);
  });

  it('Apple Pencil long-press on a joint dot emits contextMenu (#18)', () => {
    const a = createGestureArbiter(hitTest);
    expect(a.down(pen(10, 50, 50, 0))).toEqual([]);
    expect(a.tick(LONG_PRESS_MS - 1)).toEqual([]);
    // Slight jitter within PEN_DRAG_SLOP_PX (5px) still allows long-press.
    expect(a.move(pen(10, 52, 51, 200))).toEqual([]);
    expect(a.tick(LONG_PRESS_MS)).toEqual([{ kind: 'contextMenu', x: 52, y: 51, type: 'pen' }]);
    expect(a.tick(LONG_PRESS_MS + 100)).toEqual([]);
    expect(a.move(pen(10, 80, 51, 600))).toEqual([]);
    expect(a.up(pen(10, 80, 51, 620))).toEqual([]);
  });

  it('Apple Pencil drag > 5px on a joint dot enters handleDrag without firing contextMenu (#18)', () => {
    const a = createGestureArbiter(hitTest);
    expect(a.down(pen(10, 50, 50, 0))).toEqual([]);
    expect(a.move(pen(10, 50 + PEN_DRAG_SLOP_PX + 1, 50, 16))).toEqual([
      { kind: 'handleDragStart', x: 50, y: 50, target: JOINT },
      { kind: 'handleDrag', x: 50 + PEN_DRAG_SLOP_PX + 1, y: 50, target: JOINT },
    ]);
    expect(a.tick(LONG_PRESS_MS + 50)).toEqual([]);
    expect(a.up(pen(10, 80, 50, 600))).toEqual([{ kind: 'handleDragEnd', x: 80, y: 50, target: JOINT }]);
  });

  it('mouse-left down on joint starts handle drag', () => {
    const a = createGestureArbiter(hitTest);
    expect(kinds(a.down(s(20, 'mouse', 50, 50, 0)))).toEqual(['handleDragStart']);
  });

  it('pen on empty space orbits', () => {
    const a = createGestureArbiter(hitTest);
    expect(a.down(pen(10, 300, 300, 0))).toEqual([]);
    expect(a.move(pen(10, 330, 300, 16))).toEqual([{ kind: 'orbit', dx: 30, dy: 0 }]);
  });

  it('touch drag starting on a joint becomes a handle drag', () => {
    const a = createGestureArbiter(hitTest);
    a.down(touch(1, 50, 50, 0));
    expect(a.move(touch(1, 70, 50, 20))).toEqual([
      { kind: 'handleDragStart', x: 50, y: 50, target: JOINT },
      { kind: 'handleDrag', x: 70, y: 50, target: JOINT },
    ]);
    expect(a.up(touch(1, 70, 50, 40))).toEqual([{ kind: 'handleDragEnd', x: 70, y: 50, target: JOINT }]);
  });

  it('pointercancel mid handle drag emits handleDragCancel', () => {
    const a = createGestureArbiter(hitTest);
    a.down(pen(10, 50, 50, 0));
    a.move(pen(10, 70, 50, 16));
    expect(a.cancel(10)).toEqual([{ kind: 'handleDragCancel', target: JOINT }]);
    expect(a.move(pen(10, 90, 50, 32))).toEqual([]);
    expect(a.up(pen(10, 90, 50, 48))).toEqual([]);
  });

  it('mouse right drag pans and a right click opens the context menu', () => {
    const a = createGestureArbiter(hitTest);
    a.down(s(20, 'mouse', 300, 300, 0, { buttons: 2 }));
    expect(a.move(s(20, 'mouse', 305, 300, 10, { buttons: 2 }))).toEqual([]);
    expect(a.move(s(20, 'mouse', 320, 310, 20, { buttons: 2 }))).toEqual([
      { kind: 'panZoom', dx: 20, dy: 10, scale: 1 },
    ]);
    expect(a.up(s(20, 'mouse', 320, 310, 30, { buttons: 0 }))).toEqual([]);

    a.down(s(21, 'mouse', 300, 300, 100, { buttons: 2 }));
    expect(a.up(s(21, 'mouse', 303, 300, 400, { buttons: 0 }))).toEqual([
      { kind: 'contextMenu', x: 303, y: 300, type: 'mouse' },
    ]);
  });

  it('mouse middle drag pans', () => {
    const a = createGestureArbiter(hitTest);
    a.down(s(20, 'mouse', 300, 300, 0, { buttons: 4 }));
    expect(kinds(a.move(s(20, 'mouse', 340, 300, 20, { buttons: 4 })))).toEqual(['panZoom']);
  });

  it('wheel emits wheelZoom', () => {
    const a = createGestureArbiter(hitTest);
    expect(a.wheel(120)).toEqual([{ kind: 'wheelZoom', delta: 120 }]);
  });

  it('mouse: a missed pointerup does not wedge the next gesture', () => {
    const a = createGestureArbiter(hitTest);
    a.down(s(1, 'mouse', 300, 300, 0));
    expect(kinds(a.move(s(1, 'mouse', 340, 300, 16)))).toEqual(['orbit']);
    // pointerup lost; the same mouse id goes down again
    expect(a.down(s(1, 'mouse', 300, 300, 1000))).toEqual([]);
    expect(a.move(s(1, 'mouse', 330, 300, 1016))).toEqual([{ kind: 'orbit', dx: 30, dy: 0 }]);
    a.up(s(1, 'mouse', 330, 300, 1032, { buttons: 0 }));
    // and a touch afterwards works too
    a.down(touch(5, 300, 300, 2000));
    expect(kinds(a.move(touch(5, 340, 300, 2016)))).toEqual(['orbit']);
  });

  it('mouse: a missed up during a handle drag cancels it before the next gesture', () => {
    const a = createGestureArbiter(hitTest);
    a.down(s(1, 'mouse', 50, 50, 0));
    expect(a.down(s(1, 'mouse', 300, 300, 1000))).toEqual([{ kind: 'handleDragCancel', target: JOINT }]);
    expect(kinds(a.move(s(1, 'mouse', 340, 300, 1016)))).toEqual(['orbit']);
  });

  it('pen: a second pen id means the first lost its up', () => {
    const a = createGestureArbiter(hitTest);
    a.down(pen(10, 300, 300, 0));
    a.move(pen(10, 340, 300, 16));
    a.down(pen(11, 300, 300, 1000));
    expect(kinds(a.move(pen(11, 340, 300, 1016)))).toEqual(['orbit']);
  });

  it('touch: a primary touch down purges touches whose up was lost', () => {
    const a = createGestureArbiter(hitTest);
    a.down({ ...touch(1, 300, 300, 0), isPrimary: true });
    a.move(touch(1, 340, 300, 16)); // orbit, then the up is lost
    a.down({ ...touch(2, 600, 300, 1000), isPrimary: true });
    expect(a.move(touch(2, 640, 300, 1016))).toEqual([{ kind: 'orbit', dx: 40, dy: 0 }]);
    expect(a.up(touch(2, 640, 300, 1032))).toEqual([]);
    // fresh one-finger tap still works: nothing stale left behind
    a.down({ ...touch(3, 300, 300, 2000), isPrimary: true });
    expect(a.up(touch(3, 300, 300, 2050))).toEqual([{ kind: 'tap', x: 300, y: 300, type: 'touch' }]);
  });

  it('touch: a non-primary second finger does not purge the first', () => {
    const a = createGestureArbiter(hitTest);
    a.down({ ...touch(1, 300, 300, 0), isPrimary: true });
    a.move(touch(1, 340, 300, 300));
    expect(a.down({ ...touch(2, 500, 300, 320), isPrimary: false })).toEqual([]);
    expect(kinds(a.move(touch(1, 330, 300, 336)))).toEqual(['panZoom']);
  });

  it('touch: ignored pointers lifting still return the arbiter to idle', () => {
    const a = createGestureArbiter(hitTest);
    a.down(pen(10, 300, 300, 0));
    a.down(touch(1, 600, 600, 10)); // palm, ignored
    a.cancel(10);
    a.up(touch(1, 600, 600, 30));
    a.down(touch(2, 300, 300, 100));
    expect(kinds(a.move(touch(2, 340, 300, 116)))).toEqual(['orbit']);
  });

  it('re-pinch: a finger landing again after 2→1 anchors a fresh panZoom without a jump', () => {
    const a = createGestureArbiter(hitTest);
    a.down(touch(1, 300, 300, 0));
    a.down(touch(2, 500, 300, 10));
    a.move(touch(2, 540, 300, 300));
    a.up(touch(2, 540, 300, 320));
    expect(a.move(touch(1, 310, 300, 336))).toEqual([]);
    expect(a.down(touch(3, 610, 300, 400))).toEqual([]);
    // Baseline is the current positions: first move is a pure, small delta.
    expect(a.move(touch(3, 630, 300, 416))).toEqual([{ kind: 'panZoom', dx: 10, dy: 0, scale: 320 / 300 }]);
  });

  it('3→2 pinch re-forms from the remaining fingers without a jump', () => {
    const a = createGestureArbiter(hitTest);
    a.down(touch(1, 300, 300, 0));
    a.down(touch(2, 400, 300, 10));
    a.down(touch(3, 600, 300, 20));
    a.move(touch(1, 260, 300, 300)); // past slop and window: pinch live on fingers 1 & 2
    a.up(touch(1, 260, 300, 320));
    // Now fingers 2 & 3 (gap 200, centre 500); moving 3 by +20 → centre +10, scale 220/200.
    const out = a.move(touch(3, 620, 300, 336));
    expect(out).toEqual([{ kind: 'panZoom', dx: 10, dy: 0, scale: 220 / 200 }]);
  });

  it('staggered landing within TAP_MAX_MS still taps', () => {
    const a = createGestureArbiter(hitTest);
    a.down(touch(1, 300, 300, 0));
    a.down(touch(2, 400, 300, 150));
    a.up(touch(1, 300, 300, 200));
    expect(a.up(touch(2, 400, 300, 240))).toEqual([{ kind: 'undo' }]);
  });

  it('four-finger tap emits nothing', () => {
    const a = createGestureArbiter(hitTest);
    for (let i = 0; i < 4; i++) a.down(touch(i + 1, 300 + i * 60, 300, i * 10));
    const out: Intent[] = [];
    for (let i = 0; i < 4; i++) out.push(...a.up(touch(i + 1, 300 + i * 60, 300, 100 + i * 10)));
    expect(out).toEqual([]);
  });

  it('long press is cancelled by a second finger', () => {
    const a = createGestureArbiter(hitTest);
    a.down(touch(1, 300, 300, 0));
    a.down(touch(2, 400, 300, 200));
    expect(a.tick(LONG_PRESS_MS + 50)).toEqual([]);
  });

  it('long press is cancelled by lifting the finger', () => {
    const a = createGestureArbiter(hitTest);
    a.down(touch(1, 300, 300, 0));
    a.up(touch(1, 300, 300, 400));
    expect(a.tick(LONG_PRESS_MS + 50)).toEqual([]);
  });

  it('ikHandle: pen, mouse, and touch drag emit handleDragStart/handleDrag/handleDragEnd', () => {
    const ik: HitTarget = { kind: 'ikHandle', effector: 'leftHand', objectId: 'char-1' };
    const a = createGestureArbiter((x, y) => (x < 100 && y < 100 ? ik : null));

    expect(a.down(pen(10, 50, 50, 0))).toEqual([]);
    expect(a.move(pen(10, 75, 60, 16))).toEqual([
      { kind: 'handleDragStart', x: 50, y: 50, target: ik },
      { kind: 'handleDrag', x: 75, y: 60, target: ik },
    ]);
    expect(a.up(pen(10, 80, 65, 32))).toEqual([{ kind: 'handleDragEnd', x: 80, y: 65, target: ik }]);

    expect(a.down(s(11, 'mouse', 50, 50, 100))).toEqual([{ kind: 'handleDragStart', x: 50, y: 50, target: ik }]);
    expect(a.up(s(11, 'mouse', 50, 50, 200, { buttons: 0 }))).toEqual([
      { kind: 'handleDragEnd', x: 50, y: 50, target: ik },
      { kind: 'tap', x: 50, y: 50, type: 'mouse' },
    ]);

    expect(a.down(touch(1, 50, 50, 300))).toEqual([]);
    expect(a.move(touch(1, 70, 50, 320))).toEqual([
      { kind: 'handleDragStart', x: 50, y: 50, target: ik },
      { kind: 'handleDrag', x: 70, y: 50, target: ik },
    ]);
    expect(a.up(touch(1, 70, 50, 340))).toEqual([{ kind: 'handleDragEnd', x: 70, y: 50, target: ik }]);
  });

  it('ikHandle: pointercancel mid-drag emits handleDragCancel', () => {
    const ik: HitTarget = { kind: 'ikHandle', effector: 'rightFoot', objectId: 'char-1' };
    const a = createGestureArbiter((x, y) => (x < 100 && y < 100 ? ik : null));

    a.down(touch(1, 50, 50, 0));
    a.move(touch(1, 80, 50, 20));
    expect(a.cancel(1)).toEqual([{ kind: 'handleDragCancel', target: ik }]);
    expect(a.move(touch(1, 100, 50, 40))).toEqual([]);
    expect(a.up(touch(1, 100, 50, 60))).toEqual([]);
  });

  it('ikHandle: touch long-press emits contextMenu', () => {
    const ik: HitTarget = { kind: 'ikHandle', effector: 'hips', objectId: 'char-1' };
    const a = createGestureArbiter((x, y) => (x < 100 && y < 100 ? ik : null));

    a.down(touch(1, 50, 50, 0));
    expect(a.tick(LONG_PRESS_MS - 1)).toEqual([]);
    expect(a.tick(LONG_PRESS_MS)).toEqual([{ kind: 'contextMenu', x: 50, y: 50, type: 'touch' }]);
    expect(a.up(touch(1, 50, 50, 600))).toEqual([]);
  });

  it('poleHandle: pen and touch drag work, and holding still does not open contextMenu', () => {
    const pole: HitTarget = { kind: 'poleHandle', limb: 'leftArm', objectId: 'char-1' };
    const a = createGestureArbiter((x, y) => (x < 100 && y < 100 ? pole : null));

    expect(a.down(pen(10, 50, 50, 0))).toEqual([{ kind: 'handleDragStart', x: 50, y: 50, target: pole }]);
    expect(a.move(pen(10, 65, 55, 16))).toEqual([{ kind: 'handleDrag', x: 65, y: 55, target: pole }]);
    expect(a.up(pen(10, 65, 55, 40))).toEqual([{ kind: 'handleDragEnd', x: 65, y: 55, target: pole }]);

    a.down(touch(1, 50, 50, 100));
    expect(a.tick(100 + LONG_PRESS_MS + 100)).toEqual([]);
    expect(kinds(a.move(touch(1, 50, 50 + TAP_SLOP_PX + 2, 900)))).toEqual(['handleDragStart', 'handleDrag']);
    expect(a.up(touch(1, 50, 50 + TAP_SLOP_PX + 2, 920))).toEqual([
      { kind: 'handleDragEnd', x: 50, y: 50 + TAP_SLOP_PX + 2, target: pole },
    ]);
  });

  it('object: touch tap emits tap, and touch drag emits handleDragStart/handleDrag/handleDragEnd', () => {
    const obj: HitTarget = { kind: 'object', objectId: 'prop-1' };
    const a = createGestureArbiter((x, y) => (x < 100 && y < 100 ? obj : null));

    // Quick touch tap emits tap (no handleDragStart).
    expect(a.down(touch(1, 50, 50, 0))).toEqual([]);
    expect(a.up(touch(1, 52, 51, 80))).toEqual([{ kind: 'tap', x: 52, y: 51, type: 'touch' }]);

    // Holding on an object suppresses long-press so a subsequent touch drag still moves it.
    expect(a.down(touch(2, 50, 50, 200))).toEqual([]);
    expect(a.tick(200 + LONG_PRESS_MS + 50)).toEqual([]);
    expect(a.move(touch(2, 80, 50, 800))).toEqual([
      { kind: 'handleDragStart', x: 50, y: 50, target: obj },
      { kind: 'handleDrag', x: 80, y: 50, target: obj },
    ]);
    expect(a.move(touch(2, 95, 60, 820))).toEqual([{ kind: 'handleDrag', x: 95, y: 60, target: obj }]);
    expect(a.up(touch(2, 95, 60, 840))).toEqual([{ kind: 'handleDragEnd', x: 95, y: 60, target: obj }]);
  });

  it('object: pen and mouse-left drag work, and quick mouse release also emits tap', () => {
    const obj: HitTarget = { kind: 'object', objectId: 'prop-1' };
    const a = createGestureArbiter((x, y) => (x < 100 && y < 100 ? obj : null));

    expect(a.down(pen(10, 50, 50, 0))).toEqual([{ kind: 'handleDragStart', x: 50, y: 50, target: obj }]);
    expect(a.move(pen(10, 70, 55, 16))).toEqual([{ kind: 'handleDrag', x: 70, y: 55, target: obj }]);
    expect(a.up(pen(10, 70, 55, 40))).toEqual([{ kind: 'handleDragEnd', x: 70, y: 55, target: obj }]);

    expect(a.down(s(11, 'mouse', 50, 50, 100))).toEqual([{ kind: 'handleDragStart', x: 50, y: 50, target: obj }]);
    expect(a.up(s(11, 'mouse', 51, 50, 180, { buttons: 0 }))).toEqual([
      { kind: 'handleDragEnd', x: 51, y: 50, target: obj },
      { kind: 'tap', x: 51, y: 50, type: 'mouse' },
    ]);
  });

  it('object: pointercancel mid-drag emits handleDragCancel', () => {
    const obj: HitTarget = { kind: 'object', objectId: 'prop-1' };
    const a = createGestureArbiter((x, y) => (x < 100 && y < 100 ? obj : null));

    a.down(touch(1, 50, 50, 0));
    a.move(touch(1, 80, 50, 20));
    expect(a.cancel(1)).toEqual([{ kind: 'handleDragCancel', target: obj }]);
    expect(a.move(touch(1, 100, 50, 40))).toEqual([]);
    expect(a.up(touch(1, 100, 50, 60))).toEqual([]);
  });
});
