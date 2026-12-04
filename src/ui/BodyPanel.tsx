import { useId, useRef, useState } from 'react';
import {
  CLOTHING_PRESETS,
  CLOTHING_SWATCHES,
  DEFAULT_BODY,
  DEFAULT_CLOTHING,
  DEFAULT_WEARABLES,
  HAIR_SWATCHES,
  defaultHairForGender,
} from '../doc/defaults';
import type {
  BodyParams,
  BodyStyle,
  ClothingBottom,
  ClothingOuter,
  ClothingShoes,
  ClothingTop,
  HairStyle,
  HeldItem,
} from '../doc/types';
import { CLOTHING_SUITS, characterIn } from '../doc/types';
import { useScene } from '../store/sceneStore';
import {
  applyClothingPresetAction,
  setClothingAction,
  setHairAction,
  setWearablesAction,
} from './actions';
import { ResetIcon, WeightBrushIcon } from './icons';
import { enterWeightPaintAction } from './importActions';
import { DetailsSection } from './DetailsSection';
import { RangeSlider } from './RangeSlider';
import { Section } from './Section';
import { useUi } from './uiStore';

export type BodyPanelMode = 'shape' | 'style' | 'all';
type StyleSubTab = 'hair' | 'clothes' | 'wearables';

type StyleSubTabSlice = {
  styleSubTab?: StyleSubTab;
  setStyleSubTab?: (sub: StyleSubTab) => void;
};

function useStyleSubTab(): [StyleSubTab, (sub: StyleSubTab) => void] {
  const stored = useUi((s) => (s as unknown as StyleSubTabSlice).styleSubTab);
  const storedSetter = useUi((s) => (s as unknown as StyleSubTabSlice).setStyleSubTab);
  const [local, setLocal] = useState<StyleSubTab>('hair');
  const current = stored ?? local;
  const set = (sub: StyleSubTab) => {
    if (storedSetter) storedSetter(sub);
    else setLocal(sub);
  };
  return [current, set];
}

const STYLE_SUB_TABS: readonly { id: StyleSubTab; label: string; testId: string }[] = [
  { id: 'hair', label: 'Hair', testId: 'subtab-hair' },
  { id: 'clothes', label: 'Clothes', testId: 'subtab-clothes' },
  { id: 'wearables', label: 'Wearables', testId: 'subtab-wearables' },
];

type NumKey = Exclude<keyof BodyParams, 'style' | 'details'>;

interface SliderSpec {
  key: NumKey;
  label: string;
  min: number;
  max: number;
  fallback?: number;
  testId?: string;
  ends?: [string, string];
  /** shown only when this returns true for the current body */
  when?: (b: BodyParams) => boolean;
}

const FIGURE_TYPES: { id: 'female' | 'neutral' | 'male'; label: string; gender: number }[] = [
  { id: 'female', label: 'Female', gender: 0 },
  { id: 'neutral', label: 'Neutral', gender: 0.5 },
  { id: 'male', label: 'Male', gender: 1 },
];

/**
 * MakeHuman's main (macro) sliders with their full 0…1 range, like MPFB's Model panel. Breast
 * firmness is only offered while the figure leans female.
 */
const SLIDERS: SliderSpec[] = [
  { key: 'gender', label: 'Gender', min: 0, max: 1, testId: 'slider-body-gender', ends: ['Female', 'Male'] },
  { key: 'age', label: 'Age', min: 0, max: 1, testId: 'slider-body-age', ends: ['Baby', 'Old'] },
  { key: 'muscle', label: 'Muscle', min: 0, max: 1, testId: 'slider-body-muscle', ends: ['Minimum', 'Maximum'] },
  { key: 'weight', label: 'Weight', min: 0, max: 1, testId: 'slider-body-weight', ends: ['Minimum', 'Maximum'] },
  { key: 'height', label: 'Height', min: 0, max: 1, testId: 'slider-body-height', ends: ['Short', 'Tall'] },
  { key: 'proportions', label: 'Proportions', min: 0, max: 1, testId: 'slider-body-proportions', ends: ['Uncommon', 'Ideal'] },
  { key: 'cupsize', label: 'Breast size', min: 0, max: 1, testId: 'slider-body-cupsize', ends: ['Small', 'Large'] },
  {
    key: 'firmness',
    label: 'Breast firmness',
    min: 0,
    max: 1,
    testId: 'slider-body-firmness',
    ends: ['Soft', 'Firm'],
    when: (b) => b.gender < 0.5,
  },
];
const HEAD_SIZE: SliderSpec = { key: 'headSize', label: 'Head size', min: -1, max: 1, testId: 'slider-body-headsize' };
const STYLE_AMOUNT: SliderSpec = { key: 'styleAmount', label: 'Style strength', min: 0, max: 1 };

