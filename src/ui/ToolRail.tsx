import { useRef, type ReactNode } from 'react';
import { ACCEPTED_MODEL_EXTENSIONS } from '../import/types';
import { useScene } from '../store/sceneStore';
import { frameAll, frameCharacter, mod, redo, saveQuickPngAction, undo } from './actions';
import { importModelFileAction } from './importActions';
import {
  ExportPngIcon,
  FkIcon,
  IconFocus,
  IconFrameAll,
  IconFrameSubject,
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

/**
 * The slim floating pose rail on the left edge, in landscape and portrait alike. Only the core
 * posing and canvas tools live here; everything else is in the top bar or the inspector.
 */
export function ToolRail() {
  const poseMode = useScene((s) => s.poseMode);
  const setPoseMode = useScene((s) => s.setPoseMode);
  const canUndo = useScene((s) => s.canUndo);
  const canRedo = useScene((s) => s.canRedo);
  const setFocusMode = useUi((s) => s.setFocusMode);
  const exportingPng = useUi((s) => s.exportingPng);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <div className="tool-rail" data-testid="tool-rail" role="toolbar" aria-orientation="vertical" aria-label="Pose tools">
      <input
        ref={importInputRef}
        type="file"
        accept={ACCEPTED_MODEL_EXTENSIONS}
        style={{ display: 'none' }}
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (!file) return;
          void importModelFileAction(file);
        }}
      />
      <div className="tool-group" role="group" aria-label="Posing mode">
        <IconButton
          label="Pose (IK)"
          tip="Pose — drag limbs with IK (K)"
          testId="tool-pose"
          pressed={poseMode === 'ik'}
          onClick={() => setPoseMode('ik')}
        >
          <IkIcon />
        </IconButton>
        <IconButton
          label="Rotate (FK)"
          tip="Rotate — turn joints with FK (R)"
          testId="tool-rotate"
          pressed={poseMode === 'fk'}
          onClick={() => setPoseMode('fk')}
        >
          <FkIcon />
        </IconButton>
      </div>
      <div className="tool-sep" aria-hidden="true" />
      <div className="tool-group" role="group" aria-label="History">
        <IconButton label="Undo" tip={`Undo (${mod('Z')})`} testId="btn-undo" disabled={!canUndo} onClick={undo}>
          <IconUndo />
        </IconButton>
        <IconButton label="Redo" tip={`Redo (${mod('Z', true)})`} testId="btn-redo" disabled={!canRedo} onClick={redo}>
          <IconRedo />
        </IconButton>
      </div>
      <div className="tool-sep" aria-hidden="true" />
      <div className="tool-group" role="group" aria-label="View">
        <IconButton label="Frame subject" tip="Frame subject (F)" testId="btn-frame" onClick={frameCharacter}>
          <IconFrameSubject />
        </IconButton>
        <IconButton
          label="Frame all figures"
          tip="Frame the whole stage (Shift+F)"
          testId="btn-frame-all"
          onClick={frameAll}
        >
          <IconFrameAll />
        </IconButton>
        <IconButton
          label="Focus mode"
          tip="Focus mode: hide all panels"
          testId="btn-focus"
          onClick={() => setFocusMode(true)}
        >
          <IconFocus />
        </IconButton>
      </div>
      <div className="tool-sep" aria-hidden="true" />
      <div className="tool-group" role="group" aria-label="Import and save">
        <IconButton
          label="Import 3D model"
          tip="Import 3D model"
          testId="btn-import"
          onClick={() => importInputRef.current?.click()}
        >
          <ImportModelIcon />
        </IconButton>
        <IconButton
          label="Save PNG"
          tip="Save PNG"
          disabled={exportingPng}
          testId="quick-save-png"
          onClick={() => void saveQuickPngAction()}
        >
          <ExportPngIcon />
        </IconButton>
      </div>
    </div>
  );
}
