import { useEffect, useId, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import {
  updateColorGrade,
  updateLineArt,
  updateLook,
  updatePostEffects,
} from '../look/lookOps';
import {
  LOOK_PRESET_LIST,
  TONE_MAPPING_CATALOG,
  VIEWPORT_STYLE_CATALOG,
  isDiagnosticStyle,
} from '../look/presets';
import {
  deleteCustomLookPreset,
  loadCustomLookPresets,
  MAX_LOOK_PRESET_NAME,
  saveCustomLookPreset,
  type CustomLookPreset,
} from '../persist/lookPresets';
import { BLOOM_ALLOWED, SSAO_ALLOWED, useQuality } from '../platform/quality';
import { useScene } from '../store/sceneStore';
import {
  applyCustomLookAction,
  applyLookPresetAction,
  beginLookSliderEdit,
  commitLookSliderEdit,
  editLookSlider,
  resetColorGradeAction,
  resetLookAction,
  saveQuickPngAction,
  setViewportStyleAction,
  updateLineArtAction,
  updateLookAction,
  updatePostEffectsAction,
} from './actions';
import { ExportLayersIcon, ExportPngIcon, LookIcon, ResetIcon, TrashIcon } from './icons';
import { notify } from './notify';
import { Section } from './Section';
import { useUi } from './uiStore';

type LookSubTab = 'style' | 'tone' | 'fx';

type LookSubTabSlice = {
  lookSubTab?: LookSubTab;
  setLookSubTab?: (sub: LookSubTab) => void;
};

function useLookSubTab(): [LookSubTab, (sub: LookSubTab) => void] {
  const stored = useUi((s) => (s as unknown as LookSubTabSlice).lookSubTab);
  const storedSetter = useUi((s) => (s as unknown as LookSubTabSlice).setLookSubTab);
  const [local, setLocal] = useState<LookSubTab>('style');
  const current = stored ?? local;
  const set = (sub: LookSubTab) => {
    if (storedSetter) storedSetter(sub);
    else setLocal(sub);
  };
  return [current, set];
}

function jumpToCameraFocus(): void {
  const ui = useUi.getState() as unknown as {
    setStudioSubTab: (sub: 'light' | 'camera' | 'look') => void;
    setCameraSubTab?: (sub: 'lens' | 'focus' | 'shots') => void;
  };
  ui.setStudioSubTab('camera');
  ui.setCameraSubTab?.('focus');
}

const LOOK_TABS: readonly { id: LookSubTab; label: string; testId: string }[] = [
  { id: 'style', label: 'Style', testId: 'look-subtab-style' },
  { id: 'tone', label: 'Tone', testId: 'look-subtab-tone' },
  { id: 'fx', label: 'FX', testId: 'look-subtab-fx' },
];

const CLAY_SWATCHES = [
  { label: 'Plaster White', hex: '#eceae4' },
  { label: 'Warm Putty', hex: '#cfc2b0' },
  { label: 'Terracotta', hex: '#b86b4b' },
  { label: 'Cool Slate', hex: '#6d7a89' },
  { label: 'Charcoal', hex: '#2b2e34' },
] as const;

const LINE_ART_CHIPS = [
  { label: 'Black on Cream', inkColor: '#111216', paperColor: '#f7f4ec' },
  { label: 'Blueprint Blue', inkColor: '#1d4ed8', paperColor: '#ffffff' },
  { label: 'Sepia on Warm', inkColor: '#5c3d2e', paperColor: '#f3ead8' },
] as const;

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

interface LookSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  formatValue: (v: number) => string;
  onChange: (v: number) => void;
  commitLabel: string;
  testId?: string;
  neutral?: number;
  disabled?: boolean;
}

