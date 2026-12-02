import { useEffect, useId, useRef, useState } from 'react';
import { ACCEPTED_MODEL_EXTENSIONS } from '../import/types';
import {
  cancelImportDialogAction,
  confirmImportAsCharacterAction,
  confirmImportAsPropAction,
  startAutoRigFromDraftAction,
} from './importActions';
import { AutoRigIcon, CloseIcon, CubeIcon, ImportModelIcon } from './icons';
import { useDialogFocus } from './useDialogFocus';
import { useUi } from './uiStore';
import './import.css';

function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * 1-tap Import Choice modal shown for static 3D models (Prop vs Auto-Rig)
 * or heavy models that need a quick heads-up on iPad/iPhone.
 */
export function ImportDialog() {
  const importDraft = useUi((s) => s.importDraft);
  const [busy, setBusy] = useState(false);
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!importDraft) {
      setBusy(false);
    }
  }, [importDraft]);

  const handleCancel = () => {
    cancelImportDialogAction();
  };

  useDialogFocus({
    open: Boolean(importDraft),
    containerRef: dialogRef,
    canClose: !busy,
    onClose: handleCancel,
  });

  if (!importDraft) return null;

  const { analysis, defaultName } = importDraft;
  const isRigged = analysis.detection === 'rigged-humanoid';

  const handleAsCharacter = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await confirmImportAsCharacterAction();
    } finally {
      setBusy(false);
    }
  };

  const handleAsProp = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await confirmImportAsPropAction();
    } finally {
      setBusy(false);
    }
  };

  const handleAutoRig = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await startAutoRigFromDraftAction();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="import-backdrop"
      role="presentation"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget && !busy) {
          cancelImportDialogAction();
        }
      }}
    >
      <div
        className="import-dialog"
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="import-dialog"
      >
        <div className="import-header">
          <div className="import-title-wrap">
            <ImportModelIcon />
            <h2 id={titleId} className="import-title">
              Import 3D Model
            </h2>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close import dialog"
            onClick={cancelImportDialogAction}
            disabled={busy}
          >
            <CloseIcon />
          </button>
        </div>

        <div className="import-body">
          <div className="import-model-card">
            <div className="import-model-top">
              <div className="import-model-name" title={analysis.filename}>
                {defaultName}
              </div>
              <span className="import-format-badge">{analysis.format.toUpperCase()}</span>
            </div>
            <div className="import-model-filename">{analysis.filename}</div>
            <div className="import-stats">
              <span>{analysis.triangleCount.toLocaleString('en-US')} triangles</span>
              <span>·</span>
              <span>
                {analysis.textureCount}{' '}
                {analysis.textureCount === 1 ? 'texture' : 'textures'}
              </span>
              <span>·</span>
              <span>{formatFileSize(analysis.fileSizeBytes)}</span>
            </div>
            {analysis.downscaledTextureCount > 0 && (
              <div className="import-note">
                Textures scaled to 2K for smooth iPad performance.
              </div>
            )}
            <div className={`import-detection ${isRigged ? 'is-rigged' : 'is-static'}`}>
              {isRigged
                ? 'Rigged human character detected'
                : 'Static 3D model (no skeleton)'}
            </div>
          </div>

          {analysis.heavyWarning && (
            <div className="import-warning" data-testid="import-heavy-warning" role="alert">
              <div className="import-warning-title">Heads-up for iPad &amp; iPhone</div>
              <ul className="import-warning-list">
                {analysis.warningReasons.map((reason, idx) => (
                  <li key={idx}>{reason}</li>
                ))}
              </ul>
            </div>
          )}

          {isRigged ? (
            <div className="import-actions">
              <button
                type="button"
                className="btn btn-accent import-action-btn"
                data-testid="import-as-character"
                onClick={handleAsCharacter}
                disabled={busy}
              >
                Add as Posable Character
              </button>
              <button
                type="button"
                className="btn import-action-btn"
                data-testid="import-as-prop"
                onClick={handleAsProp}
                disabled={busy}
              >
                <CubeIcon />
                <span>Add as Prop Instead</span>
              </button>
            </div>
          ) : (
            <div className="import-actions">
              <button
                type="button"
                className="btn btn-accent import-action-btn"
                data-testid="import-autorig"
                onClick={handleAutoRig}
                disabled={busy}
              >
                <AutoRigIcon />
                <span>Auto-Rig as Character</span>
              </button>
              <div className="import-autorig-hint">
                Best for standing human figures in a T-pose or A-pose
              </div>
              <button
                type="button"
                className="btn import-action-btn"
                data-testid="import-as-prop"
                onClick={handleAsProp}
                disabled={busy}
              >
                <CubeIcon />
                <span>Add as Prop</span>
              </button>
            </div>
          )}

          <div className="import-footer" data-accepted-formats={ACCEPTED_MODEL_EXTENSIONS}>
            <div className="import-autorig-hint">
              Supports GLB, glTF, VRM, FBX, OBJ, DAE, or ZIP (with textures)
            </div>
            <button
              type="button"
              className="btn btn-quiet import-cancel-btn"
              data-testid="import-cancel"
              onClick={cancelImportDialogAction}
              disabled={busy}
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
