import { useEffect, useId, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import type { FramePresetId, OverlayState } from '../doc/types';
import { DOF_ALLOWED, useQuality } from '../platform/quality';
import { useScene } from '../store/sceneStore';
import { MAX_FOCAL_MM, MIN_FOCAL_MM } from '../viewport/cameraMath';
import {
  MAX_BOOKMARKS,
  applyCameraBookmarkAction,
  beginLightSliderEdit,
  commitLightSliderEdit,
  deleteCameraBookmarkAction,
  matchShotToFreeAction,
  renameCameraBookmarkAction,
  saveCameraBookmarkAction,
  setCameraModeAction,
  setCameraProjectionAction,
  setCustomFrameSizeAction,
  setDofAction,
  setFocalLengthAction,
  setFramePresetAction,
  setOrthoHeightAction,
  toggleOverlayAction,
  toggleTapToFocusAction,
} from './actions';
import { BookmarkIcon, CameraIcon, EditIcon, OrthoIcon, PlusIcon, TargetFocusIcon, TrashIcon } from './icons';
import { useUi } from './uiStore';

type CameraSubTab = 'lens' | 'focus' | 'shots';

type CameraSubTabSlice = {
  cameraSubTab?: CameraSubTab;
  setCameraSubTab?: (sub: CameraSubTab) => void;
};

function useCameraSubTab(): [CameraSubTab, (sub: CameraSubTab) => void] {
  const stored = useUi((s) => (s as unknown as CameraSubTabSlice).cameraSubTab);
  const storedSetter = useUi((s) => (s as unknown as CameraSubTabSlice).setCameraSubTab);
  const [local, setLocal] = useState<CameraSubTab>('lens');
  const current = stored ?? local;
  const set = (sub: CameraSubTab) => {
    if (storedSetter) storedSetter(sub);
    else setLocal(sub);
  };
  return [current, set];
}

const CAMERA_TABS: readonly { id: CameraSubTab; label: string; testId: string }[] = [
  { id: 'lens', label: 'Lens', testId: 'camera-subtab-lens' },
  { id: 'focus', label: 'Focus', testId: 'camera-subtab-focus' },
  { id: 'shots', label: 'Shots', testId: 'camera-subtab-shots' },
];

const FOCAL_CHIPS = [24, 35, 50, 85, 135] as const;

const FRAME_PRESETS: readonly { id: FramePresetId; label: string }[] = [
  { id: 'free', label: 'Free' },
  { id: 'a4-portrait', label: 'A4 Portrait' },
  { id: 'a4-landscape', label: 'A4 Landscape' },
  { id: '16:9', label: '16:9' },
  { id: '1:1', label: '1:1 Square' },
  { id: 'custom', label: 'Custom' },
];

const OVERLAY_ITEMS: readonly { key: keyof OverlayState; label: string }[] = [
  { key: 'thirds', label: 'Rule of Thirds' },
  { key: 'golden', label: 'Golden Ratio' },
  { key: 'center', label: 'Centre Lines' },
  { key: 'safe', label: 'Safe Margins' },
  { key: 'horizon', label: 'Horizon & Vanishing' },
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

function CameraSlider({
  label,
  value,
  min,
  max,
  step,
  formatValue,
  onChange,
  commitLabel,
  testId,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  formatValue: (v: number) => string;
  onChange: (v: number) => void;
  commitLabel: string;
  testId?: string;
}) {
  const inputId = useId();
  const dragging = useRef(false);
  const dragCleanup = useRef<(() => void) | null>(null);

  const endDrag = () => {
    dragCleanup.current?.();
    if (!dragging.current) return;
    dragging.current = false;
    commitLightSliderEdit(commitLabel);
  };

  useEffect(() => endDrag, []);

  const onPointerDown = (e: ReactPointerEvent) => {
    if (dragging.current) return;
    dragging.current = true;
    beginLightSliderEdit();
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
  const k = Math.max(0, Math.min(1, (value - min) / span));
  const at = (p: number) => `calc(14px + (100% - 28px) * ${p.toFixed(4)})`;
  const style = { '--fill-a': '0px', '--fill-b': at(k) } as CSSProperties;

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
        aria-label={label}
        data-testid={testId}
        onPointerDown={onPointerDown}
        onChange={(e) => onChange(Number(e.currentTarget.value))}
      />
    </div>
  );
}

/** Studio → Camera controls: split cleanly into Lens, Focus (sole home of DOF), and Shots. */
export function CameraPanel() {
  const camera = useScene((s) => s.doc.camera);
  const cameraMode = useUi((s) => s.cameraMode);
  const canvasTool = useUi((s) => s.canvasTool);
  const qualityLevel = useQuality((s) => s.level);
  const [subTab, setSubTab] = useCameraSubTab();

  const dofSwitchId = useId();
  const widthInputId = useId();
  const heightInputId = useId();

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [customW, setCustomW] = useState(String(camera.frame.widthPx));
  const [customH, setCustomH] = useState(String(camera.frame.heightPx));

  useEffect(() => {
    setCustomW(String(camera.frame.widthPx));
    setCustomH(String(camera.frame.heightPx));
  }, [camera.frame.widthPx, camera.frame.heightPx]);

  const isPerspective = camera.projection === 'perspective';
  const isTapFocus = canvasTool === 'tapFocus';
  const dofAllowed = DOF_ALLOWED[qualityLevel];

  const commitCustomSize = (wStr: string, hStr: string) => {
    const w = Number(wStr);
    const h = Number(hStr);
    setCustomFrameSizeAction(
      Number.isFinite(w) ? w : camera.frame.widthPx,
      Number.isFinite(h) ? h : camera.frame.heightPx,
    );
  };

  const commitRename = (id: string) => {
    if (renameDraft.trim()) {
      renameCameraBookmarkAction(id, renameDraft);
    }
    setRenamingId(null);
  };

  return (
    <div
      className="studio-panel"
      data-testid="camera-panel"
      style={{ display: 'grid', gap: 'var(--space-2)' }}
    >
      <div className="rp-pills rp-subpills" role="tablist" aria-label="Camera section" style={{ margin: 0 }}>
        {CAMERA_TABS.map((t) => (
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

      {subTab === 'lens' && (
        <>
          <div className="studio-card rp-card" data-testid="section-camera-lens" style={CARD_STYLE}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={CARD_TITLE_STYLE}>Lens &amp; Projection</span>
              <span className="outliner-badge">
                {isPerspective ? `${Math.round(camera.focalLengthMm)} mm` : 'Ortho'}
              </span>
            </div>

            <div className="segmented segmented-2" role="radiogroup" aria-label="Camera projection">
              <button
                type="button"
                role="radio"
                aria-checked={isPerspective}
                className="segment"
                data-testid="proj-perspective"
                onClick={() => setCameraProjectionAction('perspective')}
              >
                Perspective
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={!isPerspective}
                className="segment"
                data-testid="proj-orthographic"
                onClick={() => setCameraProjectionAction('orthographic')}
              >
                <OrthoIcon />
                <span>Orthographic</span>
              </button>
            </div>

            {isPerspective ? (
              <>
                <CameraSlider
                  label="Focal length"
                  value={camera.focalLengthMm}
                  min={MIN_FOCAL_MM}
                  max={MAX_FOCAL_MM}
                  step={1}
                  formatValue={(v) => `${Math.round(v)} mm`}
                  onChange={setFocalLengthAction}
                  commitLabel="Camera: Focal length"
                  testId="slider-focal-length"
                />
                <div className="focal-chips" role="group" aria-label="Quick focal lengths">
                  {FOCAL_CHIPS.map((mm) => (
                    <button
                      key={mm}
                      type="button"
                      className="pose-chip focal-chip"
                      aria-pressed={Math.round(camera.focalLengthMm) === mm}
                      data-testid={`focal-chip-${mm}`}
                      onClick={() => setFocalLengthAction(mm)}
                    >
                      {mm}mm
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <CameraSlider
                label="Framing height"
                value={camera.orthoHeight}
                min={0.3}
                max={30}
                step={0.1}
                formatValue={(v) => `${v.toFixed(1)} m`}
                onChange={setOrthoHeightAction}
                commitLabel="Camera: Framing height"
                testId="slider-ortho-height"
              />
            )}
          </div>

          <div className="studio-card rp-card" data-testid="section-camera-viewfinder" style={CARD_STYLE}>
            <span style={CARD_TITLE_STYLE}>Viewfinder Frame</span>
            <div className="frame-preset-grid" role="group" aria-label="Frame presets">
              {FRAME_PRESETS.map((preset) => {
                const active = camera.frame.preset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className="pose-chip frame-preset-btn"
                    aria-pressed={active}
                    data-testid={`frame-preset-${preset.id}`}
                    onClick={() => setFramePresetAction(preset.id)}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            {camera.frame.preset === 'custom' && (
              <div className="studio-two-col frame-custom-row">
                <label className="frame-dim-field" htmlFor={widthInputId}>
                  <span>Width (px)</span>
                  <input
                    id={widthInputId}
                    type="number"
                    className="frame-dim-input"
                    min={256}
                    max={8192}
                    value={customW}
                    data-testid="frame-custom-w"
                    onChange={(e) => setCustomW(e.currentTarget.value)}
                    onBlur={() => commitCustomSize(customW, customH)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitCustomSize(customW, customH);
                    }}
                  />
                </label>
                <label className="frame-dim-field" htmlFor={heightInputId}>
                  <span>Height (px)</span>
                  <input
                    id={heightInputId}
                    type="number"
                    className="frame-dim-input"
                    min={256}
                    max={8192}
                    value={customH}
                    data-testid="frame-custom-h"
                    onChange={(e) => setCustomH(e.currentTarget.value)}
                    onBlur={() => commitCustomSize(customW, customH)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitCustomSize(customW, customH);
                    }}
                  />
                </label>
              </div>
            )}

            <span style={{ ...CARD_TITLE_STYLE, marginTop: 4 }}>Composition Overlays</span>
            <div className="overlay-chips" role="group" aria-label="Composition overlays">
              {OVERLAY_ITEMS.map((item) => {
                const active = camera.overlays[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    className="pose-chip overlay-chip"
                    aria-pressed={active}
                    data-testid={`overlay-toggle-${item.key}`}
                    onClick={() => toggleOverlayAction(item.key)}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}

      {subTab === 'focus' && (
        <div className="studio-card rp-card" data-testid="section-camera-dof" style={CARD_STYLE}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={CARD_TITLE_STYLE}>Depth of Field</span>
            <span className="outliner-badge">{camera.dof.enabled ? 'On' : 'Off'}</span>
          </div>

          <label className="toggle-row" htmlFor={dofSwitchId}>
            <span className="toggle-row-label">
              Focus blur (Depth of field)
              <span className="toggle-row-hint">
                {!isPerspective
                  ? 'Depth of field works in Perspective view'
                  : !dofAllowed
                    ? 'Switch quality to Medium or higher for lens blur'
                    : 'Softly blurs background and foreground'}
              </span>
            </span>
            <button
              id={dofSwitchId}
              type="button"
              role="switch"
              className="toggle-switch"
              aria-checked={camera.dof.enabled}
              aria-label="Focus blur (Depth of field)"
              data-testid="toggle-dof"
              onClick={() => setDofAction({ enabled: !camera.dof.enabled })}
            />
          </label>

          {isPerspective && !dofAllowed && (
            <button
              type="button"
              className="btn btn-quiet studio-cta"
              data-testid="btn-switch-quality"
              onClick={() => useUi.getState().setSettingsModalOpen(true)}
            >
              Switch Quality…
            </button>
          )}

          <button
            type="button"
            className={`btn studio-cta${isTapFocus ? ' btn-accent' : ''}`}
            aria-pressed={isTapFocus}
            data-testid="btn-tap-focus"
            onClick={toggleTapToFocusAction}
          >
            <TargetFocusIcon />
            <span>{isTapFocus ? 'Tap on figure to focus — Cancel' : 'Tap on Subject to Focus'}</span>
          </button>

          <CameraSlider
            label="Focus distance"
            value={camera.dof.focusDistance}
            min={0.2}
            max={30}
            step={0.1}
            formatValue={(v) => `${v.toFixed(1)} m`}
            onChange={(v) => setDofAction({ focusDistance: v })}
            commitLabel="Camera: Focus distance"
            testId="slider-dof-distance"
          />

          <CameraSlider
            label="Aperture (blur)"
            value={camera.dof.aperture}
            min={1.4}
            max={16}
            step={0.1}
            formatValue={(v) => `f/${v.toFixed(1)}`}
            onChange={(v) => setDofAction({ aperture: v })}
            commitLabel="Camera: Aperture"
            testId="slider-dof-aperture"
          />

          <CameraSlider
            label="Focus roll-off"
            value={camera.dof.rolloff ?? 0.5}
            min={0}
            max={1}
            step={0.05}
            formatValue={(v) => `${Math.round(v * 100)}%`}
            onChange={(v) => setDofAction({ rolloff: v })}
            commitLabel="Camera: Focus roll-off"
            testId="slider-dof-rolloff"
          />
        </div>
      )}

      {subTab === 'shots' && (
        <>
          <div className="studio-card rp-card" style={CARD_STYLE}>
            <span style={CARD_TITLE_STYLE}>Camera Mode</span>
            <div className="segmented segmented-2" role="radiogroup" aria-label="Camera view mode">
              <button
                type="button"
                role="radio"
                aria-checked={cameraMode === 'shot'}
                className="segment"
                data-testid="camera-mode-shot"
                onClick={() => setCameraModeAction('shot')}
              >
                Shot Camera
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={cameraMode === 'free'}
                className="segment"
                data-testid="camera-mode-free"
                onClick={() => setCameraModeAction('free')}
              >
                Free Camera
              </button>
            </div>

            {cameraMode === 'free' && (
              <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
                <p className="studio-note-text">
                  Orbit freely around the scene without changing your framed shot.
                </p>
                <div className="action-grid">
                  <button
                    type="button"
                    className="btn"
                    data-testid="camera-back-to-shot"
                    onClick={() => setCameraModeAction('shot')}
                  >
                    <span>Back to Shot</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-accent"
                    data-testid="btn-match-shot"
                    onClick={matchShotToFreeAction}
                  >
                    <CameraIcon />
                    <span>Match Shot</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="studio-card rp-card" data-testid="section-camera-bookmarks" style={CARD_STYLE}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={CARD_TITLE_STYLE}>Saved Views</span>
                <span className="outliner-badge">
                  {camera.bookmarks.length} / {MAX_BOOKMARKS}
                </span>
              </div>
              <button
                type="button"
                className="btn btn-quiet studio-head-btn"
                disabled={camera.bookmarks.length >= MAX_BOOKMARKS}
                data-testid="btn-save-bookmark"
                onClick={() => saveCameraBookmarkAction()}
              >
                <PlusIcon />
                <span>Save View</span>
              </button>
            </div>

            {camera.bookmarks.length === 0 ? (
              <p className="panel-hint" style={{ margin: 0 }}>
                Save a camera angle to jump back to it anytime.
              </p>
            ) : (
              <ul className="bookmark-list" role="list">
                {camera.bookmarks.map((bm) =>
                  renamingId === bm.id ? (
                    <li key={bm.id} className="outliner-rename-row" data-testid={`bookmark-row-${bm.id}`}>
                      <input
                        type="text"
                        className="outliner-rename-input"
                        value={renameDraft}
                        autoFocus
                        aria-label="Rename saved view"
                        onChange={(e) => setRenameDraft(e.currentTarget.value)}
                        onBlur={() => commitRename(bm.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitRename(bm.id);
                          else if (e.key === 'Escape') setRenamingId(null);
                        }}
                      />
                    </li>
                  ) : (
                    <li key={bm.id} className="bookmark-row" data-testid={`bookmark-row-${bm.id}`}>
                      <button
                        type="button"
                        className="bookmark-jump-btn"
                        onClick={() => applyCameraBookmarkAction(bm.id)}
                      >
                        <BookmarkIcon />
                        <span className="bookmark-name">{bm.name}</span>
                        <span className="bookmark-meta">
                          {bm.projection === 'orthographic' ? 'Ortho' : `${Math.round(bm.focalLengthMm)}mm`}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="outliner-icon-btn"
                        aria-label={`Rename ${bm.name}`}
                        onClick={() => {
                          setRenamingId(bm.id);
                          setRenameDraft(bm.name);
                        }}
                      >
                        <EditIcon />
                      </button>
                      <button
                        type="button"
                        className="outliner-icon-btn"
                        aria-label={`Delete ${bm.name}`}
                        data-testid={`bookmark-delete-${bm.id}`}
                        onClick={() => deleteCameraBookmarkAction(bm.id)}
                      >
                        <TrashIcon />
                      </button>
                    </li>
                  ),
                )}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}
