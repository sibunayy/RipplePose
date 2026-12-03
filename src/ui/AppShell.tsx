import { useEffect, useRef, useState, useSyncExternalStore, type DragEvent } from 'react';
import { shouldAutoShowWelcome } from '../platform/onboarding';
import { useQuality } from '../platform/quality';
import { useProjects } from '../persist/projects';
import { useScene } from '../store/sceneStore';
import { Viewport } from '../viewport/Viewport';
import { getViewportBridge, onViewportContextMenu } from '../viewport/viewportBridge';
import { AutoRigPanel } from './AutoRigPanel';
import { ContextMenu } from './ContextMenu';
import { ExportModal } from './ExportModal';
import { HelpModal } from './HelpModal';
import {
  ExportLayersIcon,
  IconExitFocus,
  IconInspectDrawer,
  IconWorkFast,
  ProjectsIcon,
  SettingsIcon,
} from './icons';
import { ImportDialog } from './ImportDialog';
import { InspectorPanel } from './InspectorPanel';
import { ProjectsModal } from './ProjectsModal';
import { SettingsModal } from './SettingsModal';
import { IconButton, ToolRail } from './ToolRail';
import { WeightPaintBar } from './WeightPaintBar';
import { WelcomeModal } from './WelcomeModal';
import { matchShotToFreeAction, setCameraModeAction } from './actions';
import { importModelFileAction } from './importActions';
import { importProjectFileAction, openProjectsModalAction } from './projectActions';
import { useShortcuts } from './useShortcuts';
import { PORTRAIT_MAX_WIDTH, useUi } from './uiStore';
import './tokens.css';
import './shell.css';
import './controls.css';

const PORTRAIT_QUERY = `(max-width: ${PORTRAIT_MAX_WIDTH}px), (orientation: portrait)`;

function subscribePortrait(cb: () => void) {
  const mq = window.matchMedia(PORTRAIT_QUERY);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
}

/** True at iPad-portrait and phone widths, where the inspector is a slide-in drawer. */
function usePortrait(): boolean {
  return useSyncExternalStore(
    subscribePortrait,
    () => window.matchMedia(PORTRAIT_QUERY).matches,
    () => false,
  );
}

/**
 * In portrait the drawer starts collapsed, and tapping a model or joint on the canvas slides it
 * out. Whenever a different object becomes active, switch the inspector straight to the Selected
 * tab so Props, Animals, and Figures immediately reveal their dedicated controls. The first value
 * seen on load is only recorded, so a fresh page load never auto-opens the drawer.
 */
function useAutoOpenInspectorOnSelect() {
  const activeId = useScene((s) => s.selection?.objectId ?? s.activeObjectId ?? '');
  const selectionKey = useScene((s) =>
    s.selection ? `${s.selection.objectId}:${s.selection.bone}` : (s.activeObjectId ?? ''),
  );
  const previousKey = useRef<string | null>(null);
  const previousActive = useRef<string | null>(null);
  useEffect(() => {
    const beforeKey = previousKey.current;
    const beforeActive = previousActive.current;
    previousKey.current = selectionKey;
    previousActive.current = activeId;
    if (beforeKey === null || selectionKey === '' || selectionKey === beforeKey) return;
    const ui = useUi.getState();
    const organizingLayers = ui.tab === 'scene' && ui.sceneSubTab === 'layers';
    if (beforeActive !== null && activeId !== '' && activeId !== beforeActive && !organizingLayers) {
      ui.setTab('selected');
    }
    if (!ui.focusMode && window.matchMedia(PORTRAIT_QUERY).matches) ui.setInspectorOpen(true);
  }, [activeId, selectionKey]);
}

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
 * remounted on rotation: a slim top bar and pose rail float over the canvas, and the Properties
 * inspector is docked on the right in landscape or slides in from the top-right in portrait.
 * Focus mode is the canvas and one exit button.
 */
export function AppShell() {
  useShortcuts();
  useJointMenu();
  useAutoOpenInspectorOnSelect();
  useEffect(() => {
    if (shouldAutoShowWelcome()) {
      useUi.getState().setWelcomeModalOpen(true);
    }
  }, []);
  const portrait = usePortrait();
  const layout = portrait ? 'compact' : 'wide';
  const focus = useUi((s) => s.focusMode);
  const setFocus = useUi((s) => s.setFocusMode);
  const inspectorOpen = useUi((s) => s.inspectorOpen);
  const setInspectorOpen = useUi((s) => s.setInspectorOpen);
  const workMode = useQuality((s) => s.workMode);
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
      data-inspector={inspectorOpen && !focus ? 'open' : 'closed'}
    >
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
            <div className="topbar-cluster topbar-cluster--left">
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
            <div className="topbar-cluster topbar-cluster--right">
              <button
                type="button"
                className="topbar-btn"
                data-testid="btn-work-mode"
                data-work={workMode}
                aria-pressed={workMode}
                aria-label={workMode ? 'Work mode (fast, low quality)' : 'Preview quality'}
                title={
                  workMode
                    ? 'Fast Work mode (Low quality) — tap for Full Preview'
                    : 'Full Preview quality — tap for Fast Work mode'
                }
                onClick={() => useQuality.getState().toggleWorkMode()}
              >
                <IconWorkFast />
                <span className="topbar-btn-label topbar-btn-label--work">{workMode ? 'Work' : 'Preview'}</span>
              </button>
              <button
                type="button"
                className="topbar-btn"
                data-testid="btn-export"
                aria-label="Export PSD, ZIP & Layers"
                title="Export PSD, ZIP & Layers"
                onClick={() => useUi.getState().setExportModalOpen(true)}
              >
                <ExportLayersIcon />
                <span className="topbar-btn-label">Export</span>
              </button>
              <button
                type="button"
                className="topbar-btn inspector-toggle"
                data-testid="inspector-toggle"
                aria-pressed={inspectorOpen}
                aria-expanded={inspectorOpen}
                aria-label={inspectorOpen ? 'Hide properties' : 'Show properties'}
                title={inspectorOpen ? 'Hide properties panel' : 'Show properties panel'}
                onClick={() => setInspectorOpen(!inspectorOpen)}
              >
                <IconInspectDrawer />
                <span className="topbar-btn-label">Inspect</span>
              </button>
            </div>
          </div>
        )}
        {!focus && <ToolRail />}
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
      {!focus && <InspectorPanel />}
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
