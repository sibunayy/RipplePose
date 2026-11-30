import { useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { IconClose } from './icons';
import { IconButton } from './ToolRail';
import { SHEET_SNAP, useUi, type SheetSnap } from './uiStore';

/** px/ms: a flick faster than this moves one snap in its direction. */
const FLICK_V = 0.5;
/** Below this share of the available height a release closes the sheet. */
const CLOSE_BELOW = 0.2;

type Drag = { id: number; startY: number; startH: number; avail: number; lastY: number; lastT: number; v: number };

/**
 * Portrait / phone sheet above the bottom toolbar, with 35% and 85% snap points.
 * Drag the header (or flick) to resize, swipe down to close; the handle button toggles the snaps.
 */
export function BottomSheet({ title, children }: { title: string; children: ReactNode }) {
  const snap = useUi((s) => s.sheet);
  const setSnap = useUi((s) => s.setSheet);
  const ref = useRef<HTMLElement>(null);
  const drag = useRef<Drag | null>(null);
  /** Live height while the finger is down (px), else null (CSS snap height). */
  const [liveH, setLiveHState] = useState<number | null>(null);
  // Mirrors liveH for handlers that run before React re-renders (fast moves, then the up).
  const liveRef = useRef<number | null>(null);
  const setLiveH = (h: number | null) => {
    liveRef.current = h;
    setLiveHState(h);
  };
  const open = snap !== 'closed';

  /** Set when a drag ends on the handle, so its trailing click does not toggle as well. */
  const suppressClick = useRef(false);

  const finish = (d: Drag) => {
    const h = liveRef.current;
    if (h === null) return;
    suppressClick.current = true;
    setTimeout(() => (suppressClick.current = false), 0);
    const share = h / d.avail;
    let next: SheetSnap;
    if (d.v > FLICK_V) next = snap === 'full' && share > SHEET_SNAP.peek ? 'peek' : 'closed';
    else if (d.v < -FLICK_V) next = 'full';
    else if (share < CLOSE_BELOW) next = 'closed';
    else next = Math.abs(share - SHEET_SNAP.peek) < Math.abs(share - SHEET_SNAP.full) ? 'peek' : 'full';
    setLiveH(null);
    setSnap(next);
  };

  const onDown = (e: ReactPointerEvent) => {
    if (e.button !== 0 || drag.current || (e.target as HTMLElement).closest('[data-no-drag]')) return;
    const el = ref.current;
    if (!el?.offsetParent) return;
    // The sheet's bottom edge is the toolbar's top: everything above it is available. Layout
    // offsets, not the client rect, so a grab during the open/close slide (a transform) measures
    // the same space.
    const avail = el.offsetTop + el.offsetHeight;
    const d: Drag = { id: e.pointerId, startY: e.clientY, startH: el.offsetHeight, avail, lastY: e.clientY, lastT: e.timeStamp, v: 0 };
    drag.current = d;

    // Window listeners follow the pointer off the header without capturing it, so a plain tap
    // still clicks the handle button.
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== d.id) return;
      const dt = ev.timeStamp - d.lastT;
      if (dt > 0) d.v = 0.7 * ((ev.clientY - d.lastY) / dt) + 0.3 * d.v;
      d.lastY = ev.clientY;
      d.lastT = ev.timeStamp;
      // Small moves are taps on the handle, not drags.
      if (liveRef.current === null && Math.abs(ev.clientY - d.startY) <= 6) return;
      setLiveH(Math.max(0, Math.min(d.avail * SHEET_SNAP.full, d.startH - (ev.clientY - d.startY))));
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== d.id) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      drag.current = null;
      if (ev.type === 'pointercancel') setLiveH(null);
      else finish(d);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };

  const style = (liveH !== null ? { height: liveH, transition: 'none' } : undefined) as CSSProperties | undefined;
  return (
    <section
      ref={ref}
      className="bottom-sheet"
      data-testid="bottom-sheet"
      data-snap={snap}
      aria-label={title}
      aria-hidden={!open}
      inert={!open}
      style={style}
    >
      <header
        className="sheet-header"
        onPointerDown={onDown}
      >
        <h2 className="sheet-title">{title}</h2>
        <button
          type="button"
          className="sheet-handle"
          aria-label={snap === 'full' ? 'Shrink sheet' : 'Expand sheet'}
          title={snap === 'full' ? 'Shrink' : 'Expand'}
          onClick={() => {
            if (!suppressClick.current) setSnap(snap === 'full' ? 'peek' : 'full');
          }}
        >
          <span className="sheet-grip" aria-hidden="true" />
        </button>
        <span data-no-drag>
          <IconButton label="Close sheet" onClick={() => setSnap('closed')}>
            <IconClose />
          </IconButton>
        </span>
      </header>
      <div className="sheet-scroll">{children}</div>
    </section>
  );
}
