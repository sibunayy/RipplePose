import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { useScene } from '../store/sceneStore';
import { BodyPanel } from './BodyPanel';
import { BodyIcon, PoseIcon, SceneIcon, StudioIcon } from './icons';
import { PosePanel } from './PosePanel';
import { ScenePanel } from './ScenePanel';
import { StudioPanel } from './StudioPanel';
import { useUi, type InspectorTab } from './uiStore';

export const TAB_LABELS: Record<InspectorTab, string> = {
  scene: 'Scene',
  pose: 'Pose',
  hands: 'Hands',
  library: 'Library',
  body: 'Body',
  studio: 'Studio',
};

type WorkflowTab = 'pose' | 'body' | 'scene' | 'studio';

const TABS: readonly { id: WorkflowTab; label: string; Icon: () => ReactNode }[] = [
  { id: 'pose', label: 'Pose', Icon: PoseIcon },
  { id: 'body', label: 'Body', Icon: BodyIcon },
  { id: 'scene', label: 'Scene', Icon: SceneIcon },
  { id: 'studio', label: 'Studio', Icon: StudioIcon },
];

/** Four evenly spaced workflow tabs: Pose (with Controls | Library | Hands inside), Body, Scene, Studio. */
export function InspectorTabs() {
  const activeTab = useUi((s) => s.activeTab);
  const setActiveTab = useUi((s) => s.setActiveTab);
  // 'hands' / 'library' are folded into Pose by the store, but stay safe if one slips through.
  const current: WorkflowTab = activeTab === 'hands' || activeTab === 'library' ? 'pose' : activeTab;

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const idx = TABS.findIndex((t) => t.id === current);
    const step = e.key === 'ArrowRight' ? 1 : -1;
    const next = TABS[(idx + step + TABS.length) % TABS.length]!;
    setActiveTab(next.id);
    const btn = (e.currentTarget as HTMLElement).querySelector<HTMLElement>(`[data-testid="tab-${next.id}"]`);
    btn?.focus();
  };

  return (
    <div className="inspector-tabs" role="tablist" aria-label="Inspector sections" onKeyDown={onKeyDown}>
      {TABS.map((tab) => {
        const selected = current === tab.id;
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

/** The active workflow tab's body. */
export function InspectorTabContent() {
  const activeTab = useUi((s) => s.activeTab);
  switch (activeTab) {
    case 'scene':
      return <ScenePanel />;
    case 'body':
      return <BodyPanel />;
    case 'studio':
      return <StudioPanel />;
    case 'pose':
    case 'hands':
    case 'library':
      return <PosePanel />;
  }
}

/**
 * The Properties inspector. Landscape: docked on the right (300px). Portrait: a drawer that slides
 * in from the top-right edge under the top bar. One element for both, so nothing remounts on rotate.
 */
export function InspectorPanel() {
  const open = useUi((s) => s.inspectorOpen);
  const activeTab = useUi((s) => s.activeTab);
  const name = useScene((s) => {
    const id = s.selection?.objectId ?? s.activeObjectId ?? s.doc.order[0];
    return id ? s.doc.objects[id]?.name : undefined;
  });
  const label = TAB_LABELS[activeTab === 'hands' || activeTab === 'library' ? 'pose' : activeTab];

  return (
    <aside
      className="inspector-drawer"
      data-testid="inspector-panel"
      data-open={open}
      aria-label="Properties"
      inert={!open}
    >
      <div className="inspector-head">
        <InspectorTabs />
        {name && <p className="inspector-name">{name}</p>}
      </div>
      <div className="panel-scroll" role="tabpanel" aria-label={label}>
        <InspectorTabContent />
      </div>
    </aside>
  );
}
