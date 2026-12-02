import { useRef, type ReactNode } from 'react';
import { useScene } from '../store/sceneStore';
import {
  addCharacterToScene,
  duplicateActiveCharacter,
  frameAll,
  frameCharacter,
  mod,
  redo,
  saveQuickPngAction,
  undo,
} from './actions';
import { importModelFileAction } from './importActions';
import {
  ExportLayersIcon,
  ExportPngIcon,
  FkIcon,
  IconAddFigure,
  IconBody,
  IconDuplicateFigure,
  IconFocus,
  IconFrame,
  IconRedo,
  IconUndo,
  IkIcon,
  ImportModelIcon,
} from './icons';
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
  testId?: string;
}

/** 44×44 icon button: aria-label, native tooltip, visible focus ring, clear pressed state. */
export function IconButton({
  label,
  tip,
  onClick,
  children,
  pressed,
  expanded,
  disabled,
  className,
  testId,
}: IconButtonProps) {
  return (
    <button
      type="button"
      className={`icon-btn${className ? ` ${className}` : ''}`}
      aria-label={label}
      title={tip ?? label}
      aria-pressed={pressed}
      aria-expanded={expanded}
      disabled={disabled}
      data-testid={testId}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/** 1-tap IK / FK posing mode segmented pill. */
function PoseModePill({ compact = false }: { compact?: boolean }) {
  const poseMode = useScene((s) => s.poseMode);
  const setPoseMode = useScene((s) => s.setPoseMode);
  const btnStyle = compact ? { paddingInline: 8 } : undefined;
  return (
    <div className="mode-pill" role="group" aria-label="Posing mode">
      <button
        type="button"
        className="mode-pill-btn"
        data-testid="pose-mode-ik"
        aria-label="IK"
        title="IK — Drag limbs (K)"
        aria-pressed={poseMode === 'ik'}
        style={btnStyle}
        onClick={() => setPoseMode('ik')}
      >
        <IkIcon />
        <span>IK</span>
      </button>
      <button
        type="button"
        className="mode-pill-btn"
        data-testid="pose-mode-fk"
        aria-label="FK"
        title="FK — Rotate joints (R)"
        aria-pressed={poseMode === 'fk'}
        style={btnStyle}
        onClick={() => setPoseMode('fk')}
      >
        <FkIcon />
        <span>FK</span>
      </button>
    </div>
  );
}

/** The shared action set: posing mode, history, view. */
function ToolGroups({ compact = false }: { compact?: boolean }) {
  const canUndo = useScene((s) => s.canUndo);
  const canRedo = useScene((s) => s.canRedo);
  const setFocusMode = useUi((s) => s.setFocusMode);
  const exportingPng = useUi((s) => s.exportingPng);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  return (
    <>
      <input
        ref={importInputRef}
        type="file"
        accept=".glb,.gltf,.vrm,.fbx,.obj"
        style={{ display: 'none' }}
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (!file) return;
          void importModelFileAction(file);
        }}
      />
      <PoseModePill compact={compact} />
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
      <div className="tool-group" role="group" aria-label="Figures">
        <IconButton label="Add figure" tip="Add figure" onClick={() => void addCharacterToScene()}>
          <IconAddFigure />
        </IconButton>
        <IconButton
          label="Import 3D model"
          tip="Import 3D model"
          testId="btn-import-rail"
          onClick={() => importInputRef.current?.click()}
        >
          <ImportModelIcon />
        </IconButton>
        {!compact && (
          <IconButton label="Duplicate figure" tip="Duplicate figure" onClick={() => void duplicateActiveCharacter()}>
            <IconDuplicateFigure />
          </IconButton>
        )}
      </div>
      <div className="tool-sep" aria-hidden="true" />
      <div className="tool-group" role="group" aria-label="View">
        <IconButton label="Frame character" tip="Frame character (F)" onClick={frameCharacter}>
          <IconFrame />
        </IconButton>
        <IconButton label="Frame all figures" tip="Frame the whole stage (Shift+F)" onClick={frameAll}>
          <IconFrame />
        </IconButton>
        <IconButton label="Focus mode" tip="Focus mode: hide all panels" onClick={() => setFocusMode(true)}>
          <IconFocus />
        </IconButton>
      </div>
      <div className="tool-sep" aria-hidden="true" />
      <div className="tool-group" role="group" aria-label="Export">
        <IconButton
          label="Save PNG"
          tip="Save PNG"
          disabled={exportingPng}
          testId="quick-save-png"
          onClick={() => void saveQuickPngAction()}
        >
          <ExportPngIcon />
        </IconButton>
        <IconButton
          label="Export PSD, ZIP & Layers"
          tip="Export PSD, ZIP & Layers"
          testId="btn-export"
          onClick={() => useUi.getState().setExportModalOpen(true)}
        >
          <ExportLayersIcon />
        </IconButton>
      </div>
    </>
  );
}

/** Landscape: vertical rail on the left edge, inspector/body-panel toggle at the foot. */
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
        tip={panelOpen ? 'Hide inspector panel' : 'Show inspector panel'}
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
        <ToolGroups compact />
        <div className="tool-sep" aria-hidden="true" />
        <IconButton
          label="Body"
          tip={open ? 'Hide inspector sheet' : 'Show inspector sheet'}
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
