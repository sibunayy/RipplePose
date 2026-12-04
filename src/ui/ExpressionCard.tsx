import { useId } from 'react';
import { characterIn, type ExpressionId } from '../doc/types';
import { useScene } from '../store/sceneStore';
import { setExpressionAction } from './actions';
import { SliderRow } from './SliderRow';

const OPTIONS: readonly { id: ExpressionId; label: string }[] = [
  { id: 'neutral', label: 'Neutral' },
  { id: 'smile', label: 'Smile' },
  { id: 'frown', label: 'Frown' },
  { id: 'surprised', label: 'Surprise' },
  { id: 'eyesClosed', label: 'Eyes shut' },
];

/**
 * Facial expression for a MakeHuman figure (Pose panel): a preset and how strongly it shows.
 * The face is MakeHuman's own face units, applied by the body engine (src/makehuman/face.ts).
 */
export function ExpressionCard({ objectId }: { objectId: string }) {
  const expression = useScene((s) => characterIn(s.doc, objectId)?.expression);
  const preset = expression?.preset ?? 'neutral';
  const amount = expression?.amount ?? 1;
  const labelId = useId();
  return (
    <div className="studio-card rp-card" data-testid="section-expression" style={{ marginTop: 0, gap: 'var(--space-2)' }}>
      <div className="slider-row">
        <div className="slider-head">
          <span id={labelId} className="slider-label">
            Expression
          </span>
        </div>
        <div className="segmented segmented-expression" role="radiogroup" aria-labelledby={labelId}>
          {OPTIONS.map((o) => (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={o.id === preset}
              className="segment"
              data-testid={`expression-${o.id}`}
              onClick={() => setExpressionAction(o.id === 'neutral' ? { preset: 'neutral' } : { preset: o.id, amount: preset === 'neutral' ? 1 : amount }, objectId)}
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>
      <SliderRow
        label="Strength"
        value={preset === 'neutral' ? 0 : amount}
        min={0}
        max={1}
        step={0.01}
        defaultValue={1}
        origin={0}
        format={(v) => `${Math.round(v * 100)}%`}
        disabled={preset === 'neutral'}
        testId="slider-expression-amount"
        onBegin={() => useScene.getState().beginEdit()}
        onChange={(v) => setExpressionAction({ amount: v }, objectId)}
        onCommit={() => useScene.getState().commitEdit('Expression')}
      />
    </div>
  );
}
