import { useEffect, useId, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import type { LightKind, LightRole, LightSpec } from '../doc/types';
import { lightColorHex } from '../lighting/kelvin';
import { MAX_LIGHTS } from '../lighting/lightOps';
import { LIGHTING_PRESET_LIST, selectShadowCasterIds } from '../lighting/presets';
import { useQuality } from '../platform/quality';
import { useScene } from '../store/sceneStore';
import {
  addLightAction,
  applyLightingPresetAction,
  beginLightDragInteraction,
  beginLightSliderEdit,
  commitLightSliderEdit,
  editLightSlider,
  endLightDragInteraction,
  removeLightAction,
  setAmbientIntensityAction,
  toggleDragToLightAction,
  updateLightAction,
} from './actions';
import { EyeIcon, EyeOffIcon, PlusIcon, TrashIcon, WandLightIcon } from './icons';
import { useUi } from './uiStore';

type LightSubTab = 'presets' | 'lights';

type LightSubTabSlice = {
  lightSubTab?: LightSubTab;
  setLightSubTab?: (sub: LightSubTab) => void;
};

function useLightSubTab(): [LightSubTab, (sub: LightSubTab) => void] {
  const stored = useUi((s) => (s as unknown as LightSubTabSlice).lightSubTab);
  const storedSetter = useUi((s) => (s as unknown as LightSubTabSlice).setLightSubTab);
  const [local, setLocal] = useState<LightSubTab>('presets');
  const current = stored ?? local;
  const set = (sub: LightSubTab) => {
    if (storedSetter) storedSetter(sub);
    else setLocal(sub);
  };
  return [current, set];
}

function jumpToSceneStage(): void {
  const ui = useUi.getState() as unknown as {
    setTab?: (t: 'selected' | 'scene' | 'studio') => void;
    setActiveTab?: (t: string) => void;
    setSceneSubTab?: (sub: 'layers' | 'add' | 'stage') => void;
  };
  if (ui.setTab) ui.setTab('scene');
  else ui.setActiveTab?.('scene');
  ui.setSceneSubTab?.('stage');
}

const LIGHT_KINDS: readonly { kind: LightKind; label: string }[] = [
  { kind: 'directional', label: 'Sun' },
  { kind: 'spot', label: 'Spot' },
  { kind: 'point', label: 'Bulb' },
  { kind: 'area', label: 'Softbox' },
];

const ROLE_LABELS: Record<LightRole, string> = {
  key: 'Key',
  fill: 'Fill',
  rim: 'Rim',
  custom: 'Custom',
};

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

function beginLightPanelSlider(): void {
  beginLightSliderEdit();
  beginLightDragInteraction();
}

function commitLightPanelSlider(label: string): void {
  commitLightSliderEdit(label);
  endLightDragInteraction();
}

interface ContinuousSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  formatValue: (v: number) => string;
  onChange: (v: number) => void;
  onBegin?: () => void;
  onCommit?: (label: string) => void;
  commitLabel?: string;
  testId?: string;
  className?: string;
  neutral?: number;
}

function ContinuousSlider({
  label,
  value,
  min,
  max,
  step,
  formatValue,
  onChange,
  onBegin,
  onCommit,
  commitLabel,
  testId,
  className,
  neutral,
}: ContinuousSliderProps) {
  const inputId = useId();
  const dragging = useRef(false);
  const dragCleanup = useRef<(() => void) | null>(null);

  const endDrag = () => {
    dragCleanup.current?.();
    if (!dragging.current) return;
    dragging.current = false;
    onCommit?.(commitLabel ?? label);
  };

  useEffect(() => endDrag, []);

  const onPointerDown = (e: ReactPointerEvent) => {
    if (dragging.current) return;
    dragging.current = true;
    onBegin?.();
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
        className={className ? `slider ${className}` : 'slider'}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={style}
        aria-label={label}
        data-testid={testId}
        onPointerDown={onPointerDown}
        onChange={(e) => onChange(Number(e.currentTarget.value))}
      />
    </div>
  );
}

