import type { Page } from '@playwright/test';

export type Pt = { x: number; y: number };
type PType = 'touch' | 'pen' | 'mouse';

/**
 * Synthetic PointerEvents dispatched on the viewport canvas from inside the page, so the same
 * helpers drive Chromium and WebKit (Playwright's touchscreen API has no multi-touch).
 * Coordinates are CSS px relative to the canvas' top-left corner.
 */
export interface Step {
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel';
  id: number;
  pointerType: PType;
  x: number;
  y: number;
  /** Wait this many animation frames after dispatching. */
  frames?: number;
  buttons?: number;
}

export async function dispatchSteps(page: Page, steps: Step[]): Promise<void> {
  await page.evaluate(async (steps) => {
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="viewport"] canvas');
    if (!canvas) throw new Error('viewport canvas not found');
    const r = canvas.getBoundingClientRect();
    const frame = () => new Promise<void>((res) => requestAnimationFrame(() => res()));
    const primary = new Set<number>();
    for (const s of steps) {
      if (s.type === 'pointerdown' && primary.size === 0) primary.add(s.id);
      const down = s.type === 'pointerdown' || s.type === 'pointermove';
      canvas.dispatchEvent(
        new PointerEvent(s.type, {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerId: s.id,
          pointerType: s.pointerType,
          isPrimary: primary.has(s.id),
          clientX: r.left + s.x,
          clientY: r.top + s.y,
          button: s.type === 'pointermove' ? -1 : 0,
          buttons: down ? (s.buttons ?? 1) : 0,
          pressure: down ? 0.5 : 0,
          width: s.pointerType === 'touch' ? 20 : 1,
          height: s.pointerType === 'touch' ? 20 : 1,
        }),
      );
      if (s.type === 'pointerup' || s.type === 'pointercancel') primary.delete(s.id);
      for (let i = 0; i < (s.frames ?? 0); i++) await frame();
    }
  }, steps);
}

function lerp(a: Pt, b: Pt, k: number): Pt {
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

export async function canvasCenter(page: Page): Promise<Pt> {
  return page.evaluate(() => {
    const c = document.querySelector('[data-testid="viewport"] canvas')!.getBoundingClientRect();
    return { x: c.width / 2, y: c.height / 2 };
  });
}

/**
 * One-finger (or pen) drag from → to in `steps` moves, one frame apart once past the slop.
 *
 * While the pointer is still inside TAP_SLOP_PX (10 px) we wait no frames: on slow
 * software-WebGL CI frames at iPad resolution a single awaited frame can cost more than
 * LONG_PRESS_MS (500 ms), so the arbiter sees a long press and never starts a drag.
 * Past the slop the real intent is already decided, so we resume one frame per move.
 */
export async function touchDrag(page: Page, from: Pt, to: Pt, pointerType: PType = 'touch', steps = 12, id = 11) {
  const pastSlop = (p: Pt) => Math.hypot(p.x - from.x, p.y - from.y) > 10;
  const seq: Step[] = [{ type: 'pointerdown', id, pointerType, ...from, frames: pastSlop(to) ? 0 : 1 }];
  for (let i = 1; i <= steps; i++) {
    const p = lerp(from, to, i / steps);
    seq.push({ type: 'pointermove', id, pointerType, ...p, frames: pastSlop(p) ? 1 : 0 });
  }
  seq.push({ type: 'pointerup', id, pointerType, ...to, frames: 1 });
  await dispatchSteps(page, seq);
}

/** n fingers down and up together, without moving: 2 → undo, 3 → redo. */
export async function multiTap(page: Page, n: number, at?: Pt) {
  const c = at ?? (await canvasCenter(page));
  const pts = Array.from({ length: n }, (_, i) => ({ x: c.x + (i - (n - 1) / 2) * 60, y: c.y + 80 }));
  const seq: Step[] = [
    ...pts.map((p, i): Step => ({ type: 'pointerdown', id: 21 + i, pointerType: 'touch', ...p })),
    ...pts.map((p, i): Step => ({ type: 'pointerup', id: 21 + i, pointerType: 'touch', ...p })),
  ];
  seq[seq.length - 1]!.frames = 1;
  await dispatchSteps(page, seq);
}

/** Two-finger horizontal pinch about `center`, finger gap startGap → endGap px. */
export async function pinch(page: Page, center: Pt, startGap: number, endGap: number, steps = 12) {
  const at = (gap: number) => [
    { x: center.x - gap / 2, y: center.y },
    { x: center.x + gap / 2, y: center.y },
  ];
  const [a0, b0] = at(startGap);
  const seq: Step[] = [
    { type: 'pointerdown', id: 31, pointerType: 'touch', ...a0! },
    { type: 'pointerdown', id: 32, pointerType: 'touch', ...b0!, frames: 1 },
  ];
  for (let i = 1; i <= steps; i++) {
    const [a, b] = at(startGap + ((endGap - startGap) * i) / steps);
    seq.push({ type: 'pointermove', id: 31, pointerType: 'touch', ...a! });
    seq.push({ type: 'pointermove', id: 32, pointerType: 'touch', ...b!, frames: 1 });
  }
  const [a1, b1] = at(endGap);
  seq.push({ type: 'pointerup', id: 31, pointerType: 'touch', ...a1! });
  seq.push({ type: 'pointerup', id: 32, pointerType: 'touch', ...b1!, frames: 1 });
  await dispatchSteps(page, seq);
}

/** A single quick tap at a canvas point. */
export async function tap(page: Page, at: Pt, pointerType: PType = 'touch') {
  await dispatchSteps(page, [
    { type: 'pointerdown', id: 41, pointerType, ...at },
    { type: 'pointerup', id: 41, pointerType, ...at, frames: 1 },
  ]);
}
