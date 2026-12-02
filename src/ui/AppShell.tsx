import { useEffect, useRef, useState, type DragEvent } from 'react';
import { shouldAutoShowWelcome } from '../platform/onboarding';
import { useProjects } from '../persist/projects';
import { useScene } from '../store/sceneStore';
import { Viewport } from '../viewport/Viewport';
import { getViewportBridge, onViewportContextMenu } from '../viewport/viewportBridge';
import { AutoRigPanel } from './AutoRigPanel';
import { BottomSheet } from './BottomSheet';
import { ContextMenu } from './ContextMenu';
import { ExportModal } from './ExportModal';
import { HelpModal } from './HelpModal';
import { IconExitFocus, ProjectsIcon, SettingsIcon } from './icons';
import { ImportDialog } from './ImportDialog';
import { InspectorPanel, InspectorTabContent, InspectorTabs, TAB_LABELS } from './InspectorPanel';
import { ProjectsModal } from './ProjectsModal';
import { SettingsModal } from './SettingsModal';
import { BottomToolbar, IconButton, ToolRail } from './ToolRail';
import { WeightPaintBar } from './WeightPaintBar';
import { WelcomeModal } from './WelcomeModal';
import { matchShotToFreeAction, setCameraModeAction } from './actions';
import { importModelFileAction } from './importActions';
import { importProjectFileAction, openProjectsModalAction } from './projectActions';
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
  useEffect(() => {
    if (shouldAutoShowWelcome()) {
      useUi.getState().setWelcomeModalOpen(true);
    }
  }, []);
  const layout = useLayout();
  const focus = useUi((s) => s.focusMode);
  const setFocus = useUi((s) => s.setFocusMode);
  const panelOpen = useUi((s) => s.panelOpen);
  const activeTab = useUi((s) => s.activeTab);
  const attachingPropId = useUi((s) => s.attachingPropId);
  const setAttachingPropId = useUi((s) => s.setAttachingPropId);
  const canvasTool = useUi((s) => s.canvasTool);
  const setCanvasTool = useUi((s) => s.setCanvasTool);
  const selectedLightId = useUi((s) => s.selectedLightId);
  const cameraMode = useUi((s) => s.cameraMode);
  const objects = useScene((s) => s.doc.objects);
  const lights = useScene((s) => s.doc.lighting.lights);
  const projects = useProjects((s) => s.projects);
  const activeProjectId = useProjects((s) => s.activeId);
  const activeProjectName = projects.find((p) => p.id === activeProjectId)?.name ?? 'Untitled Scene';
  const attachingProp = attachingPropId ? objects[attachingPropId] : undefined;
  const activeLight = lights.find((l) => l.id === selectedLightId) ?? lights[0];
  const wide = layout === 'wide';

  const [dragActive, setDragActive] = useState(false);
  const dragDepth = useRef(0);

  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes('Files');

  const onDragEnter = (e: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth.current += 1;
    setDragActive(true);
  };

  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const onDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(e)) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragActive(false);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepth.current = 0;
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    if (file.name.toLowerCase().endsWith('.ripplepose')) {
      void importProjectFileAction(file);
    } else {
      void importModelFileAction(file);
    }
  };

  return (
    <main
      data-testid="app-shell"
      className="app-shell"
      data-layout={layout}
      data-focus={focus || undefined}
      data-panel={wide && panelOpen && !focus ? 'open' : 'closed'}
    >
      {wide && !focus && <ToolRail />}
      <div
        className="stage"
        onDragEnter={onDragEnter}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        <Viewport />
        {dragActive && (
          <div className="stage-drop-overlay" data-testid="stage-drop-overlay" aria-hidden="true">
            <span>Drop 3D model or .ripplepose file to open</span>
          </div>
        )}
        {!focus && (
          <div className="stage-topbar">
            <h1 className="sr-only">RipplePose</h1>
            <button
              type="button"
              className="projects-pill"
              data-testid="btn-projects"
              title="Projects"
              aria-label={`Projects: ${activeProjectName}`}
              onClick={() => openProjectsModalAction()}
            >
              <ProjectsIcon />
              <span className="projects-pill-name">{activeProjectName}</span>
            </button>
            <button
              type="button"
              className="topbar-icon-pill"
              data-testid="btn-settings"
              aria-label="Settings"
              title="Settings"
              onClick={() => useUi.getState().setSettingsModalOpen(true)}
            >
              <SettingsIcon />
            </button>
          </div>
        )}
        {attachingProp && (
          <div className="attach-banner" role="status" aria-live="polite" data-testid="attach-banner">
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
        {!attachingProp && canvasTool === 'dragLight' && (
          <div className="attach-banner" role="status" aria-live="polite" data-testid="banner-drag-light">
            <span className="attach-banner-text">
              Drag on figure to aim <strong>{activeLight?.name ?? 'Light'}</strong>
            </span>
            <button
              type="button"
              className="btn btn-quiet attach-banner-cancel"
              onClick={() => setCanvasTool('pose')}
            >
              Done
            </button>
          </div>
        )}
        {!attachingProp && canvasTool === 'tapFocus' && (
          <div className="attach-banner" role="status" aria-live="polite" data-testid="banner-tap-focus">
            <span className="attach-banner-text">Tap on the figure to set focus</span>
            <button
              type="button"
              className="btn btn-quiet attach-banner-cancel"
              onClick={() => setCanvasTool('pose')}
            >
              Cancel
            </button>
          </div>
        )}
        {!attachingProp && canvasTool === 'pose' && cameraMode === 'free' && (
          <div className="attach-banner stage-free-banner" role="status" aria-live="polite" data-testid="banner-free-camera">
            <span className="attach-banner-text">Free Camera</span>
            <button
              type="button"
              className="btn btn-quiet attach-banner-cancel"
              data-testid="btn-back-to-shot"
              onClick={() => setCameraModeAction('shot')}
            >
              Back to Shot
            </button>
            <button
              type="button"
              className="btn btn-accent attach-banner-cancel stage-banner-primary"
              onClick={matchShotToFreeAction}
            >
              Match Shot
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
      <ExportModal />
      <ProjectsModal />
      <ImportDialog />
      <SettingsModal />
      <HelpModal />
      <WelcomeModal />
      <AutoRigPanel />
      <WeightPaintBar />
    </main>
  );
}