const STYLES: { value: BodyStyle; label: string }[] = [
  { value: 'realistic', label: 'Realistic' },
  { value: 'anime', label: 'Anime' },
  { value: 'chibi', label: 'Chibi' },
  { value: 'heroic', label: 'Heroic' },
];

const CARD_STYLE = {
  marginTop: 0,
  gap: 'var(--space-2)',
} as const;

const CARD_TITLE_STYLE = {
  fontSize: 'var(--fs-xs)',
  fontWeight: 600,
  letterSpacing: '0.06em',
  textTransform: 'uppercase' as const,
  color: 'var(--text-muted)',
};

function useTargetId(): string | undefined {
  return useScene((s) => s.selection?.objectId ?? s.activeObjectId ?? s.doc.order[0]);
}

function setBody<K extends keyof BodyParams>(id: string, key: K, value: BodyParams[K]) {
  useScene.getState().edit((d) => {
    const o = characterIn(d, id);
    if (o) o.body[key] = value;
  });
}

function resetBodyAction(id: string): void {
  useScene.getState().edit((d) => {
    const o = characterIn(d, id);
    if (o) o.body = { ...DEFAULT_BODY, details: {} };
  });
}

function BodySlider({ id, spec }: { id: string; spec: SliderSpec }) {
  const fallback = spec.fallback ?? DEFAULT_BODY[spec.key];
  const value = useScene((s) => characterIn(s.doc, id)?.body[spec.key] ?? fallback);
  return (
    <RangeSlider
      label={spec.label}
      min={spec.min}
      max={spec.max}
      value={value}
      ends={spec.ends}
      testId={spec.testId}
      valueTestId={`value-${spec.key}`}
      historyName={`Body: ${spec.label}`}
      onChange={(v) => setBody(id, spec.key, v)}
      onReset={() => setBody(id, spec.key, fallback)}
    />
  );
}

function FigureTypeControl({ id }: { id: string }) {
  const gender = useScene((s) => characterIn(s.doc, id)?.body.gender ?? DEFAULT_BODY.gender);
  const labelId = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const activeId: 'female' | 'neutral' | 'male' = gender <= 0.25 ? 'female' : gender >= 0.75 ? 'male' : 'neutral';
  const current = FIGURE_TYPES.findIndex((f) => f.id === activeId);
  const choose = (i: number) => {
    const idx = (i + FIGURE_TYPES.length) % FIGURE_TYPES.length;
    const next = FIGURE_TYPES[idx]!;
    setBody(id, 'gender', next.gender);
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
            data-testid={`body-gender-${f.id}`}
            onClick={() => setBody(id, 'gender', f.gender)}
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
          Proportions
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
  { value: 'polo', label: 'Polo' },
  { value: 'tank', label: 'Tank' },
  { value: 'jacket', label: 'Jacket' },
];
const SUIT_OPTIONS: { value: ClothingTop; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'heroine-suit-1', label: 'Heroine 1' },
  { value: 'heroine-suit-1-black', label: 'Heroine 1 Black' },
  { value: 'heroine-suit-7', label: 'Heroine 7' },
  { value: 'heroine-suit-7-black', label: 'Heroine 7 Black' },
  { value: 'm-suit-01', label: 'Suit M-01' },
  { value: 'm-suit-01-black', label: 'Suit M-01 Black' },
];
const HELD_OPTIONS: { value: HeldItem; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'akm', label: 'AKM' },
  { value: 'l1a1', label: 'L1A1' },
  { value: 'm1911', label: 'Pistol' },
  { value: 'bow', label: 'Bow' },
];
const isSuit = (top: ClothingTop) => (CLOTHING_SUITS as readonly string[]).includes(top);
const CLOTHING_BOTTOM_OPTIONS: { value: ClothingBottom; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'shorts', label: 'Shorts' },
  { value: 'pants', label: 'Pants' },
  { value: 'cargo', label: 'Cargo' },
  { value: 'skirt', label: 'Long Skirt' },
  { value: 'tiered-skirt', label: 'Tiered Skirt' },
];
const CLOTHING_SHOES_OPTIONS: { value: ClothingShoes; label: string }[] = [
  { value: 'none', label: 'Barefoot' },
  { value: 'sneakers', label: 'Sneakers' },
  { value: 'dress-shoes', label: 'Dress' },
  { value: 'boots', label: 'Boots' },
  { value: 'flats', label: 'Flats' },
];
const SHOE_SWATCHES = [
  { color: '#2e2a27', label: 'Black' },
  { color: '#6b4a32', label: 'Brown' },
  { color: '#e9e6df', label: 'White' },
  { color: '#2f3d5c', label: 'Navy' },
];
const CLOTHING_OUTER_OPTIONS: { value: ClothingOuter; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'cape', label: 'Cape' },
];

