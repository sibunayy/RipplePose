import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { poseIsDefault, RELAXED_POSE } from '../doc/defaults';
import { useScene } from '../store/sceneStore';
import { IconReset } from './icons';
import { useUi } from './uiStore';

/** "leftUpperArm" → "Left upper arm". */
export function boneLabel(bone: string): string {
  const words = bone.replace(/([A-Z])/g, ' $1').toLowerCase().trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const GAP = 12;
const MARGIN = 8;

/** Safe-area insets in px, read through a probe (env() is not readable from script directly). */
function safeInsets() {
  const probe = document.createElement('div');
  probe.style.cssText =
    'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  const r = {
    top: parseFloat(cs.paddingTop) || 0,
    right: parseFloat(cs.paddingRight) || 0,
    bottom: parseFloat(cs.paddingBottom) || 0,
    left: parseFloat(cs.paddingLeft) || 0,
  };
  probe.remove();
  return r;
}

/**
 * Joint menu: opens at the long-press / right-click point, clamped inside the viewport and the
 * safe areas. Closes on an outside tap, Esc, or after an action; focus goes in and comes back.
 */
export function ContextMenu() {
  const menu = useUi((s) => s.menu);
  const close = useUi((s) => s.closeMenu);
  const canReset = useScene((s) =>
    menu ? !poseIsDefault(menu.bone, s.doc.objects[menu.objectId]?.pose[menu.bone]) : false,
  );
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  // Remember what had focus; give it back when the menu closes.
  const returnTo = useRef<Element | null>(null);
  useLayoutEffect(() => {
    if (!menu) return;
    returnTo.current = document.activeElement;
    return () => {
      const el = returnTo.current;
      if (el instanceof HTMLElement && el.isConnected) el.focus();
    };
  }, [menu]);

  // The menu is anchored to a screen point: any layout change (rotation, resize) closes it.
  useEffect(() => {
    if (!menu) return;
    const onLayout = () => close();
    window.addEventListener('resize', onLayout);
    window.addEventListener('orientationchange', onLayout);
    return () => {
      window.removeEventListener('resize', onLayout);
      window.removeEventListener('orientationchange', onLayout);
    };
  }, [menu, close]);

  // Place beside the point (above it first: a finger covers what is below), clamped.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!menu || !el) return setPos(null);
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const vp = document.querySelector('[data-testid="viewport"]')?.getBoundingClientRect() ?? new DOMRect(0, 0, innerWidth, innerHeight);
    const safe = safeInsets();
    const minX = Math.max(vp.left, safe.left) + MARGIN;
    const maxX = Math.min(vp.right, innerWidth - safe.right) - MARGIN - w;
    const minY = Math.max(vp.top, safe.top) + MARGIN;
    const maxY = Math.min(vp.bottom, innerHeight - safe.bottom) - MARGIN - h;
    let top = menu.y - GAP - h;
    if (top < minY) top = menu.y + GAP;
    const left = Math.max(minX, Math.min(maxX, menu.x + GAP));
    setPos({ left, top: Math.max(minY, Math.min(maxY, top)) });
  }, [menu]);

  // Focus the first usable item, or the menu itself when none is.
  useLayoutEffect(() => {
    if (!menu || !pos) return;
    const first = ref.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)');
    (first ?? ref.current)?.focus();
  }, [menu, pos]);

  if (!menu) return null;

  const resetJoint = () => {
    const { objectId, bone } = menu;
    useScene.getState().edit((d) => {
      const o = d.objects[objectId];
      if (!o) return;
      const start = RELAXED_POSE[bone];
      if (start) o.pose[bone] = [...start];
      else delete o.pose[bone];
    });
    close();
  };

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key === 'Tab') {
      // Keep focus inside while open.
      e.preventDefault();
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [])];
      if (items.length === 0) return;
      const i = items.indexOf(document.activeElement as HTMLElement);
      const next = e.key === 'ArrowDown' ? i + 1 : i - 1;
      items[(next + items.length) % items.length]!.focus();
    }
  };

  return (
    <>
      <div
        className="menu-backdrop"
        data-testid="menu-backdrop"
        onPointerDown={(e) => {
          // No compatibility mousedown: it would pull focus away from where close() returns it.
          e.preventDefault();
          close();
        }}
        onContextMenu={(e) => e.preventDefault()}
      />
      <div
        ref={ref}
        className="context-menu"
        role="menu"
        aria-label={`${boneLabel(menu.bone)} joint`}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: -9999 }}
      >
        <div className="menu-heading" aria-hidden="true">
          {boneLabel(menu.bone)}
        </div>
        <button type="button" role="menuitem" className="menu-item" disabled={!canReset} onClick={resetJoint}>
          <IconReset />
          <span>Reset joint</span>
        </button>
      </div>
    </>
  );
}
