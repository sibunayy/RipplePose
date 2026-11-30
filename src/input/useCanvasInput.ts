import { useEffect, useRef } from 'react';
import type { GestureArbiter, Intent, PointerSample } from './gestureArbiter';

/** The intent shape for one kind (members whose `kind` is a union, like the handle drags, included). */
type IntentOf<K extends Intent['kind']> = Intent extends infer I
  ? I extends { kind: infer KK }
    ? K extends KK
      ? Omit<I, 'kind'> & { kind: K }
      : never
    : never
  : never;

/** One function per intent kind: the single wiring point for everything the arbiter resolves. */
export type IntentHandlers = { [K in Intent['kind']]: (intent: IntentOf<K>) => void } & {
  /** Every gesture pointer is up (or the wheel has been quiet for WHEEL_SETTLE_MS). */
  gestureEnd: () => void;
};

export const WHEEL_SETTLE_MS = 150;

const BLOCK_STYLE: Record<string, string> = {
  'touch-action': 'none',
  'user-select': 'none',
  '-webkit-user-select': 'none',
  '-webkit-touch-callout': 'none',
  'overscroll-behavior': 'none',
};

/** Applies the blocking styles and returns a function restoring the element's previous inline values. */
function applyBlockStyle(el: HTMLElement): () => void {
  const prev = Object.keys(BLOCK_STYLE).map((k) => [k, el.style.getPropertyValue(k), el.style.getPropertyPriority(k)] as const);
  for (const [k, v] of Object.entries(BLOCK_STYLE)) el.style.setProperty(k, v);
  return () => {
    for (const [k, v, prio] of prev) {
      if (v) el.style.setProperty(k, v, prio);
      else el.style.removeProperty(k);
    }
  };
}

function pointerType(e: PointerEvent): PointerSample['type'] {
  return e.pointerType === 'pen' || e.pointerType === 'mouse' ? e.pointerType : 'touch';
}

/**
 * Feeds canvas pointer events to the arbiter and dispatches the resulting intents.
 * Also switches off every Safari gesture that would fight ours (page zoom, double-tap zoom,
 * text selection, the callout, rubber-banding and the native context menu).
 */
export function useCanvasInput(
  canvasEl: HTMLCanvasElement | null,
  arbiter: GestureArbiter,
  handlers: IntentHandlers,
): void {
  // Handlers change identity freely; listeners read the latest through a ref.
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    if (!canvasEl) return;
    const canvas = canvasEl;
    const root = document.documentElement;
    const restoreRoot = applyBlockStyle(root);
    const restoreCanvas = applyBlockStyle(canvas);

    const dispatch = (intents: Intent[]) => {
      const h = handlersRef.current;
      for (const i of intents) (h[i.kind] as (i: Intent) => void)(i);
    };
    const sample = (e: PointerEvent, type = pointerType(e)): PointerSample => {
      const r = canvas.getBoundingClientRect();
      return {
        id: e.pointerId,
        type,
        x: e.clientX - r.left,
        y: e.clientY - r.top,
        t: performance.now(),
        buttons: e.buttons,
        pressure: e.pressure,
        isPrimary: e.isPrimary,
      };
    };

    /** Pointers we saw go down and haven't seen end, by id. */
    const owned = new Map<number, PointerSample['type']>();
    const endIfIdle = () => {
      if (owned.size === 0) handlersRef.current.gestureEnd();
    };

    const onDown = (e: PointerEvent) => {
      e.preventDefault();
      const type = pointerType(e);
      // Mirror the arbiter's lost-up recovery (it cancels the same pointers when it sees this
      // down), so `owned` can still empty, gestureEnd still fires and the tick loop still stops.
      for (const [id, t] of [...owned]) {
        if (id === e.pointerId || (type === 'touch' ? e.isPrimary && t === 'touch' : t === type)) owned.delete(id);
      }
      owned.set(e.pointerId, type);
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic or already-ended pointers can't be captured; events still reach the canvas.
      }
      dispatch(arbiter.down(sample(e, type)));
      ensureTicking();
    };
    const onMove = (e: PointerEvent) => {
      if (!owned.has(e.pointerId)) return;
      const type = pointerType(e);
      // Coalesced samples keep fast Pencil strokes smooth (Safari batches them per frame).
      const list = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
      if (list.length > 0) for (const c of list) dispatch(arbiter.move(sample(c, type)));
      else dispatch(arbiter.move(sample(e)));
    };
    const onUp = (e: PointerEvent) => {
      if (!owned.delete(e.pointerId)) return;
      dispatch(arbiter.up(sample(e)));
      endIfIdle();
    };
    const onCancel = (e: PointerEvent) => {
      if (!owned.delete(e.pointerId)) return;
      dispatch(arbiter.cancel(e.pointerId));
      endIfIdle();
    };

    let wheelTimer: ReturnType<typeof setTimeout> | undefined;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      dispatch(arbiter.wheel(e.deltaY * scale));
      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => handlersRef.current.gestureEnd(), WHEEL_SETTLE_MS);
    };

    // Long-press needs time to pass without events: tick while any pointer is down.
    let raf = 0;
    const loop = () => {
      raf = 0;
      if (owned.size === 0) return;
      dispatch(arbiter.tick(performance.now()));
      raf = requestAnimationFrame(loop);
    };
    function ensureTicking() {
      if (!raf) raf = requestAnimationFrame(loop);
    }

    const prevent = (e: Event) => e.preventDefault();
    const opts: AddEventListenerOptions = { passive: false };
    canvas.addEventListener('pointerdown', onDown, opts);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onCancel);
    canvas.addEventListener('lostpointercapture', onCancel);
    canvas.addEventListener('wheel', onWheel, opts);
    canvas.addEventListener('contextmenu', prevent);
    canvas.addEventListener('dblclick', prevent);
    canvas.addEventListener('touchstart', prevent, opts);
    canvas.addEventListener('touchmove', prevent, opts);
    // WebKit's proprietary pinch/rotate gesture events would zoom the page.
    for (const g of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(g, prevent, opts);

    return () => {
      canvas.removeEventListener('pointerdown', onDown, opts);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onCancel);
      canvas.removeEventListener('lostpointercapture', onCancel);
      canvas.removeEventListener('wheel', onWheel, opts);
      canvas.removeEventListener('contextmenu', prevent);
      canvas.removeEventListener('dblclick', prevent);
      canvas.removeEventListener('touchstart', prevent, opts);
      canvas.removeEventListener('touchmove', prevent, opts);
      for (const g of ['gesturestart', 'gesturechange', 'gestureend']) document.removeEventListener(g, prevent, opts);
      clearTimeout(wheelTimer);
      if (raf) cancelAnimationFrame(raf);
      for (const id of owned.keys()) dispatch(arbiter.cancel(id));
      owned.clear();
      restoreRoot();
      restoreCanvas();
    };
  }, [canvasEl, arbiter]);
}
