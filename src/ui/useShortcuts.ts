import { useEffect } from 'react';
import { useScene } from '../store/sceneStore';
import { frameCharacter, redo, undo } from './actions';
import { useUi } from './uiStore';

const NON_TEXT_INPUTS = new Set(['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color']);
const NAV_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

/** True when the key belongs to the focused control rather than to the app. */
function ownedByControl(e: KeyboardEvent): boolean {
  const t = e.target;
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return true;
  if (t instanceof HTMLInputElement) {
    if (!NON_TEXT_INPUTS.has(t.type)) return true;
    // Sliders keep their arrows (and Delete, which resets them).
    if (t.type === 'range' && (NAV_KEYS.has(e.key) || e.key === 'Delete' || e.key === 'Backspace')) return true;
  }
  return false;
}

/**
 * The one app-wide keyboard listener: Ctrl/⌘+Z undo, Ctrl/⌘+Shift+Z or Ctrl+Y redo, F frame,
 * Esc deselect (then leave focus mode), R rotate tool, V select tool.
 */
export function useShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || ownedByControl(e)) return;
      const key = e.key.toLowerCase();
      const cmd = e.ctrlKey || e.metaKey;
      const s = useScene.getState();
      if (cmd && !e.altKey) {
        if (key === 'z') {
          e.preventDefault();
          if (e.shiftKey) redo();
          else undo();
        } else if (key === 'y' && e.ctrlKey && !e.shiftKey) {
          e.preventDefault();
          redo();
        }
        return;
      }
      if (e.altKey || e.metaKey || e.ctrlKey) return;
      switch (key) {
        case 'f':
          if (frameCharacter()) e.preventDefault();
          break;
        case 'escape': {
          const ui = useUi.getState();
          if (ui.menu) ui.closeMenu();
          else if (s.selection) s.select(null);
          else if (ui.focusMode) ui.setFocusMode(false);
          break;
        }
        case 'r':
          s.setTool('rotate');
          break;
        case 'v':
          s.setTool('select');
          break;
        default:
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
