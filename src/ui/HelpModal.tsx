import { useCallback, useMemo, useRef, useState } from 'react';
import { CloseIcon, HelpIcon, KeyboardIcon, TouchIcon } from './icons';
import { useUi } from './uiStore';
import { useDialogFocus } from './useDialogFocus';
import './modals.css';

type HelpTab = 'touch' | 'keyboard';

function isApplePlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.userAgentData?.platform ?? navigator.platform ?? '';
  if (/mac|iphone|ipad|ipod/i.test(platform)) return true;
  return /Macintosh|iPad|iPhone|iPod/i.test(navigator.userAgent);
}

const TOUCH_GESTURES: ReadonlyArray<{ gesture: string; action: string }> = [
  { gesture: '1-finger drag', action: 'Orbit camera (or drag a joint handle to pose)' },
  { gesture: '2-finger pinch & drag', action: 'Zoom and pan camera' },
  { gesture: '2-finger tap', action: 'Undo (up to 500 steps)' },
  { gesture: '3-finger tap', action: 'Redo' },
  { gesture: 'Long-press joint dot', action: 'Quick reset menu (Reset Joint / Limb / Pose)' },
  { gesture: 'Apple Pencil', action: 'Precision posing & pressure-sensitive Skin Weight Brush (palm ignored)' },
  { gesture: 'Drag on figure (Light / Focus)', action: 'Aim selected light or Tap to Focus camera' },
];

export function HelpModal() {
  const open = useUi((s) => s.helpModalOpen);
  const setHelpModalOpen = useUi((s) => s.setHelpModalOpen);

  const [tab, setTab] = useState<HelpTab>('touch');
  const containerRef = useRef<HTMLDivElement>(null);

  const onClose = useCallback(() => {
    setHelpModalOpen(false);
  }, [setHelpModalOpen]);

  useDialogFocus({ open, containerRef, onClose });

  const shortcuts = useMemo(() => {
    const apple = isApplePlatform();
    const mod = apple ? '⌘' : 'Ctrl+';
    const shiftMod = apple ? '⇧⌘' : 'Ctrl+Shift+';
    return [
      { keys: `${mod}Z / ${shiftMod}Z`, action: 'Undo / Redo' },
      { keys: 'Tab', action: 'Toggle IK (drag-to-pose) / FK (rotation rings)' },
      { keys: 'F', action: 'Frame All objects' },
      { keys: 'H', action: 'Toggle Focus mode (hide all UI)' },
      { keys: 'M', action: 'Mirror pose (left ↔ right)' },
      { keys: `${mod}C / ${mod}V`, action: 'Copy / Paste pose' },
      { keys: `${mod}E`, action: 'Open Export sheet' },
      { keys: '?', action: 'Open Gestures & Shortcuts guide' },
      { keys: 'Esc', action: 'Close modal or deselect' },
    ];
  }, []);

  if (!open) return null;

  return (
    <div
      className="rp-modal-backdrop"
      role="presentation"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={containerRef}
        className="rp-modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-modal-title"
        data-testid="help-modal"
      >
        <div className="rp-modal-header">
          <div className="rp-modal-title-wrap">
            <HelpIcon />
            <h2 id="help-modal-title" className="rp-modal-title">
              Gestures &amp; Shortcuts
            </h2>
          </div>
          <button
            type="button"
            className="rp-modal-close"
            aria-label="Close help"
            data-testid="help-modal-close"
            onClick={onClose}
          >
            <CloseIcon />
          </button>
        </div>

        <div className="rp-modal-body">
          <div className="rp-modal-tabs" role="tablist" aria-label="Help sections">
            <button
              id="help-tab-touch-btn"
              type="button"
              role="tab"
              aria-selected={tab === 'touch'}
              aria-controls="help-panel-touch"
              className="rp-modal-tab"
              data-testid="help-tab-touch"
              onClick={() => setTab('touch')}
            >
              <TouchIcon />
              <span>Touch &amp; Pencil</span>
            </button>
            <button
              id="help-tab-keyboard-btn"
              type="button"
              role="tab"
              aria-selected={tab === 'keyboard'}
              aria-controls="help-panel-keyboard"
              className="rp-modal-tab"
              data-testid="help-tab-keyboard"
              onClick={() => setTab('keyboard')}
            >
              <KeyboardIcon />
              <span>Keyboard Shortcuts</span>
            </button>
          </div>

          {tab === 'touch' ? (
            <div id="help-panel-touch" role="tabpanel" aria-labelledby="help-tab-touch-btn">
              <ul className="rp-guide-list">
                {TOUCH_GESTURES.map((item) => (
                  <li key={item.gesture} className="rp-guide-row">
                    <span className="rp-guide-action">{item.action}</span>
                    <span className="rp-kbd">{item.gesture}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div id="help-panel-keyboard" role="tabpanel" aria-labelledby="help-tab-keyboard-btn">
              <ul className="rp-guide-list">
                {shortcuts.map((item) => (
                  <li key={item.keys} className="rp-guide-row">
                    <span className="rp-guide-action">{item.action}</span>
                    <kbd className="rp-kbd">{item.keys}</kbd>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
