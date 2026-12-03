import type { AutoRigMarkerId } from '../doc/types';
import {
  AUTO_RIG_MARKER_META,
  AUTO_RIG_MIRRORED_STEPS,
  AUTO_RIG_STEPS,
  addAutoRigNode,
  estimateChainNodesFromMarkers,
  getAutoRigConfig,
  removeAutoRigNode,
  withAutoRigConfig,
  type AutoRigPreset,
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

  const config = getAutoRigConfig(autoRigUi.markers);
  const preset = config.preset;
  const chainNodes = config.chainNodes ?? [];
  const extraNodes = config.extraNodes ?? [];

  const steps = autoRigUi.mirrorX ? AUTO_RIG_MIRRORED_STEPS : AUTO_RIG_STEPS;
  const currentIdx = Math.max(0, steps.indexOf(autoRigUi.activeMarker));
  const activeMeta = AUTO_RIG_MARKER_META[autoRigUi.activeMarker];

  const handleSwitchPreset = (nextPreset: AutoRigPreset) => {
    if (nextPreset === preset || autoRigUi.building) return;
    if (nextPreset === 'chain') {
      const nodes =
        chainNodes.length >= 2
          ? chainNodes
          : estimateChainNodesFromMarkers(autoRigUi.markers, 6);
      useUi.getState().updateAutoRigUi({
        markers: withAutoRigConfig(autoRigUi.markers, { ...config, preset: 'chain', chainNodes: nodes }),
      });
    } else {
      useUi.getState().updateAutoRigUi({
        markers: withAutoRigConfig(autoRigUi.markers, { ...config, preset: 'humanoid' }),
      });
    }
  };

  const handleAddNode = () => {
    if (autoRigUi.building) return;
    const { markers: nextMarkers } = addAutoRigNode(autoRigUi.markers);
    useUi.getState().updateAutoRigUi({ markers: nextMarkers });
  };

  const handleRemoveNode = () => {
    if (autoRigUi.building) return;
    const nextMarkers = removeAutoRigNode(autoRigUi.markers);
    useUi.getState().updateAutoRigUi({ markers: nextMarkers });
  };

  const canRemoveNode =
    preset === 'chain' ? chainNodes.length > 2 : extraNodes.length > 0;

  return (
    <aside
      className="autorig-panel"
      aria-label="Auto-rig marker guide"
      data-testid="autorig-panel"
    >
      <div className="autorig-header">
        <div className="autorig-preset-switch" role="group" aria-label="Rig preset">
          <button
            type="button"
            className={`autorig-preset-btn ${preset === 'humanoid' ? 'is-active' : ''}`}
            data-testid="autorig-preset-humanoid"
            aria-pressed={preset === 'humanoid'}
            onClick={() => handleSwitchPreset('humanoid')}
            disabled={autoRigUi.building}
          >
            Humanoid
          </button>
          <button
            type="button"
            className={`autorig-preset-btn ${preset === 'chain' ? 'is-active' : ''}`}
            data-testid="autorig-preset-chain"
            aria-pressed={preset === 'chain'}
            onClick={() => handleSwitchPreset('chain')}
            disabled={autoRigUi.building}
          >
            Chain / Snake
          </button>
        </div>

        {preset === 'chain' ? (
          <div className="autorig-step-badge">{chainNodes.length} nodes</div>
        ) : (
          <>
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
          </>
        )}
      </div>

      <div className="autorig-subhint">
        {preset === 'chain'
          ? 'Linear chain along your model — add or remove joints, then build'
          : 'Tap on the figure to place, or drag any pin to fine-tune'}
      </div>

      {preset === 'chain' ? (
        <div className="autorig-chips" role="list" aria-label="Chain nodes">
          {chainNodes.map((node) => (
            <div key={node.id} role="listitem" className="autorig-chip is-placed">
              <span
                className="autorig-dot"
                style={{ backgroundColor: 'var(--accent)' }}
                aria-hidden="true"
              />
              <span>{node.label}</span>
            </div>
          ))}
        </div>
      ) : (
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
          {extraNodes.map((ex) => (
            <div key={ex.id} className="autorig-chip is-placed">
              <span
                className="autorig-dot"
                style={{ backgroundColor: 'var(--accent)' }}
                aria-hidden="true"
              />
              <span>{ex.label}</span>
            </div>
          ))}
        </div>
      )}

      <div className="autorig-controls">
        {preset === 'humanoid' && (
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
        )}

        <button
          type="button"
          className="btn autorig-node-btn"
          data-testid="autorig-add-node"
          onClick={handleAddNode}
          disabled={autoRigUi.building}
        >
          <span>+ Add Node</span>
        </button>

        <button
          type="button"
          className="btn autorig-node-btn"
          data-testid="autorig-remove-node"
          onClick={handleRemoveNode}
          disabled={autoRigUi.building || !canRemoveNode}
        >
          <span>Remove Node</span>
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