const HAIR_STYLE_OPTIONS: { value: HairStyle; label: string; title: string }[] = [
  { value: 'none', label: 'Bald', title: 'Bald / No hair' },
  { value: 'short-messy', label: 'Short Messy', title: 'Short Messy' },
  { value: 'short-wavy', label: 'Short Wavy', title: 'Short Wavy' },
  { value: 'strawberry-cloud', label: 'Curly', title: 'Strawberry Cloud (short curls)' },
  { value: 'messy-layers', label: 'Layers', title: 'Messy Layers (shoulder length)' },
  { value: 'straight-bangs', label: 'Bangs', title: 'Straight Bangs (long, with a fringe)' },
  { value: 'long-straight', label: 'Long Straight', title: 'Long Straight' },
  { value: 'long-tousled', label: 'Long Tousled', title: 'Long Tousled' },
  { value: 'side-braid', label: 'Side Braid', title: 'Side Braid' },
  { value: 'bob-cut', label: 'Bob Cut', title: 'Bob Cut (with a fringe)' },
  { value: 'anime-bob', label: 'Anime Bob', title: 'Anime Bob' },
];

const shortPresetLabel = (label: string) => label.replace(/\s*\(.*\)\s*$/, '');

function HairControls({ id }: { id: string }) {
  const storedHair = useScene((s) => characterIn(s.doc, id)?.hair);
  const gender = useScene((s) => characterIn(s.doc, id)?.body.gender ?? DEFAULT_BODY.gender);
  const hair = storedHair ?? defaultHairForGender(gender);
  const colorLabelId = useId();
  const activeColor = hair.color.toLowerCase();

  return (
    <div className="studio-card rp-card hair-controls" data-testid="section-hair" style={CARD_STYLE}>
      <span style={CARD_TITLE_STYLE}>Hairstyle</span>
      <div className="pose-chips" role="group" aria-label="Hair style" style={{ margin: 0 }}>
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
          style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}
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
                      ? '0 0 0 2px var(--surface-raised), 0 0 0 4px var(--accent)'
                      : 'inset 0 0 0 1px var(--border-strong)',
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
  const clothing = stored ?? DEFAULT_CLOTHING;
  const colorLabelId = useId();
  const activeColor = clothing.color.toLowerCase();

  return (
    <div className="studio-card rp-card clothing-controls" data-testid="section-clothing" style={CARD_STYLE}>
      <span style={CARD_TITLE_STYLE}>Quick Outfits</span>
      <div className="pose-chips" role="group" aria-label="Outfit presets" style={{ margin: 0 }}>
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
        value={isSuit(clothing.top) ? 'none' : clothing.top}
        onChange={(top) => setClothingAction({ top }, id)}
      />
      <ClothingSegment
        label="Full suit (replaces top and bottom)"
        testPrefix="suit"
        options={SUIT_OPTIONS}
        value={isSuit(clothing.top) ? clothing.top : 'none'}
        onChange={(top) => setClothingAction({ top: top === 'none' && !isSuit(clothing.top) ? clothing.top : top }, id)}
      />
      <ClothingSegment
        label="Bottom"
        testPrefix="bottom"
        options={CLOTHING_BOTTOM_OPTIONS}
        value={clothing.bottom}
        onChange={(bottom) => setClothingAction({ bottom }, id)}
      />
      <ClothingSegment
        label="Shoes"
        testPrefix="shoes"
        options={CLOTHING_SHOES_OPTIONS}
        value={clothing.shoes ?? 'none'}
        onChange={(shoes) => setClothingAction({ shoes }, id)}
      />
      {(clothing.shoes ?? 'none') !== 'none' && (
        <div className="pose-chips" role="radiogroup" aria-label="Shoe colour" style={{ margin: 0 }}>
          {SHOE_SWATCHES.map((sw, idx) => (
            <button
              key={sw.color}
              type="button"
              role="radio"
              className="pose-chip"
              aria-checked={(clothing.shoesColor ?? DEFAULT_CLOTHING.shoesColor) === sw.color}
              data-testid={`shoes-color-${idx}`}
              onClick={() => setClothingAction({ shoesColor: sw.color }, id)}
            >
              <span aria-hidden="true" style={{ width: 14, height: 14, borderRadius: 7, background: sw.color, boxShadow: 'inset 0 0 0 1px rgba(0,0,0,0.25)' }} />
              <span style={{ marginLeft: 6 }}>{sw.label}</span>
            </button>
          ))}
        </div>
      )}
      <ClothingSegment
        label="Held item"
        testPrefix="held"
        options={HELD_OPTIONS}
        value={clothing.held ?? 'none'}
        onChange={(held) => setClothingAction({ held }, id)}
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
          style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}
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
                      ? '0 0 0 2px var(--surface-raised), 0 0 0 4px var(--accent)'
                      : 'inset 0 0 0 1px var(--border-strong)',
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

function WearablesControls({ id }: { id: string }) {
  const storedWearables = useScene((s) => characterIn(s.doc, id)?.wearables);
  const wearables = storedWearables ?? DEFAULT_WEARABLES;

  return (
    <div className="studio-card rp-card" data-testid="section-wearables" style={CARD_STYLE}>
      <span style={CARD_TITLE_STYLE}>Accessories</span>
      <div className="action-grid" role="group" aria-label="Wearables">
        <button
          type="button"
          className="action-btn"
          aria-pressed={wearables.glasses}
          data-testid="wearable-glasses"
          onClick={() => setWearablesAction({ glasses: !wearables.glasses }, id)}
          style={{
            flexDirection: 'column',
            alignItems: 'flex-start',
            justifyContent: 'center',
            gap: 2,
            minHeight: 64,
            padding: 'var(--space-2) var(--space-3)',
          }}
        >
          <span style={{ fontWeight: 600 }}>Glasses</span>
          <span
            style={{
              fontSize: 'var(--fs-xs)',
              color: wearables.glasses ? 'inherit' : 'var(--text-muted)',
            }}
          >
            {wearables.glasses ? 'Wearing' : 'Off'}
          </span>
        </button>

        <button
          type="button"
          className="action-btn"
          aria-pressed={wearables.hat}
          data-testid="wearable-hat"
          onClick={() => setWearablesAction({ hat: !wearables.hat }, id)}
          style={{
            flexDirection: 'column',
            alignItems: 'flex-start',
            justifyContent: 'center',
            gap: 2,
            minHeight: 64,
            padding: 'var(--space-2) var(--space-3)',
          }}
        >
          <span style={{ fontWeight: 600 }}>Hat (Fedora)</span>
          <span
            style={{
              fontSize: 'var(--fs-xs)',
              color: wearables.hat ? 'inherit' : 'var(--text-muted)',
            }}
          >
            {wearables.hat ? 'Wearing' : 'Off'}
          </span>
        </button>
      </div>
    </div>
  );
}

/** Body shape & wardrobe controls; split into `shape` vs `style` so each view fits ~1 screen. */
export function BodyControls({ mode = 'shape' }: { mode?: BodyPanelMode }) {
  const id = useTargetId();
  const obj = useScene((s) => (id ? characterIn(s.doc, id) : undefined));
  const [styleSubTab, setStyleSubTab] = useStyleSubTab();

  if (!id || !obj) return <p className="panel-empty">No character in the scene.</p>;

  if (obj.customAsset) {
    return (
      <div className="body-controls" style={{ display: 'grid', gap: 'var(--space-2)' }}>
        {(mode === 'shape' || mode === 'all') && (
          <div className="studio-card rp-card" style={CARD_STYLE}>
            <BodySlider id={id} spec={HEIGHT_SLIDER} />
          </div>
        )}
        <div className="studio-card rp-card body-custom-card" data-testid="body-custom-card" style={CARD_STYLE}>
          <span style={{ fontSize: 'var(--fs-s)', lineHeight: '19px', color: 'var(--text-muted)' }}>
            Built-in body sliders, hair, and clothing apply to the studio figure. You can still
            adjust Height, pose every joint, and refine skin weights on this custom model.
          </span>
          <button
            type="button"
            className="btn btn-accent body-edit-weights-btn"
            data-testid="btn-edit-weights"
            onClick={() => enterWeightPaintAction(obj.id)}
          >
            <WeightBrushIcon />
            <span>Edit Skin Weights (Brush)</span>
          </button>
        </div>
      </div>
    );
  }

  const showShape = mode === 'shape' || mode === 'all';
  const showStyle = mode === 'style' || mode === 'all';

  return (
    <div className="body-controls" style={{ display: 'grid', gap: 'var(--space-2)' }}>
      {showShape && (
        <>
          <div className="studio-card rp-card" aria-label="Figure and proportions" style={CARD_STYLE}>
            <FigureTypeControl id={id} />
            <StyleControl id={id} />
            {obj.body.style !== 'realistic' && <BodySlider id={id} spec={STYLE_AMOUNT} />}
            <BodySlider id={id} spec={HEAD_SIZE} />
          </div>

          <div className="studio-card rp-card" style={{ marginTop: 0, padding: '0 12px', gap: 0 }}>
            <Section
              title="Body Shape"
              defaultOpen={true}
              testId="section-body-shape"
              rightAction={
                <button
                  type="button"
                  className="btn btn-quiet studio-head-btn"
                  data-testid="action-reset-body"
                  onClick={() => resetBodyAction(id)}
                >
                  <ResetIcon />
                  <span>Reset Body</span>
                </button>
              }
            >
              {SLIDERS.filter((spec) => !spec.when || spec.when(obj.body)).map((spec) => (
                <BodySlider key={spec.key} id={id} spec={spec} />
              ))}
              <p className="panel-hint" style={{ margin: 0 }}>
                Double-tap any label to reset it.
              </p>
            </Section>
          </div>

          <div className="studio-card rp-card" style={{ marginTop: 0, padding: '0 12px', gap: 0 }}>
            <Section title="Details" defaultOpen={false} testId="section-body-details">
              <DetailsSection id={id} />
            </Section>
          </div>
        </>
      )}

      {showStyle && (
        <>
          <div className="rp-pills rp-subpills" role="tablist" aria-label="Style category" style={{ margin: 0 }}>
            {STYLE_SUB_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                className="rp-pill rp-subpill"
                aria-selected={styleSubTab === t.id}
                data-testid={t.testId}
                onClick={() => setStyleSubTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          {styleSubTab === 'hair' && <HairControls id={id} />}
          {styleSubTab === 'clothes' && <ClothingControls id={id} />}
          {styleSubTab === 'wearables' && <WearablesControls id={id} />}
        </>
      )}
    </div>
  );
}

/** Body inspector panel (`shape` or `style` mode inside SelectedPanel). */
export function BodyPanel({ mode = 'shape' }: { mode?: BodyPanelMode }) {
  return (
    <div data-testid="body-panel" style={{ minWidth: 0 }}>
      <BodyControls mode={mode} />
    </div>
  );
}
