import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import type { SceneObjectKind } from '../doc/types';
import { useScene } from '../store/sceneStore';
import { FigureIcon, GroupIcon, PawIcon, PropCubeIcon, SceneIcon, StudioIcon } from './icons';
import { ScenePanel } from './ScenePanel';
import { SelectedPanel } from './SelectedPanel';
import { StudioPanel } from './StudioPanel';
import { useUi, type InspectorTab, type TopInspectorTab } from './uiStore';

export const TAB_LABELS: Record<InspectorTab, string> = {
  selected: 'Selected',
  scene: 'Scene',
  studio: 'Studio',
  pose: 'Pose',
  hands: 'Hands',
  library: 'Library',
  body: 'Shape',
};

const TOP_TAB_ORDER: readonly TopInspectorTab[] = ['selected', 'scene', 'studio'];

function selectedTabMeta(kind: SceneObjectKind | undefined): { label: string; Icon: () => ReactNode } {
  switch (kind) {
    case 'character':
      return { label: 'Figure', Icon: FigureIcon };
    case 'prop':
      return { label: 'Prop', Icon: PropCubeIcon };
    case 'animal':
      return { label: 'Animal', Icon: PawIcon };
    case 'group':
      return { label: 'Selected', Icon: GroupIcon };
    default:
      return { label: 'Selected', Icon: FigureIcon };
  }
}

/** Three evenly spaced context-first tabs: Selected (dynamic Figure/Prop/Animal), Scene, Studio. */
export function InspectorTabs() {
  const tab = useUi((s) => s.tab);
  const setTab = useUi((s) => s.setTab);
  const activeKind = useScene((s) => {
    const id = s.selection?.objectId ?? s.activeObjectId ?? s.doc.order[0];
    return id ? s.doc.objects[id]?.kind : undefined;
  });

  const selectedMeta = selectedTabMeta(activeKind);
  const tabs: readonly { id: TopInspectorTab; label: string; Icon: () => ReactNode }[] = [
    { id: 'selected', label: selectedMeta.label, Icon: selectedMeta.Icon },
    { id: 'scene', label: 'Scene', Icon: SceneIcon },
    { id: 'studio', label: 'Studio', Icon: StudioIcon },
  ];

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const idx = TOP_TAB_ORDER.indexOf(tab);
    const step = e.key === 'ArrowRight' ? 1 : -1;
    const next = TOP_TAB_ORDER[(idx + step + TOP_TAB_ORDER.length) % TOP_TAB_ORDER.length]!;
    setTab(next);
    const btn = (e.currentTarget as HTMLElement).querySelector<HTMLElement>(`[data-testid="tab-${next}"]`);
    btn?.focus();
  };

  return (
    <div className="inspector-tabs" role="tablist" aria-label="Inspector sections" onKeyDown={onKeyDown}>
      {tabs.map((item) => {
        const selected = tab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            className="inspector-tab"
            data-testid={`tab-${item.id}`}
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => setTab(item.id)}
          >
            <item.Icon />
            <span>{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** The active top-level inspector tab's body. */
export function InspectorTabContent() {
  const tab = useUi((s) => s.tab);
  switch (tab) {
    case 'scene':
      return <ScenePanel />;
    case 'studio':
      return <StudioPanel />;
    case 'selected':
    default:
      return <SelectedPanel />;
  }
}

/**
 * The Properties inspector. Landscape: docked on the right. Portrait: a glass drawer that slides
 * in from the top-right edge under the top bar. One element for both, so nothing remounts on rotate.
 */
export function InspectorPanel() {
  const open = useUi((s) => s.inspectorOpen);
  const tab = useUi((s) => s.tab);
  const activeKind = useScene((s) => {
    const id = s.selection?.objectId ?? s.activeObjectId ?? s.doc.order[0];
    return id ? s.doc.objects[id]?.kind : undefined;
  });
  const label = tab === 'selected' ? selectedTabMeta(activeKind).label : TAB_LABELS[tab];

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
      </div>
      <div className="panel-scroll" role="tabpanel" aria-label={label}>
        <InspectorTabContent />
      </div>
    </aside>
  );
}
