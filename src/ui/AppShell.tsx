import { useEffect } from 'react';
import { useScene } from '../store/sceneStore';
import { Viewport } from '../viewport/Viewport';
import { getViewportBridge, onViewportContextMenu } from '../viewport/viewportBridge';
import { BottomSheet } from './BottomSheet';
import { ContextMenu } from './ContextMenu';
import { IconExitFocus } from './icons';
import { InspectorPanel, InspectorTabContent, InspectorTabs, TAB_LABELS } from './InspectorPanel';
import { BottomToolbar, IconButton, ToolRail } from './ToolRail';
import { useLayout } from './useLayout';
import { useShortcuts } from './useShortcuts';
import { useUi } from './uiStore';
import './tokens.css';
import './shell.css';

/** Long-press / right-click on the canvas: a joint there gets selected and its menu opens. */
function useJointMenu() {
  useEffect(
    () =>
      onViewportContextMenu(({ x, y, type }) => {
        const vp = getViewportBridge();
        const hit = vp?.pickJointAt(x, y, type);
        // Phase 1 has nothing to offer on empty space.
        if (!vp || !hit) return;
        useScene.getState().select({ objectId: hit.objectId, bone: hit.bone });
        const r = vp.getRect();
        useUi.getState().openMenu({ x: r.left + x, y: r.top + y, objectId: hit.objectId, bone: hit.bone });
      }),
    [],
  );
}

/**
 * The app frame. One stable tree for every layout, so the canvas (and its WebGL context) is never
 * remounted on rotation: wide = rail | canvas | panel; compact = full canvas, bottom toolbar and
 * sheet; focus mode = canvas and one exit button.
 */
export function AppShell() {
  useShortcuts();
  useJointMenu();
  const layout = useLayout();
  const focus = useUi((s) => s.focusMode);
  const setFocus = useUi((s) => s.setFocusMode);
  const panelOpen = useUi((s) => s.panelOpen);
  const activeTab = useUi((s) => s.activeTab);
  const attachingPropId = useUi((s) => s.attachingPropId);
  const setAttachingPropId = useUi((s) => s.setAttachingPropId);
  const objects = useScene((s) => s.doc.objects);
  const attachingProp = attachingPropId ? objects[attachingPropId] : undefined;
  const wide = layout === 'wide';

  return (
    <main
      data-testid="app-shell"
      className="app-shell"
      data-layout={layout}
      data-focus={focus || undefined}
      data-panel={wide && panelOpen && !focus ? 'open' : 'closed'}
    >
      {wide && !focus && <ToolRail />}
      <div className="stage">
        <Viewport />
        {!focus && <h1 className="app-title">RipplePose</h1>}
        {attachingProp && (
          <div className="attach-banner" role="status" data-testid="attach-banner">
            <span className="attach-banner-text">
              Tap a joint to attach <strong>{attachingProp.name}</strong>
            </span>
            <button
              type="button"
              className="btn btn-quiet attach-banner-cancel"
              data-testid="attach-cancel-btn"
              onClick={() => setAttachingPropId(null)}
            >
              Cancel
            </button>
          </div>
        )}
      </div>
      {wide && !focus && <InspectorPanel />}
      {!wide && !focus && (
        <BottomSheet title={TAB_LABELS[activeTab]}>
          <InspectorTabs />
          <InspectorTabContent />
        </BottomSheet>
      )}
      {!wide && !focus && <BottomToolbar />}
      {focus && (
        <IconButton label="Exit focus mode" tip="Exit focus mode (Esc)" className="focus-exit" onClick={() => setFocus(false)}>
          <IconExitFocus />
        </IconButton>
      )}
      <ContextMenu />
    </main>
  );
}
