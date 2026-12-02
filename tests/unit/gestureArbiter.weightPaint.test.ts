import { describe, expect, it } from 'vitest';
import {
  LONG_PRESS_MS,
  TAP_SLOP_PX,
  createGestureArbiter,
  type HitTarget,
  type Intent,
  type PointerSample,
} from '../../src/input/gestureArbiter';

const WEIGHT_PAINT: HitTarget = { kind: 'weightPaint', objectId: 'char-1' };
const AUTORIG_MARKER: HitTarget = { kind: 'autoRigMarker', markerId: 'leftElbow' };

function sample(
  id: number,
  type: PointerSample['type'],
  x: number,
  y: number,
  t: number,
  extra: Partial<PointerSample> = {},
): PointerSample {
  return { id, type, x, y, t, buttons: 1, pressure: 0.5, ...extra };
}

describe('gesture arbiter: weightPaint & autoRigMarker', () => {
  it('Apple Pencil painting on weightPaint emits pressure & pointerType and rejects palm touch', () => {
    const a = createGestureArbiter((x, y) => (x < 200 && y < 200 ? WEIGHT_PAINT : null));

    expect(a.down(sample(10, 'pen', 50, 50, 0, { pressure: 0.35 }))).toEqual([
      {
        kind: 'handleDragStart',
        x: 50,
        y: 50,
        target: WEIGHT_PAINT,
        pressure: 0.35,
        pointerType: 'pen',
      },
    ]);

    // Palm touch arrives while pen is painting: must be ignored and never cancel the stroke.
    expect(a.down(sample(1, 'touch', 300, 300, 10, { pressure: 0.9 }))).toEqual([]);
    expect(a.move(sample(1, 'touch', 360, 320, 20, { pressure: 0.9 }))).toEqual([]);

    expect(a.move(sample(10, 'pen', 64, 58, 30, { pressure: 0.85 }))).toEqual([
      {
        kind: 'handleDrag',
        x: 64,
        y: 58,
        target: WEIGHT_PAINT,
        pressure: 0.85,
        pointerType: 'pen',
      },
    ]);

    expect(a.up(sample(1, 'touch', 360, 320, 40))).toEqual([]);
    expect(a.up(sample(10, 'pen', 64, 58, 50, { pressure: 0 }))).toEqual([
      { kind: 'handleDragEnd', x: 64, y: 58, target: WEIGHT_PAINT },
    ]);
  });

  it('finger paint starts immediately on down and hands over to 2-finger pinch/pan when 2nd finger lands', () => {
    const a = createGestureArbiter((x, y) => (x < 200 && y < 200 ? WEIGHT_PAINT : null));

    expect(a.down(sample(1, 'touch', 80, 80, 0, { pressure: 0.6 }))).toEqual([
      {
        kind: 'handleDragStart',
        x: 80,
        y: 80,
        target: WEIGHT_PAINT,
        pressure: 0.6,
        pointerType: 'touch',
      },
    ]);
    expect(a.move(sample(1, 'touch', 90, 80, 20, { pressure: 0.6 }))).toEqual([
      {
        kind: 'handleDrag',
        x: 90,
        y: 80,
        target: WEIGHT_PAINT,
        pressure: 0.6,
        pointerType: 'touch',
      },
    ]);

    // 2nd finger arrives: ends stroke cleanly and transitions into panZoom.
    expect(a.down(sample(2, 'touch', 290, 80, 300))).toEqual([
      { kind: 'handleDragEnd', x: 90, y: 80, target: WEIGHT_PAINT },
    ]);
    const pz = a.move(sample(2, 'touch', 330, 80, 320));
    expect(pz).toEqual([{ kind: 'panZoom', dx: 20, dy: 0, scale: 240 / 200 }]);

    expect(a.up(sample(1, 'touch', 90, 80, 340))).toEqual([]);
    expect(a.up(sample(2, 'touch', 330, 80, 350))).toEqual([]);
  });

  it('finger paint still allows quick 2-finger tap Undo and 3-finger tap Redo', () => {
    const a = createGestureArbiter((x, y) => (x < 200 && y < 200 ? WEIGHT_PAINT : null));

    // Quick 2-finger tap -> undo
    expect(a.down(sample(1, 'touch', 80, 80, 0))).toEqual([
      {
        kind: 'handleDragStart',
        x: 80,
        y: 80,
        target: WEIGHT_PAINT,
        pressure: 0.5,
        pointerType: 'touch',
      },
    ]);
    expect(a.down(sample(2, 'touch', 140, 80, 20))).toEqual([
      { kind: 'handleDragEnd', x: 80, y: 80, target: WEIGHT_PAINT },
    ]);
    expect(a.move(sample(1, 'touch', 82, 81, 40))).toEqual([]);
    expect(a.up(sample(1, 'touch', 82, 81, 100))).toEqual([]);
    expect(a.up(sample(2, 'touch', 140, 80, 120))).toEqual([{ kind: 'undo' }]);

    // Quick 3-finger tap -> redo
    a.down(sample(3, 'touch', 80, 80, 500));
    a.down(sample(4, 'touch', 140, 80, 510));
    a.down(sample(5, 'touch', 240, 80, 520));
    const out: Intent[] = [
      ...a.up(sample(3, 'touch', 80, 80, 580)),
      ...a.up(sample(4, 'touch', 140, 80, 590)),
      ...a.up(sample(5, 'touch', 240, 80, 600)),
    ];
    expect(out).toEqual([{ kind: 'redo' }]);
  });

  it('autoRigMarker: supports pen & touch drags cleanly and suppresses long-press contextMenu', () => {
    const a = createGestureArbiter((x, y) => (x < 100 && y < 100 ? AUTORIG_MARKER : null));

    // Pen drag
    expect(a.down(sample(10, 'pen', 50, 50, 0))).toEqual([
      { kind: 'handleDragStart', x: 50, y: 50, target: AUTORIG_MARKER },
    ]);
    expect(a.move(sample(10, 'pen', 65, 55, 16))).toEqual([
      { kind: 'handleDrag', x: 65, y: 55, target: AUTORIG_MARKER },
    ]);
    expect(a.up(sample(10, 'pen', 65, 55, 32))).toEqual([
      { kind: 'handleDragEnd', x: 65, y: 55, target: AUTORIG_MARKER },
    ]);

    // Touch hold never opens contextMenu; subsequent drag still works
    expect(a.down(sample(1, 'touch', 50, 50, 100))).toEqual([]);
    expect(a.tick(100 + LONG_PRESS_MS + 100)).toEqual([]);
    expect(a.move(sample(1, 'touch', 50, 50 + TAP_SLOP_PX + 2, 800))).toEqual([
      { kind: 'handleDragStart', x: 50, y: 50, target: AUTORIG_MARKER },
      { kind: 'handleDrag', x: 50, y: 50 + TAP_SLOP_PX + 2, target: AUTORIG_MARKER },
    ]);
    expect(a.up(sample(1, 'touch', 50, 50 + TAP_SLOP_PX + 2, 820))).toEqual([
      { kind: 'handleDragEnd', x: 50, y: 50 + TAP_SLOP_PX + 2, target: AUTORIG_MARKER },
    ]);
  });
});
