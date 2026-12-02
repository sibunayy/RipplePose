import type { AutoRigMarkerId } from '../doc/types';
import {
  AUTO_RIG_MARKER_META,
  AUTO_RIG_MIRRORED_STEPS,
  AUTO_RIG_STEPS,
} from '../rig/autoRig';
import { CheckIcon, MirrorIcon, ResetIcon } from './icons';
import {
  cancelAutoRigAction,
  finishAutoRigAction,
  resetAutoRigMarkersAction,
  selectAutoRigStepAction,
  toggleAutoRigMirrorAction,
} from './importActions';
import { useUi } from './uiStore';
import './import.css';

function stepChipLabel(id: AutoRigMarkerId, mirrorX: boolean): string {
  if (id === 'groin') return 'Hips';
  const meta = AUTO_RIG_MARKER_META[id];
  if (!mirrorX) return meta.label;
  return meta.label.replace(/^Left\s+/, '');
}

/**
 * Floating compact guided wizard panel for placing auto-rig joint pins
 * on a static 3D figure without blocking the viewport.
 */
export function AutoRigPanel() {
  const canvasTool = useUi((s) => s.canvasTool);
  const autoRigUi = useUi((s) => s.autoRigUi);

  if (canvasTool !== 'autorig-markers' || !autoRigUi) return null;

  const steps = autoRigUi.mirrorX ? AUTO_RIG_MIRRORED_STEPS : AUTO_RIG_STEPS;
  const currentIdx = Math.max(0, steps.indexOf(autoRigUi.activeMarker));
  const activeMeta = AUTO_RIG_MARKER_META[autoRigUi.activeMarker];

  return (
    <aside
      className="autorig-panel"
      aria-label="Auto-rig marker guide"
      data-testid="autorig-panel"
    >
      <div className="autorig-header">
        <div className="autorig-step-badge">
          Step {currentIdx + 1} of {steps.length}
        </div>
        <div className="autorig-active-title">
          <span
            className="autorig-dot"
            style={{ backgroundColor: activeMeta.color }}
            aria-hidden="true"
          />
          <span>{stepChipLabel(autoRigUi.activeMarker, autoRigUi.mirrorX)}</span>
          <span className="autorig-active-hint">— {activeMeta.hint}</span>
        </div>
      </div>

      <div className="autorig-subhint">
        Tap on the figure to place, or drag any pin to fine-tune
      </div>

      <div className="autorig-chips" role="tablist" aria-label="Joint markers">
        {steps.map((markerId) => {
          const isActive = markerId === autoRigUi.activeMarker;
          const isPlaced = Boolean(autoRigUi.placed[markerId]);
          const meta = AUTO_RIG_MARKER_META[markerId];
          return (
            <button
              key={markerId}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`autorig-chip ${isActive ? 'is-active' : ''} ${isPlaced ? 'is-placed' : ''}`}
              onClick={() => selectAutoRigStepAction(markerId)}
              disabled={autoRigUi.building}
            >
              <span
                className="autorig-dot"
                style={{ backgroundColor: meta.color }}
                aria-hidden="true"
              />
              <span>{stepChipLabel(markerId, autoRigUi.mirrorX)}</span>
              {isPlaced && (
                <span className="autorig-chip-check" aria-label="Placed">
                  <CheckIcon />
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="autorig-controls">
        <button
          type="button"
          className="btn autorig-toggle-btn"
          data-testid="autorig-mirror"
          aria-pressed={autoRigUi.mirrorX}
          onClick={toggleAutoRigMirrorAction}
          disabled={autoRigUi.building}
        >
          <MirrorIcon />
          <span>Mirror L/R</span>
        </button>

        <button
          type="button"
          className="btn autorig-reset-btn"
          data-testid="autorig-reset"
          onClick={() => void resetAutoRigMarkersAction()}
          disabled={autoRigUi.building}
        >
          <ResetIcon />
          <span>Auto-Estimate</span>
        </button>

        <div className="autorig-spacer" />

        <button
          type="button"
          className="btn btn-quiet"
          data-testid="autorig-cancel"
          onClick={cancelAutoRigAction}
          disabled={autoRigUi.building}
        >
          Cancel
        </button>

        <button
          type="button"
          className="btn btn-accent"
          data-testid="autorig-build"
          onClick={() => void finishAutoRigAction()}
          disabled={autoRigUi.building}
        >
          {autoRigUi.building ? 'Building…' : 'Build Rig'}
        </button>
      </div>
    </aside>
  );
}
