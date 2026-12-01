import { describe, expect, it } from 'vitest';
import {
  LONG_PRESS_MS,
  TAP_SLOP_PX,
  createGestureArbiter,
  type HitTarget,
  type Intent,
  type PointerSample,
} from '../../src/input/gestureArbiter';

const LIGHT: HitTarget = { kind: 'dragLight', lightId: 'key' };
/** The light sits in the 100×100 box at the origin; everything else is empty space. */
const hitTest = (x: number, y: number) => (x < 100 && y < 100 ? LIGHT : null);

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

describe('gesture arbiter: dragLight', () => {
  it('pen drag emits handleDragStart/handleDrag/handleDragEnd with the light target', () => {
    const a = createGestureArbiter(hitTest);
    expect(a.down(pen(10, 50, 50, 0))).toEqual([{ kind: 'handleDragStart', x: 50, y: 50, target: LIGHT }]);
    expect(a.move(pen(10, 75, 60, 16))).toEqual([{ kind: 'handleDrag', x: 75, y: 60, target: LIGHT }]);
    expect(a.up(pen(10, 80, 65, 400))).toEqual([{ kind: 'handleDragEnd', x: 80, y: 65, target: LIGHT }]);
  });

  it('mouse-left drag emits handleDragStart/handleDrag/handleDragEnd with the light target', () => {
    const a = createGestureArbiter(hitTest);
    expect(kinds(a.down(s(11, 'mouse', 50, 50, 0)))).toEqual(['handleDragStart']);
    expect(a.move(s(11, 'mouse', 70, 55, 16))).toEqual([{ kind: 'handleDrag', x: 70, y: 55, target: LIGHT }]);
    expect(a.up(s(11, 'mouse', 90, 60, 400, { buttons: 0 }))).toEqual([
      { kind: 'handleDragEnd', x: 90, y: 60, target: LIGHT },
    ]);
  });

  it('touch drag emits handleDragStart/handleDrag/handleDragEnd with the light target', () => {
    const a = createGestureArbiter(hitTest);
    expect(a.down(touch(1, 50, 50, 0))).toEqual([]);
    expect(a.move(touch(1, 70, 50, 20))).toEqual([
      { kind: 'handleDragStart', x: 50, y: 50, target: LIGHT },
      { kind: 'handleDrag', x: 70, y: 50, target: LIGHT },
    ]);
    expect(a.move(touch(1, 80, 55, 40))).toEqual([{ kind: 'handleDrag', x: 80, y: 55, target: LIGHT }]);
    expect(a.up(touch(1, 80, 55, 60))).toEqual([{ kind: 'handleDragEnd', x: 80, y: 55, target: LIGHT }]);
  });

  it('quick touch tap emits tap with the light target', () => {
    const a = createGestureArbiter(hitTest);
    expect(a.down(touch(1, 50, 50, 0))).toEqual([]);
    expect(a.up(touch(1, 52, 51, 80))).toEqual([{ kind: 'tap', x: 52, y: 51, type: 'touch' }]);
  });

  it('holding still on a light never long-presses into a contextMenu', () => {
    const a = createGestureArbiter(hitTest);
    expect(a.down(touch(1, 50, 50, 0))).toEqual([]);
    expect(a.tick(LONG_PRESS_MS - 1)).toEqual([]);
    expect(a.tick(LONG_PRESS_MS)).toEqual([]);
    expect(a.tick(LONG_PRESS_MS + 500)).toEqual([]);
    // The later drag still aims the light.
    expect(kinds(a.move(touch(1, 50, 50 + TAP_SLOP_PX + 2, LONG_PRESS_MS + 600)))).toEqual([
      'handleDragStart',
      'handleDrag',
    ]);
    expect(kinds(a.up(touch(1, 50, 50 + TAP_SLOP_PX + 2, LONG_PRESS_MS + 620)))).toEqual(['handleDragEnd']);
  });

  it('a second touch during a light drag ends it cleanly and starts panZoom', () => {
    const a = createGestureArbiter(hitTest);
    a.down(touch(1, 50, 50, 0));
    a.move(touch(1, 80, 50, 20)); // dragLight handle drag in progress
    const onSecondDown = a.down(touch(2, 150, 50, 40));
    expect(onSecondDown).toEqual([{ kind: 'handleDragCancel', target: LIGHT }]);
    // The first finger now drives the pinch, never the light.
    const next = a.move(touch(1, 90, 50, 60));
    expect(kinds(next)).toEqual(['panZoom']);
    expect(a.up(touch(2, 150, 50, 80))).toEqual([]);
    expect(a.up(touch(1, 90, 50, 90))).toEqual([]);
  });

  it('a second touch before the drag starts turns into panZoom without a handle drag', () => {
    const a = createGestureArbiter(hitTest);
    a.down(touch(1, 50, 50, 0));
    expect(a.down(touch(2, 150, 50, 20))).toEqual([]);
    // Held for the tap window first, so a two-finger tap could still resolve.
    expect(a.move(touch(1, 45, 50, 200))).toEqual([]);
    expect(kinds(a.move(touch(1, 40, 50, 400)))).toEqual(['panZoom']);
  });

  it('two-finger tap still undoes over a light', () => {
    const a = createGestureArbiter(hitTest);
    expect(a.down(touch(1, 50, 50, 0))).toEqual([]);
    expect(a.down(touch(2, 60, 50, 20))).toEqual([]);
    expect(a.up(touch(1, 52, 51, 120))).toEqual([]);
    expect(a.up(touch(2, 60, 50, 140))).toEqual([{ kind: 'undo' }]);
  });

  it('three-finger tap still redoes over a light', () => {
    const a = createGestureArbiter(hitTest);
    a.down(touch(1, 50, 50, 0));
    a.down(touch(2, 60, 50, 10));
    a.down(touch(3, 70, 50, 20));
    expect(a.up(touch(1, 50, 50, 100))).toEqual([]);
    expect(a.up(touch(2, 60, 50, 110))).toEqual([]);
    expect(a.up(touch(3, 70, 50, 120))).toEqual([{ kind: 'redo' }]);
  });
});
