import { useId, useState } from 'react';
import type { HumanBone } from '../rig/humanBones';
import {
  cancelWeightPaintAction,
  commitWeightPaintAction,
  setWeightPaintBoneAction,
  setWeightPaintFingerPaintAction,
  setWeightPaintMirrorAction,
  setWeightPaintModeAction,
  setWeightPaintRadiusAction,
  setWeightPaintStrengthAction,
  setWeightPaintTestBendAction,
  weightPaintRedoAction,
  weightPaintUndoAction,
} from './importActions';
import { IconRedo, IconUndo, MirrorIcon, ResetIcon } from './icons';
import { useUi } from './uiStore';
import './import.css';

function formatBoneTitleCase(bone: string): string {
  return bone
    .replace(/([A-Z])/g, ' $1')
    .trim()
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

/**
 * Floating compact Apple Pencil & touch weight-painting toolbar.
 */
export function WeightPaintBar() {
  const canvasTool = useUi((s) => s.canvasTool);
  const weightPaintUi = useUi((s) => s.weightPaintUi);
  const [saving, setSaving] = useState(false);

  const boneSelectId = useId();
  const sizeSliderId = useId();
  const strengthSliderId = useId();
  const bendSliderId = useId();

  if (canvasTool !== 'weight-paint' || !weightPaintUi) return null;

  const radiusCm = Math.round(weightPaintUi.radius * 1000) / 10;
  const strengthPct = Math.round(weightPaintUi.strength * 100);

  const handleDone = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await commitWeightPaintAction();
    } finally {
      setSaving(false);
    }
  };

  return (
    <aside
      className="wp-bar"
      aria-label="Skin weight painting tools"
      data-testid="weight-paint-bar"
    >
      <div className="wp-top-row">
        <div className="wp-bone-wrap">
          <span className="wp-label" data-testid="wp-active-bone-label">
            Bone: <strong>{formatBoneTitleCase(weightPaintUi.activeBone)}</strong>
          </span>
          <select
            id={boneSelectId}
            aria-label="Select bone"
            className="wp-select"
            data-testid="wp-bone-select"
            value={weightPaintUi.activeBone}
            onChange={(e) => setWeightPaintBoneAction(e.target.value as HumanBone)}
            disabled={saving}
          >
            {weightPaintUi.availableBones.map((bone) => (
              <option key={bone} value={bone}>
                {formatBoneTitleCase(bone)}
              </option>
            ))}
          </select>
        </div>

        <div className="wp-segmented" role="group" aria-label="Brush mode">
          <button
            type="button"
            className={`wp-seg-btn ${weightPaintUi.mode === 'add' ? 'is-active' : ''}`}
            data-testid="wp-mode-add"
            aria-pressed={weightPaintUi.mode === 'add'}
            onClick={() => setWeightPaintModeAction('add')}
            disabled={saving}
          >
            Add
          </button>
          <button
            type="button"
            className={`wp-seg-btn ${weightPaintUi.mode === 'subtract' ? 'is-active' : ''}`}
            data-testid="wp-mode-subtract"
            aria-pressed={weightPaintUi.mode === 'subtract'}
            onClick={() => setWeightPaintModeAction('subtract')}
            disabled={saving}
          >
            Subtract
          </button>
          <button
            type="button"
            className={`wp-seg-btn ${weightPaintUi.mode === 'smooth' ? 'is-active' : ''}`}
            data-testid="wp-mode-smooth"
            aria-pressed={weightPaintUi.mode === 'smooth'}
            onClick={() => setWeightPaintModeAction('smooth')}
            disabled={saving}
          >
            Smooth
          </button>
        </div>
      </div>

      <div className="wp-sliders-row">
        <div className="wp-slider-cell">
          <div className="wp-slider-head">
            <label htmlFor={sizeSliderId} className="wp-label">
              Size
            </label>
            <span className="wp-value">{radiusCm} cm</span>
          </div>
          <input
            id={sizeSliderId}
            type="range"
            className="slider"
            min={1}
            max={18}
            step={0.5}
            value={radiusCm}
            onChange={(e) => setWeightPaintRadiusAction(Number(e.target.value) / 100)}
            disabled={saving}
          />
        </div>

        <div className="wp-slider-cell">
          <div className="wp-slider-head">
            <label htmlFor={strengthSliderId} className="wp-label">
              Strength
            </label>
            <span className="wp-value">{strengthPct}%</span>
          </div>
          <input
            id={strengthSliderId}
            type="range"
            className="slider"
            min={5}
            max={100}
            step={5}
            value={strengthPct}
            onChange={(e) => setWeightPaintStrengthAction(Number(e.target.value) / 100)}
            disabled={saving}
          />
        </div>

        <div className="wp-slider-cell wp-bend-cell">
          <div className="wp-slider-head">
            <label htmlFor={bendSliderId} className="wp-label">
              Test Bend
            </label>
            <div className="wp-bend-right">
              <span className="wp-value">{Math.round(weightPaintUi.testBendDeg)}°</span>
              <button
                type="button"
                className="wp-mini-reset"
                aria-label="Reset test bend"
                onClick={() => setWeightPaintTestBendAction(0)}
                disabled={saving || weightPaintUi.testBendDeg === 0}
                title="Reset bend"
              >
                <ResetIcon />
              </button>
            </div>
          </div>
          <input
            id={bendSliderId}
            type="range"
            className="slider"
            data-testid="wp-test-bend"
            min={-90}
            max={90}
            step={1}
            value={weightPaintUi.testBendDeg}
            onChange={(e) => setWeightPaintTestBendAction(Number(e.target.value))}
            disabled={saving}
          />
        </div>
      </div>

      <div className="wp-toggles-row">
        <button
          type="button"
          className="btn wp-toggle-btn"
          data-testid="wp-mirror"
          aria-pressed={weightPaintUi.mirrorX}
          onClick={() => setWeightPaintMirrorAction(!weightPaintUi.mirrorX)}
          disabled={saving}
        >
          <MirrorIcon />
          <span>Mirror X</span>
        </button>

        <button
          type="button"
          className="btn wp-toggle-btn"
          data-testid="wp-finger-paint"
          aria-pressed={weightPaintUi.fingerPaint}
          onClick={() => setWeightPaintFingerPaintAction(!weightPaintUi.fingerPaint)}
          disabled={saving}
        >
          <span>{weightPaintUi.fingerPaint ? 'Finger: Paint' : 'Finger: Orbit'}</span>
        </button>

        <span className="wp-finger-hint">
          Apple Pencil always paints; turn on to paint with your finger
        </span>
      </div>

      <div className="wp-legend" aria-label="Weight heatmap legend">
        <span className="wp-legend-label">0% Blue</span>
        <span className="wp-legend-bar" aria-hidden="true" />
        <span className="wp-legend-label">50% Green</span>
        <span className="wp-legend-label">100% Red</span>
      </div>

      <div className="wp-actions-row">
        <button
          type="button"
          className="icon-btn"
          data-testid="wp-undo"
          aria-label="Undo weight stroke"
          onClick={weightPaintUndoAction}
          disabled={saving || !weightPaintUi.canUndo}
        >
          <IconUndo />
        </button>
        <button
          type="button"
          className="icon-btn"
          data-testid="wp-redo"
          aria-label="Redo weight stroke"
          onClick={weightPaintRedoAction}
          disabled={saving || !weightPaintUi.canRedo}
        >
          <IconRedo />
        </button>

        <div className="wp-spacer" />

        <button
          type="button"
          className="btn btn-quiet"
          data-testid="wp-cancel"
          onClick={cancelWeightPaintAction}
          disabled={saving}
        >
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-accent"
          data-testid="wp-done"
          onClick={() => void handleDone()}
          disabled={saving}
        >
          {saving ? 'Saving…' : 'Done'}
        </button>
      </div>
    </aside>
  );
}
