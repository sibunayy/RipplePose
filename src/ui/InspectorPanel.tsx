import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { useScene } from '../store/sceneStore';
import { BodyControls } from './BodyPanel';
import { HandsPanel } from './HandsPanel';
import { BodyIcon, HandIcon, IconPanelClose, LibraryIcon, PoseIcon, SceneIcon, StudioIcon } from './icons';
import { LibraryPanel } from './LibraryPanel';
import { PosePanel } from './PosePanel';
import { ScenePanel } from './ScenePanel';
import { StudioPanel } from './StudioPanel';
import { IconButton } from './ToolRail';
import { useUi, type InspectorTab } from './uiStore';

export const TAB_LABELS: Record<InspectorTab, string> = {
  scene: 'Scene',
  pose: 'Pose',
  hands: 'Hands',
  library: 'Library',
  body: 'Body',
  studio: 'Studio',
};

const TABS: readonly { id: InspectorTab; label: string; Icon: () => ReactNode }[] = [
  { id: 'scene', label: 'Scene', Icon: SceneIcon },
  { id: 'pose', label: 'Pose', Icon: PoseIcon },
  { id: 'hands', label: 'Hands', Icon: HandIcon },
  { id: 'library', label: 'Library', Icon: LibraryIcon },
  { id: 'body', label: 'Body', Icon: BodyIcon },
  { id: 'studio', label: 'Studio', Icon: StudioIcon },
];

/** Five-section switcher shared by the wide right panel and the compact bottom sheet. */
export function InspectorTabs() {
  const activeTab = useUi((s) => s.activeTab);
  const setActiveTab = useUi((s) => s.setActiveTab);

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const idx = TABS.findIndex((t) => t.id === activeTab);
    const step = e.key === 'ArrowRight' ? 1 : -1;
    const next = TABS[(idx + step + TABS.length) % TABS.length]!;
    setActiveTab(next.id);
    const btn = (e.currentTarget as HTMLElement).querySelector<HTMLElement>(`[data-testid="tab-${next.id}"]`);
    btn?.focus();
  };

  return (
    <div className="inspector-tabs" role="tablist" aria-label="Inspector sections" onKeyDown={onKeyDown}>
      {TABS.map((tab) => {
        const selected = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            className="inspector-tab"
            data-testid={`tab-${tab.id}`}
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => setActiveTab(tab.id)}
          >
            <tab.Icon />
            <span>{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Active inspector tab body, shared by the wide right panel and the compact bottom sheet. */
export function InspectorTabContent() {
  const activeTab = useUi((s) => s.activeTab);
  switch (activeTab) {
    case 'scene':
      return <ScenePanel />;
    case 'pose':
      return <PosePanel />;
    case 'hands':
      return <HandsPanel />;
    case 'library':
      return <LibraryPanel />;
    case 'body':
      return <BodyControls />;
    case 'studio':
      return <StudioPanel />;
  }
}

/** Landscape right panel (320px), hosting the Scene, Pose, Hands, Library and Body tabs. */
export function InspectorPanel() {
  const open = useUi((s) => s.panelOpen);
  const setOpen = useUi((s) => s.setPanelOpen);
  const activeTab = useUi((s) => s.activeTab);
  const name = useScene((s) => {
    const id = s.selection?.objectId ?? s.activeObjectId ?? s.doc.order[0];
    return id ? s.doc.objects[id]?.name : undefined;
  });

  return (
    <aside
      className="side-panel"
      data-testid="inspector-panel"
      data-open={open}
      aria-label={TAB_LABELS[activeTab]}
      inert={!open}
    >
      <div
        data-testid="body-panel"
        style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, width: '100%' }}
      >
        <header className="panel-header">
          <div className="panel-title">
            <h2>{TAB_LABELS[activeTab]}</h2>
            {name && <span className="panel-subtitle">{name}</span>}
          </div>
          <IconButton label="Hide panel" tip="Hide inspector panel" onClick={() => setOpen(false)}>
            <IconPanelClose />
          </IconButton>
        </header>
        <div style={{ padding: '0 var(--space-4)' }}>
          <InspectorTabs />
        </div>
        <div className="panel-scroll" role="tabpanel" aria-label={TAB_LABELS[activeTab]}>
          <InspectorTabContent />
        </div>
      </div>
    </aside>
  );
}