function SelectedLightCard({
  light,
  canDelete,
  shadowPaused,
}: {
  light: LightSpec;
  canDelete: boolean;
  shadowPaused: boolean;
}) {
  const shadowSwitchId = useId();
  const colorInputId = useId();
  const displayHex = lightColorHex(light);
  const hasCustomColor = typeof light.color === 'string' && light.color.length > 0;
  const isArea = light.kind === 'area';

  return (
    <div className="rp-card studio-card" data-testid="selected-light-card" style={{ ...CARD_STYLE, marginTop: 0 }}>
      <div className="studio-card-head">
        <span className="studio-card-title">
          <span className="light-swatch-dot" style={{ background: displayHex }} aria-hidden="true" />
          <span>{light.name}</span>
        </span>
        <span className="light-role-badge">{ROLE_LABELS[light.role]}</span>
      </div>

      <div className="segmented" role="radiogroup" aria-label="Light type">
        {LIGHT_KINDS.map((item) => {
          const active = light.kind === item.kind;
          return (
            <button
              key={item.kind}
              type="button"
              role="radio"
              aria-checked={active}
              className="segment"
              data-testid={`light-kind-${item.kind}`}
              onClick={() => updateLightAction(light.id, { kind: item.kind })}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      <ContinuousSlider
        label="Brightness"
        value={light.intensity}
        min={0}
        max={10}
        step={0.05}
        formatValue={(v) => v.toFixed(2)}
        onBegin={beginLightPanelSlider}
        onChange={(v) => editLightSlider(light.id, { intensity: v })}
        onCommit={commitLightPanelSlider}
        commitLabel={`Light: ${light.name} brightness`}
        testId="slider-light-intensity"
      />

      <ContinuousSlider
        label="Warmth (Kelvin)"
        value={light.kelvin}
        min={1800}
        max={12000}
        step={50}
        formatValue={(v) => `${Math.round(v)} K`}
        onBegin={beginLightPanelSlider}
        onChange={(v) => editLightSlider(light.id, { kelvin: v, color: undefined })}
        onCommit={commitLightPanelSlider}
        commitLabel={`Light: ${light.name} warmth`}
        className="slider-kelvin"
        testId="slider-light-kelvin"
      />

      <div className="light-tint-row">
        <label htmlFor={colorInputId} className="light-tint-label">
          <span>Gel tint</span>
          <input
            id={colorInputId}
            type="color"
            className="light-color-input"
            value={displayHex}
            aria-label="Custom gel tint colour"
            data-testid="input-light-color"
            onChange={(e) => updateLightAction(light.id, { color: e.currentTarget.value })}
          />
        </label>
        {hasCustomColor && (
          <button
            type="button"
            className="btn btn-quiet light-kelvin-reset"
            data-testid="btn-use-kelvin"
            onClick={() => updateLightAction(light.id, { color: undefined })}
          >
            Use Kelvin
          </button>
        )}
      </div>

      <ContinuousSlider
        label="Angle"
        value={light.azimuthDeg}
        min={-180}
        max={180}
        step={1}
        neutral={0}
        formatValue={(v) => `${Math.round(v)}°`}
        onBegin={beginLightPanelSlider}
        onChange={(v) => editLightSlider(light.id, { azimuthDeg: v })}
        onCommit={commitLightPanelSlider}
        commitLabel={`Light: ${light.name} angle`}
        testId="slider-light-azimuth"
      />

      <ContinuousSlider
        label="Height"
        value={light.elevationDeg}
        min={-45}
        max={90}
        step={1}
        neutral={0}
        formatValue={(v) => `${Math.round(v)}°`}
        onBegin={beginLightPanelSlider}
        onChange={(v) => editLightSlider(light.id, { elevationDeg: v })}
        onCommit={commitLightPanelSlider}
        commitLabel={`Light: ${light.name} height`}
        testId="slider-light-elevation"
      />

      <ContinuousSlider
        label="Distance"
        value={light.distance}
        min={0.8}
        max={12}
        step={0.1}
        formatValue={(v) => `${v.toFixed(1)} m`}
        onBegin={beginLightPanelSlider}
        onChange={(v) => editLightSlider(light.id, { distance: v })}
        onCommit={commitLightPanelSlider}
        commitLabel={`Light: ${light.name} distance`}
        testId="slider-light-distance"
      />

      {light.kind === 'spot' && (
        <ContinuousSlider
          label="Cone angle"
          value={light.spotAngleDeg}
          min={10}
          max={85}
          step={1}
          formatValue={(v) => `${Math.round(v)}°`}
          onBegin={beginLightPanelSlider}
          onChange={(v) => editLightSlider(light.id, { spotAngleDeg: v })}
          onCommit={commitLightPanelSlider}
          commitLabel={`Light: ${light.name} cone angle`}
          testId="slider-light-spot-angle"
        />
      )}

      {isArea && (
        <div className="studio-two-col">
          <ContinuousSlider
            label="Width"
            value={light.areaSize[0]}
            min={0.3}
            max={6}
            step={0.1}
            formatValue={(v) => `${v.toFixed(1)} m`}
            onBegin={beginLightPanelSlider}
            onChange={(v) => editLightSlider(light.id, { areaSize: [v, light.areaSize[1]] })}
            onCommit={commitLightPanelSlider}
            commitLabel={`Light: ${light.name} width`}
          />
          <ContinuousSlider
            label="Height"
            value={light.areaSize[1]}
            min={0.3}
            max={6}
            step={0.1}
            formatValue={(v) => `${v.toFixed(1)} m`}
            onBegin={beginLightPanelSlider}
            onChange={(v) => editLightSlider(light.id, { areaSize: [light.areaSize[0], v] })}
            onCommit={commitLightPanelSlider}
            commitLabel={`Light: ${light.name} height`}
          />
        </div>
      )}

      <div className="studio-divider">
        <label className="toggle-row" htmlFor={shadowSwitchId}>
          <span className="toggle-row-label">
            Cast shadows
            <span className="toggle-row-hint">
              {isArea
                ? "Softbox lights don't cast sharp shadows"
                : shadowPaused
                  ? 'Paused by quality limit'
                  : 'Crisp shadows on the figure and floor'}
            </span>
          </span>
          <button
            id={shadowSwitchId}
            type="button"
            role="switch"
            className="toggle-switch"
            disabled={isArea}
            aria-checked={!isArea && light.castShadow}
            aria-label="Cast shadows"
            data-testid="toggle-light-shadow"
            onClick={() => updateLightAction(light.id, { castShadow: !light.castShadow })}
          />
        </label>

        {!isArea && light.castShadow && (
          <ContinuousSlider
            label="Shadow softness"
            value={Math.round(light.softness * 100)}
            min={0}
            max={100}
            step={1}
            formatValue={(v) => `${Math.round(v)}%`}
            onBegin={beginLightPanelSlider}
            onChange={(v) => editLightSlider(light.id, { softness: v / 100 })}
            onCommit={commitLightPanelSlider}
            commitLabel={`Light: ${light.name} shadow softness`}
            testId="slider-light-softness"
          />
        )}
      </div>

      <button
        type="button"
        className="btn studio-delete-btn"
        disabled={!canDelete}
        data-testid="btn-delete-light"
        onClick={() => removeLightAction(light.id)}
      >
        <TrashIcon />
        <span>Remove light</span>
      </button>
    </div>
  );
}

/** Studio → Light controls: split into Presets and Lights (HDRI sky lives in Scene → Stage). */
export function LightPanel() {
  const lighting = useScene((s) => s.doc.lighting);
  const selectedLightId = useUi((s) => s.selectedLightId);
  const setSelectedLightId = useUi((s) => s.setSelectedLightId);
  const canvasTool = useUi((s) => s.canvasTool);
  const qualityLevel = useQuality((s) => s.level);
  const [subTab, setSubTab] = useLightSubTab();

  const isDragLight = canvasTool === 'dragLight';
  const activeLight =
    lighting.lights.find((l) => l.id === selectedLightId) ?? lighting.lights[0] ?? null;

  const activeShadowIds = selectShadowCasterIds(lighting.lights, qualityLevel);

  const dragLightButton = (
    <button
      type="button"
      className={`btn studio-cta${isDragLight ? ' btn-accent' : ''}`}
      aria-pressed={isDragLight}
      data-testid="btn-drag-light"
      onClick={toggleDragToLightAction}
    >
      <WandLightIcon />
      <span>{isDragLight ? 'Drag on figure to aim — Done' : 'Drag on Figure to Aim Light'}</span>
    </button>
  );

  const skyJumpLink = (
    <button
      type="button"
      className="btn btn-quiet studio-cta"
      data-testid="jump-scene-stage"
      onClick={jumpToSceneStage}
      style={{ justifyContent: 'space-between', padding: '0 var(--space-3)' }}
    >
      <span>Environment Sky &amp; HDRI</span>
      <span aria-hidden="true">Scene → Stage →</span>
    </button>
  );

  return (
    <div
      className="studio-panel"
      data-testid="light-panel"
      style={{ display: 'grid', gap: 'var(--space-2)' }}
    >
      <div className="rp-pills rp-subpills" role="tablist" aria-label="Lighting section" style={{ margin: 0 }}>
        <button
          type="button"
          role="tab"
          className="rp-pill rp-subpill"
          aria-selected={subTab === 'presets'}
          data-testid="light-subtab-presets"
          onClick={() => setSubTab('presets')}
        >
          Presets
        </button>
        <button
          type="button"
          role="tab"
          className="rp-pill rp-subpill"
          aria-selected={subTab === 'lights'}
          data-testid="light-subtab-lights"
          onClick={() => setSubTab('lights')}
        >
          Lights ({lighting.lights.length})
        </button>
      </div>

      {subTab === 'presets' && (
        <>
          {dragLightButton}

          <div className="studio-card rp-card" data-testid="section-light-presets" style={CARD_STYLE}>
            <span style={CARD_TITLE_STYLE}>Lighting Presets</span>
            <div className="light-preset-grid">
              {LIGHTING_PRESET_LIST.map((preset) => {
                const active = lighting.preset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className="light-preset-card"
                    aria-pressed={active}
                    data-testid={`light-preset-${preset.id}`}
                    onClick={() => applyLightingPresetAction(preset.id)}
                  >
                    <span className="light-preset-swatches" aria-hidden="true">
                      <span className="light-swatch-dot" style={{ background: preset.swatches[0] }} />
                      <span className="light-swatch-dot" style={{ background: preset.swatches[1] }} />
                    </span>
                    <span className="light-preset-name">{preset.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="studio-card rp-card" style={CARD_STYLE}>
            <ContinuousSlider
              label="Ambient fill"
              value={lighting.ambientIntensity}
              min={0}
              max={2}
              step={0.05}
              formatValue={(v) => v.toFixed(2)}
              onBegin={beginLightPanelSlider}
              onChange={(v) => setAmbientIntensityAction(v)}
              onCommit={commitLightPanelSlider}
              commitLabel="Ambient fill"
              testId="slider-ambient-intensity"
            />
          </div>

          {skyJumpLink}
        </>
      )}

      {subTab === 'lights' && (
        <>
          {dragLightButton}

          <div className="studio-card rp-card" data-testid="section-custom-lights" style={CARD_STYLE}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={CARD_TITLE_STYLE}>Scene Lights</span>
                <span className="outliner-badge">
                  {lighting.lights.length} / {MAX_LIGHTS}
                </span>
              </div>
              <button
                type="button"
                className="btn btn-quiet studio-head-btn"
                data-testid="btn-add-light"
                disabled={lighting.lights.length >= MAX_LIGHTS}
                onClick={() => addLightAction()}
              >
                <PlusIcon />
                <span>Add Light</span>
              </button>
            </div>

            <ul className="light-list" role="list">
              {lighting.lights.map((light) => {
                const selected = activeLight?.id === light.id;
                const hex = lightColorHex(light);
                return (
                  <li
                    key={light.id}
                    className={`light-row${!light.enabled ? ' is-off' : ''}`}
                    data-active={selected || undefined}
                    data-testid={`light-row-${light.id}`}
                  >
                    <button
                      type="button"
                      className="light-row-select"
                      aria-current={selected ? 'true' : undefined}
                      onClick={() => setSelectedLightId(light.id)}
                    >
                      <span className="light-swatch-dot" style={{ background: hex }} aria-hidden="true" />
                      <span className="light-row-name">{light.name}</span>
                      <span className="light-role-badge">{ROLE_LABELS[light.role]}</span>
                    </button>
                    <button
                      type="button"
                      className="outliner-icon-btn"
                      aria-pressed={light.enabled}
                      aria-label={light.enabled ? `Turn off ${light.name}` : `Turn on ${light.name}`}
                      data-off={!light.enabled || undefined}
                      data-testid={`light-toggle-${light.id}`}
                      onClick={() => updateLightAction(light.id, { enabled: !light.enabled })}
                    >
                      {light.enabled ? <EyeIcon /> : <EyeOffIcon />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {activeLight && (
            <SelectedLightCard
              light={activeLight}
              canDelete={lighting.lights.length > 1}
              shadowPaused={
                activeLight.kind !== 'area' &&
                activeLight.enabled &&
                activeLight.castShadow &&
                !activeShadowIds.has(activeLight.id)
              }
            />
          )}

          {skyJumpLink}
        </>
      )}
    </div>
  );
}
