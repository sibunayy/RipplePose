import { useRef, useState } from 'react';
import { HAND_PRESETS, getPoseThumbnailUrl } from '../poses';
import { useScene } from '../store/sceneStore';
import { applyHandPresetToCharacter } from './actions';
import { ResetIcon } from './icons';

type HandSide = 'left' | 'right' | 'both';

const SIDE_OPTIONS: { value: HandSide; label: string }[] = [
  { value: 'left', label: 'Left' },
  { value: 'both', label: 'Both' },
  { value: 'right', label: 'Right' },
];

/** Hand preset controls shared by the landscape side panel and compact bottom sheet. */
export function HandsPanel() {
  const targetId = useScene((s) => s.selection?.objectId ?? s.activeObjectId ?? s.doc.order[0]);
  const [side, setSide] = useState<HandSide>('both');
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  if (!targetId) {
    return <p className="panel-empty">No character in the scene.</p>;
  }

  const chooseSide = (i: number) => {
    const idx = (i + SIDE_OPTIONS.length) % SIDE_OPTIONS.length;
    setSide(SIDE_OPTIONS[idx]!.value);
    tabRefs.current[idx]?.focus();
  };
  const currentIdx = SIDE_OPTIONS.findIndex((o) => o.value === side);

  return (
    <div className="hands-controls" style={{ display: 'grid', gap: 'var(--space-3)' }}>
      <section className="control-section" aria-label="Target hand" style={{ display: 'grid', gap: 'var(--space-2)' }}>
        <div
          className="hand-side-tabs"
          role="radiogroup"
          aria-label="Target hand"
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
              e.preventDefault();
              chooseSide(currentIdx + 1);
            } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
              e.preventDefault();
              chooseSide(currentIdx - 1);
            }
          }}
        >
          {SIDE_OPTIONS.map((opt, i) => (
            <button
              key={opt.value}
              ref={(el) => {
                tabRefs.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={side === opt.value}
              tabIndex={side === opt.value ? 0 : -1}
              className="hand-side-tab"
              data-testid={`hand-side-${opt.value}`}
              onClick={() => setSide(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="btn"
          data-testid="reset-hand-btn"
          onClick={() => applyHandPresetToCharacter({}, side, targetId)}
        >
          <ResetIcon />
          <span>Reset hand</span>
        </button>
      </section>

      <section aria-label="Hand presets">
        <div className="pose-grid">
          {HAND_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="pose-card"
              data-testid={`hand-preset-${preset.id}`}
              onClick={() => applyHandPresetToCharacter(preset.pose, side, targetId)}
            >
              <div className="pose-card-preview">
                <img
                  src={getPoseThumbnailUrl(preset.id, preset.pose, preset.rootOffset, true)}
                  alt=""
                  loading="lazy"
                />
              </div>
              <span className="pose-card-name">{preset.name}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
