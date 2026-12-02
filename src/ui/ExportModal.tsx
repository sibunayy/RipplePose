import { useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { FramePresetId, SceneDoc, SceneObject } from '../doc/types';
import { estimateExportMemoryMB, formatFileSize, resolveExportDimensions } from '../export/memoryBudget';
import {
  EXPORT_PASS_IDS,
  EXPORT_PASS_META,
  type ExportMode,
  type ExportOptions,
  type ExportPassId,
  type ExportScale,
  type ImageFormat,
  type LayerIsolationMode,
} from '../export/types';
import { isMobileUA } from '../platform/quality';
import { useScene } from '../store/sceneStore';
import { getViewportBridge } from '../viewport/viewportBridge';
import { cancelSceneExportAction, runSceneExportAction } from './exportActions';
import { CloseIcon } from './icons';
import { useDialogFocus } from './useDialogFocus';
import { useUi } from './uiStore';
import './export.css';

const PASS_LABELS: Record<ExportPassId, string> = {
  'line-art': 'Line Art',
  shadows: 'Shadows Only',
  ao: 'Ambient Occlusion',
  lighting: 'Lighting Only',
  depth: 'Depth',
  normals: 'Normals',
  'colour-id': 'Flat Colour-ID',
};

const SCALES: readonly ExportScale[] = [1, 2, 4];

function formatFrameSource(preset: FramePresetId): string {
  switch (preset) {
    case 'free':
      return 'Current screen';
    case '16:9':
      return 'Viewfinder 16:9';
    case 'a4-portrait':
      return 'Viewfinder A4 Portrait';
    case 'a4-landscape':
      return 'Viewfinder A4 Landscape';
    case '1:1':
      return 'Viewfinder 1:1';
    case 'custom':
      return 'Viewfinder Custom';
  }
}

function isObjectEffectivelyVisible(doc: SceneDoc, obj: SceneObject): boolean {
  let curr: SceneObject | undefined = obj;
  const visited = new Set<string>();
  while (curr) {
    if (!curr.visible) return false;
    if (!curr.parentId || visited.has(curr.id)) break;
    visited.add(curr.id);
    curr = doc.objects[curr.parentId];
  }
  return true;
}

function countVisibleExportObjects(doc: SceneDoc): number {
  let count = 0;
  for (const id of doc.order) {
    const obj = doc.objects[id];
    if (!obj || obj.kind === 'group') continue;
    if (isObjectEffectivelyVisible(doc, obj)) count += 1;
  }
  return count;
}

/** Dedicated Phase 6 Export Sheet / Modal for Still Images, Layered PSDs, and PNG Layer ZIPs. */
export function ExportModal() {
  const exportModalOpen = useUi((s) => s.exportModalOpen);
  const setExportModalOpen = useUi((s) => s.setExportModalOpen);
  const exportJob = useUi((s) => s.exportJob);
  const doc = useScene((s) => s.doc);

  const [mode, setMode] = useState<ExportMode>('image');
  const [format, setFormat] = useState<ImageFormat>('png');
  const [jpgQuality, setJpgQuality] = useState(0.92);
  const [scale, setScale] = useState<ExportScale>(1);
  const [transparent, setTransparent] = useState(false);
  const [singlePass, setSinglePass] = useState<'beauty' | ExportPassId>('beauty');
  const [isolation, setIsolation] = useState<LayerIsolationMode>('occluded');
  const [extraPasses, setExtraPasses] = useState<ExportPassId[]>([]);

  const titleId = useId();
  const jpgSliderId = useId();
  const transparentId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  useDialogFocus({
    open: exportModalOpen,
    containerRef: dialogRef,
    canClose: !exportJob,
    onClose: () => setExportModalOpen(false),
  });

  const effectiveTransparent = mode === 'image' && format === 'jpg' ? false : transparent;
  const transparencyDisabled = mode === 'image' && format === 'jpg';
  const activePasses = useMemo<ExportPassId[]>(() => {
    if (mode === 'image') {
      return singlePass === 'beauty' ? [] : [singlePass];
    }
    return extraPasses;
  }, [mode, singlePass, extraPasses]);

  const viewportSize = useMemo(() => {
    const size = getViewportBridge()?.getSize();
    if (size && size.width > 0 && size.height > 0) return size;
    if (typeof window !== 'undefined') {
      return { width: Math.max(320, window.innerWidth), height: Math.max(320, window.innerHeight) };
    }
    return { width: 1280, height: 720 };
  }, [exportModalOpen]);

  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const isMobile =
    typeof navigator !== 'undefined'
      ? isMobileUA(navigator.userAgent ?? '', navigator.maxTouchPoints ?? 0)
      : false;

  const { width, height, baseWidth, baseHeight } = useMemo(
    () => resolveExportDimensions(doc.camera.frame, viewportSize, dpr, scale),
    [doc.camera.frame, viewportSize, dpr, scale],
  );

  const objectLayerCount = useMemo(() => countVisibleExportObjects(doc), [doc]);
  const includeBackdrop = mode === 'image' ? false : !effectiveTransparent;
  const passCount = mode === 'image' ? 0 : extraPasses.length;
  const totalLayers =
    mode === 'image' ? 1 : objectLayerCount + extraPasses.length + (includeBackdrop ? 1 : 0);

  const estimate = useMemo(
    () =>
      estimateExportMemoryMB({
        width,
        height,
        mode,
        format,
        jpgQuality,
        objectLayerCount,
        passCount,
        includeBackdrop,
        isMobile,
        currentScale: scale,
        baseWidth,
        baseHeight,
      }),
    [
      width,
      height,
      mode,
      format,
      jpgQuality,
      objectLayerCount,
      passCount,
      includeBackdrop,
      isMobile,
      scale,
      baseWidth,
      baseHeight,
    ],
  );

  if (!exportModalOpen) return null;

  const busy = exportJob !== null;
  const frameSource = formatFrameSource(doc.camera.frame.preset);
  const jpgPct = Math.round(jpgQuality * 100);
  const jpgFillRatio = (jpgPct - 50) / 50;
  const jpgSliderStyle = {
    '--fill-a': '0px',
    '--fill-b': `calc(14px + (100% - 28px) * ${jpgFillRatio.toFixed(4)})`,
  } as CSSProperties;

  const toggleExtraPass = (passId: ExportPassId) => {
    setExtraPasses((prev) =>
      prev.includes(passId) ? prev.filter((p) => p !== passId) : [...prev, passId],
    );
  };

  const handleFitSafe = () => {
    if (!estimate.safeFit) return;
    const nextScale = estimate.safeFit.scale;
    setScale(nextScale);

    if (mode === 'psd') {
      const safeDims = resolveExportDimensions(doc.camera.frame, viewportSize, dpr, nextScale);
      const psdAtSafe = estimateExportMemoryMB({
        width: safeDims.width,
        height: safeDims.height,
        mode: 'psd',
        objectLayerCount,
        passCount,
        includeBackdrop,
        isMobile,
        currentScale: nextScale,
        baseWidth: safeDims.baseWidth,
        baseHeight: safeDims.baseHeight,
      });
      if (psdAtSafe.level === 'blocked') {
        setMode('zip');
      }
    }
  };

  const handleRunExport = () => {
    if (busy || estimate.level === 'blocked') return;
    const options: ExportOptions = {
      mode,
      format,
      jpgQuality,
      scale,
      transparent: effectiveTransparent,
      isolation,
      passes: activePasses,
    };
    void runSceneExportAction(options);
  };

  const primaryButtonLabel =
    mode === 'image'
      ? format === 'png'
        ? 'Export PNG'
        : 'Export JPG'
      : mode === 'psd'
        ? 'Export PSD'
        : 'Export ZIP';

  const progressPct = exportJob
    ? Math.min(100, Math.max(0, Math.round((exportJob.current / Math.max(1, exportJob.total)) * 100)))
    : 0;

  return (
    <div
      className="export-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) {
          setExportModalOpen(false);
        }
      }}
    >
      <div
        className="export-dialog"
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="export-modal"
      >
        <header className="export-header">
          <h2 id={titleId} className="export-title">
            Export
          </h2>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close export dialog"
            data-testid="export-modal-close"
            disabled={busy}
            onClick={() => setExportModalOpen(false)}
          >
            <CloseIcon />
          </button>
        </header>

        <div className="export-body">
          {/* Mode switcher */}
          <section className="export-section" aria-label="Export mode">
            <div className="export-section-head">
              <span className="export-section-title">Format</span>
            </div>
            <div className="export-segmented export-segmented-3" role="group" aria-label="Export mode">
              <button
                type="button"
                className="export-seg-btn"
                aria-pressed={mode === 'image'}
                data-testid="export-mode-image"
                disabled={busy}
                onClick={() => setMode('image')}
              >
                Single Image
              </button>
              <button
                type="button"
                className="export-seg-btn"
                aria-pressed={mode === 'psd'}
                data-testid="export-mode-psd"
                disabled={busy}
                onClick={() => setMode('psd')}
              >
                Layered PSD
              </button>
              <button
                type="button"
                className="export-seg-btn"
                aria-pressed={mode === 'zip'}
                data-testid="export-mode-zip"
                disabled={busy}
                onClick={() => setMode('zip')}
              >
                PNG Layers ZIP
              </button>
            </div>
          </section>

          {/* Image Format (image mode only) */}
          {mode === 'image' && (
            <section className="export-section" aria-label="Image file type">
              <div className="export-section-head">
                <span className="export-section-title">File Type</span>
              </div>
              <div
                className="export-segmented export-segmented-2"
                role="group"
                aria-label="Image format"
              >
                <button
                  type="button"
                  className="export-seg-btn"
                  aria-pressed={format === 'png'}
                  data-testid="export-format-png"
                  disabled={busy}
                  onClick={() => setFormat('png')}
                >
                  PNG
                </button>
                <button
                  type="button"
                  className="export-seg-btn"
                  aria-pressed={format === 'jpg'}
                  data-testid="export-format-jpg"
                  disabled={busy}
                  onClick={() => setFormat('jpg')}
                >
                  JPG
                </button>
              </div>

              {format === 'jpg' && (
                <div className="slider-row">
                  <div className="slider-head">
                    <label htmlFor={jpgSliderId} className="slider-label">
                      JPG quality
                    </label>
                    <output htmlFor={jpgSliderId} className="slider-value">
                      {jpgPct}%
                    </output>
                  </div>
                  <input
                    id={jpgSliderId}
                    type="range"
                    className="slider"
                    min={50}
                    max={100}
                    step={1}
                    value={jpgPct}
                    style={jpgSliderStyle}
                    disabled={busy}
                    aria-label="JPG quality"
                    data-testid="export-jpg-quality"
                    onChange={(e) => setJpgQuality(Number(e.currentTarget.value) / 100)}
                  />
                </div>
              )}
            </section>
          )}

          {/* Scale & Resolution */}
          <section className="export-section" aria-label="Scale and resolution">
            <div className="export-section-head">
              <span className="export-section-title">Scale &amp; Resolution</span>
              <span className="export-section-meta" data-testid="export-dimensions">
                {width} × {height} px · {frameSource}
              </span>
            </div>
            <div className="export-segmented export-segmented-3" role="group" aria-label="Export scale">
              {SCALES.map((s) => (
                <button
                  key={s}
                  type="button"
                  className="export-seg-btn"
                  aria-pressed={scale === s}
                  data-testid={`export-scale-${s}`}
                  disabled={busy}
                  onClick={() => setScale(s)}
                >
                  {s}×
                </button>
              ))}
            </div>
          </section>

          {/* Transparent Background */}
          <section className="export-section" aria-label="Background transparency">
            <label
              className="export-toggle-row"
              htmlFor={transparentId}
              data-disabled={transparencyDisabled ? 'true' : undefined}
            >
              <span className="export-toggle-copy">
                <span className="export-toggle-title">Transparent background</span>
                {transparencyDisabled && (
                  <span className="export-note">JPG doesn&apos;t support transparency</span>
                )}
              </span>
              <button
                id={transparentId}
                type="button"
                role="switch"
                className="toggle-switch"
                aria-checked={effectiveTransparent}
                aria-label="Transparent background"
                data-testid="export-transparent"
                disabled={busy || transparencyDisabled}
                onClick={() => setTransparent((v) => !v)}
              />
            </label>
          </section>

          {/* Single Image Pass (image mode) */}
          {mode === 'image' && (
            <section className="export-section" aria-label="Image pass">
              <div className="export-section-head">
                <span className="export-section-title">Pass</span>
              </div>
              <div className="export-chip-grid" role="group" aria-label="Single image pass">
                <button
                  type="button"
                  className="export-chip"
                  aria-pressed={singlePass === 'beauty'}
                  data-testid="export-single-pass-beauty"
                  disabled={busy}
                  onClick={() => setSinglePass('beauty')}
                >
                  Final Look
                </button>
                {EXPORT_PASS_IDS.map((passId) => (
                  <button
                    key={passId}
                    type="button"
                    className="export-chip"
                    aria-pressed={singlePass === passId}
                    data-testid={`export-single-pass-${passId}`}
                    disabled={busy}
                    onClick={() => setSinglePass(passId)}
                  >
                    {PASS_LABELS[passId]}
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Per-Object Layer Isolation & Extra Passes (PSD & ZIP modes) */}
          {mode !== 'image' && (
            <>
              <section className="export-section" aria-label="Layer isolation">
                <div className="export-section-head">
                  <span className="export-section-title">Object Layers</span>
                </div>
                <div className="export-isolation-grid" role="group" aria-label="Per-object layer isolation">
                  <button
                    type="button"
                    className="export-iso-card"
                    aria-pressed={isolation === 'occluded'}
                    data-testid="export-isolation-occluded"
                    disabled={busy}
                    onClick={() => setIsolation('occluded')}
                  >
                    <span className="export-iso-title">Occluded</span>
                    <span className="export-iso-hint">Only visible parts — ready to stack</span>
                  </button>
                  <button
                    type="button"
                    className="export-iso-card"
                    aria-pressed={isolation === 'full'}
                    data-testid="export-isolation-full"
                    disabled={busy}
                    onClick={() => setIsolation('full')}
                  >
                    <span className="export-iso-title">Full</span>
                    <span className="export-iso-hint">Whole object unobstructed</span>
                  </button>
                </div>
                <p className="export-note">
                  Ordered front-to-back with Outliner groups as folders
                </p>
              </section>

              <section className="export-section" aria-label="Extra passes">
                <div className="export-section-head">
                  <span className="export-section-title">Extra Passes</span>
                </div>
                <div className="export-chip-grid" role="group" aria-label="Extra passes">
                  {EXPORT_PASS_IDS.map((passId) => {
                    const selected = extraPasses.includes(passId);
                    const isMultiply = EXPORT_PASS_META[passId].psdBlendMode === 'multiply';
                    return (
                      <button
                        key={passId}
                        type="button"
                        className="export-chip"
                        aria-pressed={selected}
                        data-testid={`export-pass-${passId}`}
                        disabled={busy}
                        onClick={() => toggleExtraPass(passId)}
                      >
                        <span>{PASS_LABELS[passId]}</span>
                        {isMultiply && <span className="export-badge">Multiply</span>}
                      </button>
                    );
                  })}
                </div>
              </section>
            </>
          )}

          {/* Live iPad Memory & Safety Card */}
          <section
            className="export-budget-card"
            data-level={estimate.level}
            data-testid="export-budget-card"
            aria-label="Export memory estimate"
          >
            <div className="export-budget-stats">
              <span>
                <strong>
                  {width} × {height} px
                </strong>{' '}
                · {totalLayers} {totalLayers === 1 ? 'layer' : 'layers'}
              </span>
              <span data-testid="export-file-size">
                <strong>Est. file {formatFileSize(estimate.estimatedFileSizeMB)}</strong> · Memory ~
                {Math.round(estimate.estimatedPeakMB)} MB RAM
              </span>
            </div>

            {estimate.level !== 'ok' && (
              <>
                {estimate.reason && <p className="export-budget-reason">{estimate.reason}</p>}
                {estimate.safeFit && (
                  <button
                    type="button"
                    className="btn export-safe-btn"
                    data-testid="export-fit-safe"
                    disabled={busy}
                    onClick={handleFitSafe}
                  >
                    Fit to iPad Safe Size
                  </button>
                )}
              </>
            )}
          </section>
        </div>

        <footer className="export-footer">
          {busy ? (
            <div className="export-progress-wrap">
              <div className="export-progress-head">
                <span>{exportJob.label}</span>
                <span className="export-progress-pct">{progressPct}%</span>
              </div>
              <div
                className="export-progress-track"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progressPct}
                data-testid="export-progress"
              >
                <div className="export-progress-fill" style={{ width: `${progressPct}%` }} />
              </div>
              <button
                type="button"
                className="btn export-cancel-btn"
                data-testid="export-cancel"
                onClick={cancelSceneExportAction}
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-accent export-run-btn"
              data-testid="export-run"
              disabled={estimate.level === 'blocked'}
              onClick={handleRunExport}
            >
              {primaryButtonLabel}
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
