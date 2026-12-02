import { useEffect, useId, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import {
  CLOTHING_PRESETS,
  CLOTHING_SWATCHES,
  DEFAULT_BODY,
  DEFAULT_CLOTHING,
  DEFAULT_WEARABLES,
  HAIR_SWATCHES,
  defaultHairForSex,
} from '../doc/defaults';
import type {
  BodyParams,
  BodyStyle,
  ClothingBottom,
  ClothingOuter,
  ClothingTop,
  HairStyle,
} from '../doc/types';
import { characterIn } from '../doc/types';
import { useScene } from '../store/sceneStore';
import {
  applyClothingPresetAction,
  setClothingAction,
  setHairAction,
  setWearablesAction,
} from './actions';
import { IconPanelClose, WeightBrushIcon } from './icons';
import { enterWeightPaintAction } from './importActions';
import { Section } from './Section';
import { IconButton } from './ToolRail';
import { useUi } from './uiStore';

type NumKey = Exclude<keyof BodyParams, 'style'>;

interface SliderSpec {
  key: NumKey;
  label: string;
  min: number;
  max: number;
  fallback?: number;
  testId?: string;
  /** End captions under the track, for sliders whose ends need words. */
  ends?: [string, string];
}

const FIGURE_TYPES: { id: 'female' | 'neutral' | 'male'; label: string; sex: number }[] = [
  { id: 'female', label: 'Female', sex: 0 },
  { id: 'neutral', label: 'Neutral', sex: 0.5 },
  { id: 'male', label: 'Male', sex: 1 },
];

const SLIDERS: SliderSpec[] = [
  { key: 'age', label: 'Age', min: 0, max: 1, testId: 'slider-body-age', ends: ['Young', 'Mature'] },
  { key: 'weight', label: 'Weight', min: -1, max: 1 },
  { key: 'muscle', label: 'Muscle', min: -1, max: 1 },
  { key: 'breast', label: 'Breast', min: 0, max: 1, fallback: 0.5, testId: 'slider-body-breast', ends: ['Small', 'Full'] },
  { key: 'gut', label: 'Gut', min: 0, max: 1, fallback: 0.5, testId: 'slider-body-gut', ends: ['Flat', 'Full'] },
  { key: 'glutes', label: 'Glutes', min: 0, max: 1, fallback: 0.5, testId: 'slider-body-glutes', ends: ['Slim', 'Full'] },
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
  const fallback = DEFAULT_BODY[spec.key] ?? spec.fallback ?? 0;
  const value = useScene((s) => characterIn(s.doc, id)?.body[spec.key] ?? fallback);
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

  const reset = () => setBody(id, spec.key, fallback);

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
        data-testid={spec.testId}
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

function FigureTypeControl({ id }: { id: string }) {
  const sex = useScene((s) => characterIn(s.doc, id)?.body.sex ?? DEFAULT_BODY.sex);
  const labelId = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const activeId: 'female' | 'neutral' | 'male' = sex <= 0.25 ? 'female' : sex >= 0.75 ? 'male' : 'neutral';
  const current = FIGURE_TYPES.findIndex((f) => f.id === activeId);
  const choose = (i: number) => {
    const idx = (i + FIGURE_TYPES.length) % FIGURE_TYPES.length;
    const next = FIGURE_TYPES[idx]!;
    setBody(id, 'sex', next.sex);
    refs.current[idx]?.focus();
  };
  return (
    <div className="slider-row">
      <div className="slider-head">
        <span id={labelId} className="slider-label">
          Figure type
        </span>
      </div>
      <div
        className="segmented segmented-3"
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
        {FIGURE_TYPES.map((f, i) => (
          <button
            key={f.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={f.id === activeId}
            aria-label={f.label}
            tabIndex={f.id === activeId ? 0 : -1}
            className="segment"
            data-testid={`body-sex-${f.id}`}
            onClick={() => setBody(id, 'sex', f.sex)}
          >
            {f.label}
          </button>
        ))}
      </div>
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
          Proportion style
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

const CLOTHING_TOP_OPTIONS: { value: ClothingTop; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'tee', label: 'Tee' },
  { value: 'sweater', label: 'Sweater' },
  { value: 'jacket', label: 'Jacket' },
];
const CLOTHING_BOTTOM_OPTIONS: { value: ClothingBottom; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'shorts', label: 'Shorts' },
  { value: 'pants', label: 'Pants' },
  { value: 'skirt', label: 'Skirt' },
];
const CLOTHING_OUTER_OPTIONS: { value: ClothingOuter; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'cape', label: 'Cape' },
];

const HAIR_STYLE_OPTIONS: { value: HairStyle; label: string; title: string }[] = [
  { value: 'none', label: 'Bald', title: 'Bald / No hair' },
  { value: 'short-clean', label: 'Short', title: 'Short Clean' },
  { value: 'short-messy', label: 'Short Messy', title: 'Short Messy' },
  { value: 'medium-clean', label: 'Medium', title: 'Medium Clean (shoulder length)' },
  { value: 'medium-messy', label: 'Med Messy', title: 'Medium Messy (shoulder length)' },
  { value: 'long-clean', label: 'Long', title: 'Long Clean (shoulder blades)' },
  { value: 'long-messy', label: 'Long Messy', title: 'Long Messy' },
  { value: 'ponytail-short', label: 'Ponytail S', title: 'Short Ponytail' },
  { value: 'ponytail-long', label: 'Ponytail L', title: 'Long Braid / Ponytail' },
];

/** "Casual (Tee + Pants)" → "Casual": the chip stays short, the full name lives in its tooltip. */
const shortPresetLabel = (label: string) => label.replace(/\s*\(.*\)\s*$/, '');

function HairControls({ id }: { id: string }) {
  const storedHair = useScene((s) => characterIn(s.doc, id)?.hair);
  const sex = useScene((s) => characterIn(s.doc, id)?.body.sex ?? DEFAULT_BODY.sex);
  const hair = storedHair ?? defaultHairForSex(sex);
  const colorLabelId = useId();
  const activeColor = hair.color.toLowerCase();

  return (
    <div className="hair-controls" style={{ display: 'grid', gap: 'var(--space-2)' }}>
      <div className="pose-chips" role="group" aria-label="Hair style">
        {HAIR_STYLE_OPTIONS.map((opt) => {
          const active = hair.style === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              className="pose-chip"
              aria-pressed={active}
              aria-label={opt.title}
              title={opt.title}
              data-testid={`hair-style-${opt.value}`}
              onClick={() => setHairAction({ style: opt.value }, id)}
              style={{ minWidth: 'var(--hit)', minHeight: 44 }}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      <div className="slider-row">
        <div className="slider-head">
          <span id={colorLabelId} className="slider-label">
            Hair colour
          </span>
        </div>
        <div
          role="radiogroup"
          aria-labelledby={colorLabelId}
          style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}
        >
          {HAIR_SWATCHES.map((swatch, idx) => {
            const active = activeColor === swatch.color.toLowerCase();
            return (
              <button
                key={swatch.id}
                type="button"
                role="radio"
                aria-checked={active}
                aria-label={swatch.label}
                title={swatch.label}
                data-testid={`hair-color-${idx}`}
                onClick={() => setHairAction({ color: swatch.color }, id)}
                style={{
                  width: 44,
                  height: 44,
                  display: 'grid',
                  placeItems: 'center',
                  padding: 0,
                  border: 0,
                  background: 'transparent',
                  cursor: 'pointer',
                  touchAction: 'manipulation',
                  WebkitTapHighlightColor: 'transparent',
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: '50%',
                    background: swatch.color,
                    boxShadow: active
                      ? '0 0 0 2px var(--surface, #1c1e24), 0 0 0 4px var(--accent, #4f8cff)'
                      : 'inset 0 0 0 1px rgba(255,255,255,0.22)',
                  }}
                />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function ClothingSegment<T extends string>({
  label,
  testPrefix,
  options,
  value,
  onChange,
}: {
  label: string;
  testPrefix: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
}) {
  const labelId = useId();
  return (
    <div className="slider-row">
      <div className="slider-head">
        <span id={labelId} className="slider-label">
          {label}
        </span>
      </div>
      <div
        className={
          options.length === 2
            ? 'segmented segmented-2'
            : options.length === 3
              ? 'segmented segmented-3'
              : 'segmented'
        }
        role="radiogroup"
        aria-labelledby={labelId}
      >
        {options.map((opt) => (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={opt.value === value}
            className="segment"
            data-testid={`clothing-${testPrefix}-${opt.value}`}
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function ClothingControls({ id }: { id: string }) {
  const stored = useScene((s) => characterIn(s.doc, id)?.clothing);
  const storedWearables = useScene((s) => characterIn(s.doc, id)?.wearables);
  const clothing = stored ?? DEFAULT_CLOTHING;
  const wearables = storedWearables ?? DEFAULT_WEARABLES;
  const colorLabelId = useId();
  const wearablesLabelId = useId();
  const activeColor = clothing.color.toLowerCase();

  return (
    <div className="clothing-controls" style={{ display: 'grid', gap: 'var(--space-2)' }}>
      <div className="pose-chips" role="group" aria-label="Outfit presets">
        {CLOTHING_PRESETS.map((preset) => {
          const active =
            clothing.top === preset.config.top &&
            clothing.bottom === preset.config.bottom &&
            clothing.outer === preset.config.outer;
          return (
            <button
              key={preset.id}
              type="button"
              className="pose-chip"
              aria-pressed={active}
              aria-label={preset.label}
              title={preset.label}
              data-testid={`clothing-preset-${preset.id}`}
              onClick={() =>
                applyClothingPresetAction(
                  {
                    top: preset.config.top,
                    bottom: preset.config.bottom,
                    outer: preset.config.outer,
                    color: preset.config.color ?? clothing.color,
                  },
                  id,
                )
              }
              style={{ minWidth: 'var(--hit)', minHeight: 44 }}
            >
              {shortPresetLabel(preset.label)}
            </button>
          );
        })}
      </div>

      <ClothingSegment
        label="Top"
        testPrefix="top"
        options={CLOTHING_TOP_OPTIONS}
        value={clothing.top}
        onChange={(top) => setClothingAction({ top }, id)}
      />
      <ClothingSegment
        label="Bottom"
        testPrefix="bottom"
        options={CLOTHING_BOTTOM_OPTIONS}
        value={clothing.bottom}
        onChange={(bottom) => setClothingAction({ bottom }, id)}
      />
      <ClothingSegment
        label="Outer"
        testPrefix="outer"
        options={CLOTHING_OUTER_OPTIONS}
        value={clothing.outer}
        onChange={(outer) => setClothingAction({ outer }, id)}
      />

      <div className="slider-row">
        <div className="slider-head">
          <span id={colorLabelId} className="slider-label">
            Outfit colour
          </span>
        </div>
        <div
          role="radiogroup"
          aria-labelledby={colorLabelId}
          style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}
        >
          {CLOTHING_SWATCHES.map((swatch, idx) => {
            const active = activeColor === swatch.color.toLowerCase();
            return (
              <button
                key={swatch.id}
                type="button"
                role="radio"
                aria-checked={active}
                aria-label={swatch.label}
                title={swatch.label}
                data-testid={`clothing-color-${idx}`}
                onClick={() => setClothingAction({ color: swatch.color }, id)}
                style={{
                  width: 44,
                  height: 44,
                  display: 'grid',
                  placeItems: 'center',
                  padding: 0,
                  border: 0,
                  background: 'transparent',
                  cursor: 'pointer',
                  touchAction: 'manipulation',
                  WebkitTapHighlightColor: 'transparent',
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: '50%',
                    background: swatch.color,
                    boxShadow: active
                      ? '0 0 0 2px var(--surface, #1c1e24), 0 0 0 4px var(--accent, #4f8cff)'
                      : 'inset 0 0 0 1px rgba(255,255,255,0.22)',
                  }}
                />
              </button>
            );
          })}
        </div>
      </div>

      <div className="slider-row">
        <div className="slider-head">
          <span id={wearablesLabelId} className="slider-label">
            Wearables
          </span>
        </div>
        <div className="pose-chips" role="group" aria-labelledby={wearablesLabelId}>
          <button
            type="button"
            className="pose-chip"
            aria-pressed={wearables.glasses}
            data-testid="wearable-glasses"
            onClick={() => setWearablesAction({ glasses: !wearables.glasses }, id)}
            style={{ minWidth: 'var(--hit)', minHeight: 44 }}
          >
            Glasses
          </button>
          <button
            type="button"
            className="pose-chip"
            aria-pressed={wearables.hat}
            data-testid="wearable-hat"
            onClick={() => setWearablesAction({ hat: !wearables.hat }, id)}
            style={{ minWidth: 'var(--hit)', minHeight: 44 }}
          >
            Hat
          </button>
        </div>
      </div>
    </div>
  );
}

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
          Body shape sliders and clothing apply to the built-in studio figure. You can still adjust
          Height and pose every joint on this custom model.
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
    <div className="body-controls" style={{ display: 'grid', gap: 'var(--space-2)' }}>
      <section className="control-section" aria-label="Figure and style">
        <FigureTypeControl id={id} />
        <StyleControl id={id} />
        <BodySlider id={id} spec={STYLE_AMOUNT} />
      </section>

      <Section title="Body Shape" defaultOpen={true} testId="section-body-shape">
        {SLIDERS.map((spec) => (
          <BodySlider key={spec.key} id={id} spec={spec} />
        ))}
      </Section>

      <Section title="Hair" defaultOpen={true} testId="section-hair">
        <HairControls id={id} />
      </Section>

      <Section title="Clothing & Wearables" defaultOpen={false} testId="section-clothing">
        <ClothingControls id={id} />
      </Section>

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
