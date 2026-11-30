import { describe, expect, it } from 'vitest';
import {
  HIT_RADIUS,
  LONG_PRESS_MS,
  LONG_PRESS_SLOP_PX,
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
    expect(a.tick(LONG_PRESS_MS)).toEqual([{ kind: 'contextMenu', x: 300 + LONG_PRESS_SLOP_PX - 1, y: 300 }]);
    expect(a.tick(LONG_PRESS_MS + 100)).toEqual([]);
    // After the menu, the finger neither orbits nor taps.
    expect(a.move(touch(1, 400, 300, 700))).toEqual([]);
    expect(a.up(touch(1, 400, 300, 720))).toEqual([]);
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

  it('pen down on joint starts handle drag', () => {
    const a = createGestureArbiter(hitTest);
    expect(a.down(pen(10, 50, 50, 0))).toEqual([{ kind: 'handleDragStart', x: 50, y: 50, target: JOINT }]);
    expect(a.move(pen(10, 60, 55, 16))).toEqual([{ kind: 'handleDrag', x: 60, y: 55, target: JOINT }]);
    expect(a.up(pen(10, 90, 55, 400))).toEqual([{ kind: 'handleDragEnd', x: 90, y: 55, target: JOINT }]);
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
      { kind: 'contextMenu', x: 303, y: 300 },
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
});
