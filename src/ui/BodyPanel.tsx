import { useEffect, useId, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { DEFAULT_BODY } from '../doc/defaults';
import type { BodyParams, BodyStyle } from '../doc/types';
import { characterIn } from '../doc/types';
import { useScene } from '../store/sceneStore';
import { IconPanelClose, WeightBrushIcon } from './icons';
import { enterWeightPaintAction } from './importActions';
import { IconButton } from './ToolRail';
import { useUi } from './uiStore';

type NumKey = Exclude<keyof BodyParams, 'style'>;

interface SliderSpec {
  key: NumKey;
  label: string;
  min: number;
  max: number;
  /** End captions under the track, for sliders whose ends need words. */
  ends?: [string, string];
}

const SLIDERS: SliderSpec[] = [
  { key: 'sex', label: 'Sex', min: 0, max: 1, ends: ['Female', 'Male'] },
  { key: 'age', label: 'Age', min: 0, max: 1, ends: ['Child', 'Elderly'] },
  { key: 'weight', label: 'Weight', min: -1, max: 1 },
  { key: 'muscle', label: 'Muscle', min: -1, max: 1 },
  { key: 'height', label: 'Height', min: -1, max: 1 },
  { key: 'headSize', label: 'Head size', min: -1, max: 1 },
];
const STYLE_AMOUNT: SliderSpec = { key: 'styleAmount', label: 'Style strength', min: 0, max: 1 };

const STYLES: { value: BodyStyle; label: string }[] = [
  { value: 'realistic', label: 'Realistic' },
  { value: 'anime', label: 'Anime' },
  { value: 'chibi', label: 'Chibi' },
  { value: 'heroic', label: 'Heroic' },
];

/** The character the body controls edit: the selected joint's, else the first. */
function useTargetId(): string | undefined {
  return useScene((s) => s.selection?.objectId ?? s.activeObjectId ?? s.doc.order[0]);
}

function setBody<K extends keyof BodyParams>(id: string, key: K, value: BodyParams[K]) {
  useScene.getState().edit((d) => {
    const o = characterIn(d, id);
    if (o) o.body[key] = value;
  });
}

/** Signed sliders show +/−, unsigned ones 0…100. */
function format(spec: SliderSpec, v: number): string {
  const n = Math.round(v * 100);
  if (spec.min < 0) return n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0';
  return String(n);
}

const DOUBLE_TAP_MS = 350;

function BodySlider({ id, spec }: { id: string; spec: SliderSpec }) {
  const value = useScene((s) => characterIn(s.doc, id)?.body[spec.key] ?? DEFAULT_BODY[spec.key]);
  const inputId = useId();
  /** True between pointerdown and its release: input events join the drag's transaction. */
  const dragging = useRef(false);
  const lastLabelTap = useRef(0);
  const dragCleanup = useRef<(() => void) | null>(null);
  const name = `Body: ${spec.label}`;

  const endDrag = () => {
    dragCleanup.current?.();
    if (!dragging.current) return;
    dragging.current = false;
    useScene.getState().commitEdit(name);
  };
  // A drag still open at unmount (layout change mid-drag) is committed, never left dangling.
  useEffect(() => endDrag, []);

  const onPointerDown = (e: ReactPointerEvent) => {
    if (dragging.current) return;
    dragging.current = true;
    useScene.getState().beginEdit();
    const pointerId = e.pointerId;
    // The release can land anywhere (or be lost); finish on whichever comes first, but only
    // for this drag's own pointer: a palm or second finger lifting must not end it.
    const done = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      endDrag();
    };
    const cleanup = () => {
      window.removeEventListener('pointerup', done, true);
      window.removeEventListener('pointercancel', done, true);
      if (dragCleanup.current === cleanup) dragCleanup.current = null;
    };
    dragCleanup.current?.();
    dragCleanup.current = cleanup;
    window.addEventListener('pointerup', done, true);
    window.addEventListener('pointercancel', done, true);
  };

  // Inside a drag the edit joins the open transaction; from the keyboard (or assistive tech)
  // there is none, so each change is its own undo step.
  const onInput = (v: number) => setBody(id, spec.key, v);

  const reset = () => setBody(id, spec.key, DEFAULT_BODY[spec.key]);

  const onLabelPointerDown = (e: ReactPointerEvent) => {
    const now = e.timeStamp;
    if (now - lastLabelTap.current < DOUBLE_TAP_MS) {
      lastLabelTap.current = 0;
      reset();
    } else lastLabelTap.current = now;
  };

  // Track fill: from the neutral point (0 for signed, the left end for unsigned) to the value.
  // Stops follow the thumb centre, which travels 14px…(width − 14px).
  const t = (x: number) => (x - spec.min) / (spec.max - spec.min);
  const origin = spec.min < 0 ? t(0) : 0;
  const lo = Math.min(origin, t(value));
  const hi = Math.max(origin, t(value));
  const at = (k: number) => `calc(14px + (100% - 28px) * ${k.toFixed(4)})`;
  const style = { '--fill-a': lo === 0 ? '0px' : at(lo), '--fill-b': at(hi) } as CSSProperties;

  return (
    <div className="slider-row">
      <div className="slider-head">
        <label
          htmlFor={inputId}
          className="slider-label"
          title="Double-tap to reset"
          onPointerDown={onLabelPointerDown}
        >
          {spec.label}
        </label>
        <output htmlFor={inputId} className="slider-value" data-testid={`value-${spec.key}`}>
          {format(spec, value)}
        </output>
      </div>
      <input
        id={inputId}
        className="slider"
        type="range"
        min={spec.min}
        max={spec.max}
        step={0.01}
        value={value}
        style={style}
        aria-label={spec.label}
        aria-valuetext={spec.ends ? `${format(spec, value)} (${spec.ends[0]} to ${spec.ends[1]})` : format(spec, value)}
        onPointerDown={onPointerDown}
        onChange={(e) => onInput(Number(e.currentTarget.value))}
        onKeyDown={(e) => {
          if (e.key === 'Delete' || e.key === 'Backspace') {
            e.preventDefault();
            reset();
          }
        }}
      />
      {spec.ends && (
        <div className="slider-ends" aria-hidden="true">
          <span>{spec.ends[0]}</span>
          <span>{spec.ends[1]}</span>
        </div>
      )}
    </div>
  );
}

