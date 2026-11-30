import type { ReactNode } from 'react';
import { useScene, type Tool } from '../store/sceneStore';
import { frameCharacter, mod, redo, undo } from './actions';
import { IconBody, IconFocus, IconFrame, IconRedo, IconRotate, IconSelect, IconUndo } from './icons';
import { useUi } from './uiStore';

interface IconButtonProps {
  label: string;
  /** Tooltip (desktop hover); defaults to the label. */
  tip?: string;
  onClick: () => void;
  children: ReactNode;
  pressed?: boolean;
  expanded?: boolean;
  disabled?: boolean;
  className?: string;
}

/** 44×44 icon button: aria-label, native tooltip, visible focus ring, clear pressed state. */
export function IconButton({ label, tip, onClick, children, pressed, expanded, disabled, className }: IconButtonProps) {
  return (
    <button
      type="button"
      className={`icon-btn${className ? ` ${className}` : ''}`}
      aria-label={label}
      title={tip ?? label}
      aria-pressed={pressed}
      aria-expanded={expanded}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

const TOOLS: { tool: Tool; label: string; key: string; icon: ReactNode }[] = [
  { tool: 'select', label: 'Select tool', key: 'V', icon: <IconSelect /> },
  { tool: 'rotate', label: 'Rotate tool', key: 'R', icon: <IconRotate /> },
];

/** The shared action set: tools, history, view. */
function ToolGroups() {
  const tool = useScene((s) => s.tool);
  const setTool = useScene((s) => s.setTool);
  const canUndo = useScene((s) => s.canUndo);
  const canRedo = useScene((s) => s.canRedo);
  const setFocusMode = useUi((s) => s.setFocusMode);
  return (
    <>
      <div className="tool-group" role="group" aria-label="Tool">
        {TOOLS.map((t) => (
          <IconButton
            key={t.tool}
            label={t.label}
            tip={`${t.label.replace(' tool', '')} (${t.key})`}
            pressed={tool === t.tool}
            onClick={() => setTool(t.tool)}
          >
            {t.icon}
          </IconButton>
        ))}
      </div>
      <div className="tool-sep" aria-hidden="true" />
      <div className="tool-group" role="group" aria-label="History">
        <IconButton label="Undo" tip={`Undo (${mod('Z')})`} disabled={!canUndo} onClick={undo}>
          <IconUndo />
        </IconButton>
        <IconButton label="Redo" tip={`Redo (${mod('Z', true)})`} disabled={!canRedo} onClick={redo}>
          <IconRedo />
        </IconButton>
      </div>
      <div className="tool-sep" aria-hidden="true" />
      <div className="tool-group" role="group" aria-label="View">
        <IconButton label="Frame character" tip="Frame character (F)" onClick={frameCharacter}>
          <IconFrame />
        </IconButton>
        <IconButton label="Focus mode" tip="Focus mode: hide all panels" onClick={() => setFocusMode(true)}>
          <IconFocus />
        </IconButton>
      </div>
    </>
  );
}

/** Landscape: vertical rail on the left edge, body-panel toggle at the foot. */
export function ToolRail() {
  const panelOpen = useUi((s) => s.panelOpen);
  const setPanelOpen = useUi((s) => s.setPanelOpen);
  return (
    <div className="tool-rail" data-testid="tool-rail" role="toolbar" aria-orientation="vertical" aria-label="Tools">
      <div className="tool-rail-main">
        <ToolGroups />
      </div>
      <IconButton
        label="Body"
        tip={panelOpen ? 'Hide body panel' : 'Show body panel'}
        pressed={panelOpen}
        onClick={() => setPanelOpen(!panelOpen)}
      >
        <IconBody />
      </IconButton>
    </div>
  );
}

/** Portrait / phone: one bar along the bottom edge, above the home indicator. */
export function BottomToolbar() {
  const sheet = useUi((s) => s.sheet);
  const setSheet = useUi((s) => s.setSheet);
  const open = sheet !== 'closed';
  return (
    <div className="bottom-toolbar" data-testid="bottom-toolbar">
      <div className="bottom-toolbar-inner" role="toolbar" aria-label="Tools">
        <ToolGroups />
        <div className="tool-sep" aria-hidden="true" />
        <IconButton
          label="Body"
          tip={open ? 'Hide body sliders' : 'Show body sliders'}
          pressed={open}
          expanded={open}
          onClick={() => setSheet(open ? 'closed' : 'peek')}
        >
          <IconBody />
        </IconButton>
      </div>
    </div>
  );
}