function LookSlider({
  label,
  value,
  min,
  max,
  step,
  formatValue,
  onChange,
  commitLabel,
  testId,
  neutral,
  disabled,
}: LookSliderProps) {
  const inputId = useId();
  const dragging = useRef(false);
  const dragCleanup = useRef<(() => void) | null>(null);

  const endDrag = () => {
    dragCleanup.current?.();
    if (!dragging.current) return;
    dragging.current = false;
    commitLookSliderEdit(commitLabel);
  };

  useEffect(() => endDrag, []);

  const onPointerDown = (e: ReactPointerEvent) => {
    if (disabled || dragging.current) return;
    dragging.current = true;
    beginLookSliderEdit(commitLabel);
    const pointerId = e.pointerId;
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

  const span = max - min || 1;
  const t = (x: number) => Math.max(0, Math.min(1, (x - min) / span));
  const origin = neutral !== undefined ? t(neutral) : 0;
  const lo = Math.min(origin, t(value));
  const hi = Math.max(origin, t(value));
  const at = (k: number) => `calc(14px + (100% - 28px) * ${k.toFixed(4)})`;
  const style = { '--fill-a': lo === 0 ? '0px' : at(lo), '--fill-b': at(hi) } as CSSProperties;

  return (
    <div className="slider-row">
      <div className="slider-head">
        <label htmlFor={inputId} className="slider-label">
          {label}
        </label>
        <output htmlFor={inputId} className="slider-value">
          {formatValue(value)}
        </output>
      </div>
      <input
        id={inputId}
        className="slider"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={style}
        disabled={disabled}
        aria-label={label}
        data-testid={testId}
        onPointerDown={onPointerDown}
        onChange={(e) => onChange(Number(e.currentTarget.value))}
      />
    </div>
  );
}

/** Studio → Look controls: split cleanly into Style, Tone, and FX (DOF lives in Camera → Focus; Transparent lives in Export). */
export function LookPanel() {
  const look = useScene((s) => s.doc.look);
  const exportingPng = useUi((s) => s.exportingPng);
  const qualityLevel = useQuality((s) => s.level);
  const [subTab, setSubTab] = useLookSubTab();

  const bloomSwitchId = useId();
  const ssaoSwitchId = useId();
  const clayPickerId = useId();
  const inkPickerId = useId();
  const paperPickerId = useId();
  const silFigPickerId = useId();
  const silBgPickerId = useId();

  const [customPresets, setCustomPresets] = useState<CustomLookPreset[]>([]);
  const [customName, setCustomName] = useState('');
  const [savingCustom, setSavingCustom] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadCustomLookPresets().then((list) => {
      if (!cancelled) setCustomPresets(list);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSaveCustom = async () => {
    if (savingCustom) return;
    setSavingCustom(true);
    try {
      const saved = await saveCustomLookPreset(customName, look);
      setCustomPresets((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)].slice(0, 24));
      setCustomName('');
      notify(`Saved "${saved.name}"`);
    } finally {
      setSavingCustom(false);
    }
  };

  const handleDeleteCustom = async (id: string) => {
    const next = await deleteCustomLookPreset(id);
    setCustomPresets(next);
  };

  const diagnostic = isDiagnosticStyle(look.style);
  const bloomAllowed = BLOOM_ALLOWED[qualityLevel];
  const ssaoAllowed = SSAO_ALLOWED[qualityLevel];
  const signedPct = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v)}%`;

  return (
    <div
      className="studio-panel look-panel"
      data-testid="look-panel"
      style={{ display: 'grid', gap: 'var(--space-2)' }}
    >
      <div className="rp-pills rp-subpills" role="tablist" aria-label="Look section" style={{ margin: 0 }}>
        {LOOK_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            className="rp-pill rp-subpill"
            aria-selected={subTab === t.id}
            data-testid={t.testId}
            onClick={() => setSubTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'style' && (
        <>
          <div className="studio-card rp-card" data-testid="section-look-style" style={CARD_STYLE}>
            <span style={CARD_TITLE_STYLE}>Rendering Style</span>
            <div className="look-style-grid" role="group" aria-label="Rendering style">
              {VIEWPORT_STYLE_CATALOG.map((styleDef) => {
                const active = look.style === styleDef.id;
                return (
                  <button
                    key={styleDef.id}
                    type="button"
                    className="look-style-btn"
                    aria-pressed={active}
                    data-testid={`look-style-${styleDef.id}`}
                    onClick={() => setViewportStyleAction(styleDef.id)}
                  >
                    <LookIcon />
                    <span className="look-style-name">{styleDef.label}</span>
                  </button>
                );
              })}
            </div>

            {look.style === 'clay' && (
              <div className="studio-subcard" style={{ marginTop: 0 }}>
                <span className="slider-label">Clay shade</span>
                <div className="look-swatch-row">
                  {CLAY_SWATCHES.map((swatch) => (
                    <button
                      key={swatch.hex}
                      type="button"
                      className="look-swatch"
                      style={{ background: swatch.hex }}
                      aria-label={swatch.label}
                      title={swatch.label}
                      aria-pressed={look.clayColor.toLowerCase() === swatch.hex}
                      onClick={() => updateLookAction({ clayColor: swatch.hex })}
                    />
                  ))}
                  <label htmlFor={clayPickerId} className="sr-only">
                    Custom clay colour
                  </label>
                  <input
                    id={clayPickerId}
                    type="color"
                    className="look-color-input"
                    value={look.clayColor}
                    aria-label="Custom clay colour"
                    data-testid="clay-color-input"
                    onChange={(e) => updateLookAction({ clayColor: e.currentTarget.value })}
                  />
                </div>
              </div>
            )}

            {look.style === 'toon' && (
              <div className="studio-subcard" style={{ marginTop: 0 }}>
                <LookSlider
                  label="Ink outline strength"
                  value={Math.round(look.toonEdgeStrength * 100)}
                  min={0}
                  max={100}
                  step={1}
                  formatValue={(v) => `${Math.round(v)}%`}
                  onChange={(v) => editLookSlider((d) => updateLook(d, { toonEdgeStrength: v / 100 }))}
                  commitLabel="Look: Ink outline strength"
                  testId="slider-toon-edge"
                />
              </div>
            )}

            {look.style === 'line-art' && (
              <div className="studio-subcard" style={{ marginTop: 0 }}>
                <LookSlider
                  label="Line thickness"
                  value={look.lineArt.thickness}
                  min={0.5}
                  max={3}
                  step={0.05}
                  formatValue={(v) => `${v.toFixed(2)} px`}
                  onChange={(v) => editLookSlider((d) => updateLineArt(d, { thickness: v }))}
                  commitLabel="Look: Line thickness"
                  testId="slider-line-thickness"
                />
                <LookSlider
                  label="Detail sensitivity"
                  value={Math.round(look.lineArt.sensitivity * 100)}
                  min={10}
                  max={100}
                  step={1}
                  formatValue={(v) => `${Math.round(v)}%`}
                  onChange={(v) => editLookSlider((d) => updateLineArt(d, { sensitivity: v / 100 }))}
                  commitLabel="Look: Detail sensitivity"
                  testId="slider-line-sensitivity"
                />
                <div className="studio-two-col">
                  <label className="light-tint-label" htmlFor={inkPickerId}>
                    <span>Ink</span>
                    <input
                      id={inkPickerId}
                      type="color"
                      className="look-color-input"
                      value={look.lineArt.inkColor}
                      aria-label="Ink colour"
                      data-testid="line-art-ink-color"
                      onChange={(e) => updateLineArtAction({ inkColor: e.currentTarget.value })}
                    />
                  </label>
                  <label className="light-tint-label" htmlFor={paperPickerId}>
                    <span>Paper</span>
                    <input
                      id={paperPickerId}
                      type="color"
                      className="look-color-input"
                      value={look.lineArt.paperColor}
                      aria-label="Paper colour"
                      data-testid="line-art-paper-color"
                      onChange={(e) => updateLineArtAction({ paperColor: e.currentTarget.value })}
                    />
                  </label>
                </div>
                <div className="look-swatch-row">
                  {LINE_ART_CHIPS.map((chip) => {
                    const active =
                      look.lineArt.inkColor.toLowerCase() === chip.inkColor &&
                      look.lineArt.paperColor.toLowerCase() === chip.paperColor;
                    return (
                      <button
                        key={chip.label}
                        type="button"
                        className="pose-chip"
                        aria-pressed={active}
                        onClick={() =>
                          updateLineArtAction({ inkColor: chip.inkColor, paperColor: chip.paperColor })
                        }
                      >
                        {chip.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {look.style === 'silhouette' && (
              <div className="studio-subcard" style={{ marginTop: 0 }}>
                <div className="studio-two-col">
                  <label className="light-tint-label" htmlFor={silFigPickerId}>
                    <span>Figure</span>
                    <input
                      id={silFigPickerId}
                      type="color"
                      className="look-color-input"
                      value={look.silhouetteColor}
                      aria-label="Silhouette figure colour"
                      data-testid="silhouette-figure-color"
                      onChange={(e) => updateLookAction({ silhouetteColor: e.currentTarget.value })}
                    />
                  </label>
                  <label className="light-tint-label" htmlFor={silBgPickerId}>
                    <span>Background</span>
                    <input
                      id={silBgPickerId}
                      type="color"
                      className="look-color-input"
                      value={look.silhouetteBgColor}
                      aria-label="Silhouette background colour"
                      data-testid="silhouette-bg-color"
                      onChange={(e) => updateLookAction({ silhouetteBgColor: e.currentTarget.value })}
                    />
                  </label>
                </div>
                <button
                  type="button"
                  className="btn btn-quiet studio-cta"
                  data-testid="btn-invert-silhouette"
                  onClick={() =>
                    updateLookAction({
                      silhouetteColor: look.silhouetteBgColor,
                      silhouetteBgColor: look.silhouetteColor,
                    })
                  }
                >
                  Invert Figure &amp; Background
                </button>
              </div>
            )}

            {look.style === 'depth' && (
              <div className="studio-subcard" style={{ marginTop: 0 }}>
                <LookSlider
                  label="Near distance"
                  value={look.depthNear}
                  min={0.05}
                  max={20}
                  step={0.05}
                  formatValue={(v) => `${v.toFixed(2)} m`}
                  onChange={(v) =>
                    editLookSlider((d) =>
                      updateLook(d, {
                        depthNear: v,
                        depthFar: Math.max(d.look.depthFar, v + 0.1),
                      }),
                    )
                  }
                  commitLabel="Look: Depth near"
                  testId="slider-depth-near"
                />
                <LookSlider
                  label="Far distance"
                  value={look.depthFar}
                  min={0.5}
                  max={80}
                  step={0.1}
                  formatValue={(v) => `${v.toFixed(1)} m`}
                  onChange={(v) =>
                    editLookSlider((d) =>
                      updateLook(d, {
                        depthFar: Math.max(v, d.look.depthNear + 0.1),
                      }),
                    )
                  }
                  commitLabel="Look: Depth far"
                  testId="slider-depth-far"
                />
              </div>
            )}
          </div>

          <div className="studio-card rp-card" style={CARD_STYLE}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={CARD_TITLE_STYLE}>Look Presets</span>
              <span className="outliner-badge">
                {LOOK_PRESET_LIST.find((p) => p.id === look.preset)?.label ?? 'Custom'}
              </span>
            </div>
            <div className="look-preset-grid" role="group" aria-label="Look presets">
              {LOOK_PRESET_LIST.map((preset) => {
                const active = look.preset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className="look-preset-card"
                    aria-pressed={active}
                    data-testid={`look-preset-${preset.id}`}
                    onClick={() => applyLookPresetAction(preset.id)}
                  >
                    <span className="light-preset-swatches" aria-hidden="true">
                      <span className="light-swatch-dot" style={{ background: preset.swatches[0] }} />
                      <span className="light-swatch-dot" style={{ background: preset.swatches[1] }} />
                    </span>
                    <span className="look-preset-name">{preset.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="studio-card rp-card" style={{ marginTop: 0, padding: '0 12px', gap: 0 }}>
            <Section
              title="My Saved Looks"
              badge={customPresets.length > 0 ? String(customPresets.length) : undefined}
              defaultOpen={true}
              testId="section-my-looks"
            >
              <div className="look-save-row">
                <input
                  type="text"
                  className="look-input"
                  placeholder="Name this look…"
                  maxLength={MAX_LOOK_PRESET_NAME}
                  value={customName}
                  aria-label="Custom look name"
                  data-testid="custom-look-name"
                  onChange={(e) => setCustomName(e.currentTarget.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleSaveCustom();
                  }}
                />
                <button
                  type="button"
                  className="btn btn-accent look-save-btn"
                  disabled={savingCustom}
                  data-testid="btn-save-custom-look"
                  onClick={() => void handleSaveCustom()}
                >
                  Save
                </button>
              </div>

              {customPresets.length === 0 ? (
                <p className="look-custom-empty" style={{ margin: 0 }}>
                  No saved looks yet.
                </p>
              ) : (
                <ul className="look-custom-preset-list" role="list">
                  {customPresets.map((preset) => (
                    <li
                      key={preset.id}
                      className="look-custom-preset-row"
                      data-testid={`custom-look-row-${preset.id}`}
                    >
                      <span className="look-custom-preset-name">{preset.name}</span>
                      <button
                        type="button"
                        className="btn btn-quiet look-custom-preset-apply"
                        onClick={() => applyCustomLookAction(preset)}
                      >
                        Apply
                      </button>
                      <button
                        type="button"
                        className="outliner-icon-btn look-custom-preset-delete"
                        aria-label={`Delete ${preset.name}`}
                        data-testid={`custom-look-delete-${preset.id}`}
                        onClick={() => void handleDeleteCustom(preset.id)}
                      >
                        <TrashIcon />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          </div>

          <div className="studio-card rp-card" role="region" aria-label="Export actions" style={CARD_STYLE}>
            <div className="action-grid">
              <button
                type="button"
                className="btn btn-accent"
                data-testid="look-quick-save-png"
                disabled={exportingPng}
                aria-busy={exportingPng || undefined}
                onClick={() => void saveQuickPngAction()}
              >
                <ExportPngIcon />
                <span>{exportingPng ? 'Saving…' : 'Quick PNG'}</span>
              </button>
              <button
                type="button"
                className="btn"
                data-testid="look-open-export"
                onClick={() => useUi.getState().setExportModalOpen(true)}
              >
                <ExportLayersIcon />
                <span>Export…</span>
              </button>
            </div>
          </div>
        </>
      )}

      {subTab === 'tone' && (
        <>
          <div className="studio-card rp-card" data-testid="section-look-tone" style={CARD_STYLE}>
            <span style={CARD_TITLE_STYLE}>Tone Mapping &amp; Exposure</span>
            {diagnostic && (
              <p className="panel-hint" style={{ margin: 0 }}>
                Tone &amp; exposure apply to Shaded, Clay, and Toon styles.
              </p>
            )}

            <div style={diagnostic ? { opacity: 0.55, display: 'grid', gap: 'var(--space-2)' } : { display: 'grid', gap: 'var(--space-2)' }}>
              <div className="look-style-grid" role="group" aria-label="Tone mapping">
                {TONE_MAPPING_CATALOG.map((tm) => {
                  const active = look.toneMapping === tm.id;
                  return (
                    <button
                      key={tm.id}
                      type="button"
                      className="pose-chip"
                      aria-pressed={active}
                      disabled={diagnostic}
                      data-testid={`tone-map-${tm.id}`}
                      onClick={() => updateLookAction({ toneMapping: tm.id })}
                    >
                      {tm.label}
                    </button>
                  );
                })}
              </div>

              <LookSlider
                label="Exposure"
                value={look.exposure}
                min={-2}
                max={2}
                step={0.05}
                neutral={0}
                disabled={diagnostic}
                formatValue={(v) => `${v > 0 ? '+' : ''}${v.toFixed(2)} EV`}
                onChange={(v) => editLookSlider((d) => updateLook(d, { exposure: v }))}
                commitLabel="Look: Exposure"
                testId="slider-exposure"
              />
            </div>
          </div>

          <div className="studio-card rp-card" style={CARD_STYLE}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={CARD_TITLE_STYLE}>Colour Grading</span>
              <button
                type="button"
                className="btn btn-quiet studio-head-btn"
                data-testid="btn-reset-grade"
                onClick={resetColorGradeAction}
              >
                <ResetIcon />
                <span>Reset Grade</span>
              </button>
            </div>

            <LookSlider
              label="Contrast"
              value={Math.round(look.grade.contrast * 100)}
              min={50}
              max={180}
              step={1}
              neutral={100}
              formatValue={(v) => `${Math.round(v)}%`}
              onChange={(v) =>
                editLookSlider((d) => updateColorGrade(d, { contrast: v / 100 }))
              }
              commitLabel="Look: Contrast"
              testId="slider-grade-contrast"
            />
            <LookSlider
              label="Saturation"
              value={Math.round(look.grade.saturation * 100)}
              min={0}
              max={200}
              step={1}
              neutral={100}
              formatValue={(v) => `${Math.round(v)}%`}
              onChange={(v) =>
                editLookSlider((d) => updateColorGrade(d, { saturation: v / 100 }))
              }
              commitLabel="Look: Saturation"
              testId="slider-grade-saturation"
            />
            <LookSlider
              label="Temperature"
              value={Math.round(look.grade.temperature * 100)}
              min={-100}
              max={100}
              step={1}
              neutral={0}
              formatValue={signedPct}
              onChange={(v) =>
                editLookSlider((d) => updateColorGrade(d, { temperature: v / 100 }))
              }
              commitLabel="Look: Warmth"
              testId="slider-grade-temperature"
            />
            <LookSlider
              label="Tint"
              value={Math.round(look.grade.tint * 100)}
              min={-100}
              max={100}
              step={1}
              neutral={0}
              formatValue={signedPct}
              onChange={(v) => editLookSlider((d) => updateColorGrade(d, { tint: v / 100 }))}
              commitLabel="Look: Tint"
              testId="slider-grade-tint"
            />
            <LookSlider
              label="Shadows"
              value={Math.round(look.grade.lift * 100)}
              min={-30}
              max={30}
              step={1}
              neutral={0}
              formatValue={signedPct}
              onChange={(v) => editLookSlider((d) => updateColorGrade(d, { lift: v / 100 }))}
              commitLabel="Look: Shadows"
              testId="slider-grade-lift"
            />
            <LookSlider
              label="Highlights"
              value={Math.round(look.grade.gain * 100)}
              min={50}
              max={150}
              step={1}
              neutral={100}
              formatValue={(v) => `${Math.round(v)}%`}
              onChange={(v) => editLookSlider((d) => updateColorGrade(d, { gain: v / 100 }))}
              commitLabel="Look: Highlights"
              testId="slider-grade-gain"
            />
          </div>
        </>
      )}

      {subTab === 'fx' && (
        <>
          <div className="studio-card rp-card" data-testid="section-look-finish" style={CARD_STYLE}>
            <span style={CARD_TITLE_STYLE}>Glow &amp; Contact Depth</span>

            <label className="toggle-row" htmlFor={bloomSwitchId}>
              <span className="toggle-row-label">
                Soft Glow (Bloom)
                {!bloomAllowed && (
                  <span className="toggle-row-hint">Switch quality to Medium or higher</span>
                )}
              </span>
              <button
                id={bloomSwitchId}
                type="button"
                role="switch"
                className="toggle-switch"
                aria-checked={look.post.bloom.enabled}
                aria-label="Soft Glow (Bloom)"
                data-testid="toggle-bloom"
                onClick={() =>
                  updatePostEffectsAction({ bloom: { enabled: !look.post.bloom.enabled } })
                }
              />
            </label>
            {!bloomAllowed && (
              <button
                type="button"
                className="btn btn-quiet studio-cta"
                data-testid="btn-switch-quality"
                onClick={() => useUi.getState().setSettingsModalOpen(true)}
              >
                Switch Quality…
              </button>
            )}

            {look.post.bloom.enabled && (
              <>
                <LookSlider
                  label="Glow strength"
                  value={look.post.bloom.strength}
                  min={0}
                  max={2}
                  step={0.05}
                  formatValue={(v) => v.toFixed(2)}
                  onChange={(v) =>
                    editLookSlider((d) => updatePostEffects(d, { bloom: { strength: v } }))
                  }
                  commitLabel="Look: Glow strength"
                  testId="slider-bloom-strength"
                />
                <LookSlider
                  label="Glow threshold"
                  value={look.post.bloom.threshold}
                  min={0}
                  max={1.5}
                  step={0.05}
                  formatValue={(v) => v.toFixed(2)}
                  onChange={(v) =>
                    editLookSlider((d) => updatePostEffects(d, { bloom: { threshold: v } }))
                  }
                  commitLabel="Look: Glow threshold"
                  testId="slider-bloom-threshold"
                />
                <LookSlider
                  label="Glow spread"
                  value={look.post.bloom.radius}
                  min={0}
                  max={1}
                  step={0.05}
                  formatValue={(v) => `${Math.round(v * 100)}%`}
                  onChange={(v) =>
                    editLookSlider((d) => updatePostEffects(d, { bloom: { radius: v } }))
                  }
                  commitLabel="Look: Glow spread"
                  testId="slider-bloom-radius"
                />
              </>
            )}

            <div className="studio-divider">
              <label className="toggle-row" htmlFor={ssaoSwitchId}>
                <span className="toggle-row-label">
                  Contact Depth (SSAO)
                  {!ssaoAllowed && (
                    <span className="toggle-row-hint">Switch quality to Medium or higher</span>
                  )}
                </span>
                <button
                  id={ssaoSwitchId}
                  type="button"
                  role="switch"
                  className="toggle-switch"
                  aria-checked={look.post.ssao.enabled}
                  aria-label="Contact Depth (SSAO)"
                  data-testid="toggle-ssao"
                  onClick={() =>
                    updatePostEffectsAction({ ssao: { enabled: !look.post.ssao.enabled } })
                  }
                />
              </label>
              {!ssaoAllowed && (
                <button
                  type="button"
                  className="btn btn-quiet studio-cta"
                  data-testid="btn-switch-quality-ssao"
                  onClick={() => useUi.getState().setSettingsModalOpen(true)}
                >
                  Switch Quality…
                </button>
              )}

              {look.post.ssao.enabled && (
                <>
                  <LookSlider
                    label="Depth intensity"
                    value={look.post.ssao.intensity}
                    min={0}
                    max={1.5}
                    step={0.05}
                    formatValue={(v) => v.toFixed(2)}
                    onChange={(v) =>
                      editLookSlider((d) => updatePostEffects(d, { ssao: { intensity: v } }))
                    }
                    commitLabel="Look: Contact depth intensity"
                    testId="slider-ssao-intensity"
                  />
                  <LookSlider
                    label="Depth radius"
                    value={look.post.ssao.radius}
                    min={0.05}
                    max={1}
                    step={0.05}
                    formatValue={(v) => `${v.toFixed(2)} m`}
                    onChange={(v) =>
                      editLookSlider((d) => updatePostEffects(d, { ssao: { radius: v } }))
                    }
                    commitLabel="Look: Contact depth radius"
                    testId="slider-ssao-radius"
                  />
                </>
              )}
            </div>
          </div>

          <div className="studio-card rp-card" style={CARD_STYLE}>
            <span style={CARD_TITLE_STYLE}>Lens &amp; Film Finish</span>
            <LookSlider
              label="Vignette"
              value={Math.round(look.post.vignette * 100)}
              min={0}
              max={100}
              step={1}
              formatValue={(v) => `${Math.round(v)}%`}
              onChange={(v) => editLookSlider((d) => updatePostEffects(d, { vignette: v / 100 }))}
              commitLabel="Look: Vignette"
              testId="slider-post-vignette"
            />
            <LookSlider
              label="Film grain"
              value={Math.round(look.post.grain * 100)}
              min={0}
              max={100}
              step={1}
              formatValue={(v) => `${Math.round(v)}%`}
              onChange={(v) => editLookSlider((d) => updatePostEffects(d, { grain: v / 100 }))}
              commitLabel="Look: Film grain"
              testId="slider-post-grain"
            />
            <LookSlider
              label="Chromatic aberration"
              value={Math.round(look.post.chromaticAberration * 100)}
              min={0}
              max={100}
              step={1}
              formatValue={(v) => `${Math.round(v)}%`}
              onChange={(v) =>
                editLookSlider((d) => updatePostEffects(d, { chromaticAberration: v / 100 }))
              }
              commitLabel="Look: Chromatic aberration"
              testId="slider-post-ca"
            />
            <LookSlider
              label="Sharpen"
              value={Math.round(look.post.sharpen * 100)}
              min={0}
              max={100}
              step={1}
              formatValue={(v) => `${Math.round(v)}%`}
              onChange={(v) => editLookSlider((d) => updatePostEffects(d, { sharpen: v / 100 }))}
              commitLabel="Look: Sharpen"
              testId="slider-post-sharpen"
            />
          </div>

          <button
            type="button"
            className="btn btn-quiet studio-cta"
            data-testid="jump-camera-focus"
            onClick={jumpToCameraFocus}
            style={{ justifyContent: 'space-between', padding: '0 var(--space-3)' }}
          >
            <span>Depth of Field</span>
            <span aria-hidden="true">Camera → Focus →</span>
          </button>

          <button
            type="button"
            className="btn btn-quiet studio-cta"
            data-testid="btn-reset-look"
            onClick={resetLookAction}
          >
            <ResetIcon />
            <span>Reset Look to Studio Clean</span>
          </button>
        </>
      )}
    </div>
  );
}