function StyleControl({ id }: { id: string }) {
  const value = useScene((s) => characterIn(s.doc, id)?.body.style ?? DEFAULT_BODY.style);
  const labelId = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const choose = (i: number) => {
    const next = STYLES[(i + STYLES.length) % STYLES.length]!;
    setBody(id, 'style', next.value);
    refs.current[(i + STYLES.length) % STYLES.length]?.focus();
  };
  const current = STYLES.findIndex((s) => s.value === value);
  return (
    <div className="slider-row">
      <div className="slider-head">
        <span id={labelId} className="slider-label">
          Style
        </span>
      </div>
      <div
        className="segmented"
        role="radiogroup"
        aria-labelledby={labelId}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
            e.preventDefault();
            choose(current + 1);
          } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
            e.preventDefault();
            choose(current - 1);
          }
        }}
      >
        {STYLES.map((s, i) => (
          <button
            key={s.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={s.value === value}
            aria-label={s.label}
            tabIndex={s.value === value ? 0 : -1}
            className="segment"
            onClick={() => setBody(id, 'style', s.value)}
          >
            {s.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const HEIGHT_SLIDER = SLIDERS.find((s) => s.key === 'height')!;

/** Body shape controls, shared by the landscape panel and the bottom sheet. */
export function BodyControls() {
  const id = useTargetId();
  const obj = useScene((s) => (id ? characterIn(s.doc, id) : undefined));
  if (!id || !obj) return <p className="panel-empty">No character in the scene.</p>;

  if (obj.customAsset) {
    return (
      <div className="body-controls">
        <section className="control-section" aria-label="Height">
          <BodySlider id={id} spec={HEIGHT_SLIDER} />
        </section>
        <div className="body-custom-card" data-testid="body-custom-card">
          Body shape sliders apply to the built-in studio figure. You can still adjust Height and
          pose every joint on this custom model.
        </div>
        <button
          type="button"
          className="btn btn-accent body-edit-weights-btn"
          data-testid="btn-edit-weights"
          onClick={() => enterWeightPaintAction(obj.id)}
        >
          <WeightBrushIcon />
          <span>Edit Skin Weights (Brush)</span>
        </button>
        <p className="panel-hint">Double-tap a label to reset it.</p>
      </div>
    );
  }

  return (
    <div className="body-controls">
      <section className="control-section" aria-label="Proportions">
        {SLIDERS.map((spec) => (
          <BodySlider key={spec.key} id={id} spec={spec} />
        ))}
      </section>
      <section className="control-section" aria-label="Style">
        <StyleControl id={id} />
        <BodySlider id={id} spec={STYLE_AMOUNT} />
      </section>
      <p className="panel-hint">Double-tap a label to reset it.</p>
    </div>
  );
}

/** Landscape right panel (320px), collapsible from its header or the rail's Body button. */
export function BodyPanel() {
  const open = useUi((s) => s.panelOpen);
  const setOpen = useUi((s) => s.setPanelOpen);
  const name = useScene((s) => {
    const id = s.selection?.objectId ?? s.activeObjectId ?? s.doc.order[0];
    return id ? s.doc.objects[id]?.name : undefined;
  });
  return (
    <aside className="side-panel" data-testid="body-panel" data-open={open} aria-label="Body" inert={!open}>
      <header className="panel-header">
        <div className="panel-title">
          <h2>Body</h2>
          {name && <span className="panel-subtitle">{name}</span>}
        </div>
        <IconButton label="Hide body panel" onClick={() => setOpen(false)}>
          <IconPanelClose />
        </IconButton>
      </header>
      <div className="panel-scroll">
        <BodyControls />
      </div>
    </aside>
  );
}
