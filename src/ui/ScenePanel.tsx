import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { DEFAULT_BODY, defaultHairForGender } from '../doc/defaults';
import { MAX_CHARACTERS, countCharacters } from '../doc/objectOps';
import { characterIn } from '../doc/types';
import { ACCEPTED_MODEL_EXTENSIONS } from '../import/types';
import { HDRI_CATALOG } from '../lighting/presets';
import { listAssets, loadAssetBlob, type AssetMeta } from '../persist/assetStore';
import { ANIMAL_SPECIES_LIST } from '../scene/animals';
import { ENVIRONMENT_LIST } from '../scene/environments';
import { PROP_CATEGORIES, PROP_LIST, type PropCategory } from '../scene/props';
import { useScene } from '../store/sceneStore';
import {
  addAnimalToScene,
  addCharacterToScene,
  addPropToScene,
  beginLightDragInteraction,
  beginLightSliderEdit,
  commitLightSliderEdit,
  endLightDragInteraction,
  frameAll,
  setHdriAction,
  setSceneEnvironment,
  toggleSceneGrid,
} from './actions';
import {
  CubeIcon,
  IconFrameAll,
  ImportModelIcon,
  PawIcon,
  PlusIcon,
} from './icons';
import {
  cleanModelName,
  importModelFileAction,
  openImportDialogForBytes,
} from './importActions';
import { OutlinerPanel } from './OutlinerPanel';
import { SliderRow } from './SliderRow';
import { useUi } from './uiStore';

type SceneSubTab = 'layers' | 'add' | 'stage';
type AddSubTab = 'figure' | 'props' | 'animals' | 'import';
type PropFilter = 'all' | PropCategory;

type SceneSubTabSlice = {
  sceneSubTab?: SceneSubTab;
  setSceneSubTab?: (sub: SceneSubTab) => void;
  addSubTab?: AddSubTab;
  setAddSubTab?: (sub: AddSubTab) => void;
};

function useSceneSubTab(): [SceneSubTab, (sub: SceneSubTab) => void] {
  const stored = useUi((s) => (s as unknown as SceneSubTabSlice).sceneSubTab);
  const storedSetter = useUi((s) => (s as unknown as SceneSubTabSlice).setSceneSubTab);
  const [local, setLocal] = useState<SceneSubTab>('layers');
  const current = stored ?? local;
  const set = (sub: SceneSubTab) => {
    if (storedSetter) storedSetter(sub);
    else setLocal(sub);
  };
  return [current, set];
}

function useAddSubTab(): [AddSubTab, (sub: AddSubTab) => void] {
  const stored = useUi((s) => (s as unknown as SceneSubTabSlice).addSubTab);
  const storedSetter = useUi((s) => (s as unknown as SceneSubTabSlice).setAddSubTab);
  const [local, setLocal] = useState<AddSubTab>('figure');
  const current = stored ?? local;
  const set = (sub: AddSubTab) => {
    if (storedSetter) storedSetter(sub);
    else setLocal(sub);
  };
  return [current, set];
}

const SCENE_TABS: readonly { id: SceneSubTab; label: string; testId: string }[] = [
  { id: 'layers', label: 'Layers', testId: 'scene-tab-layers' },
  { id: 'add', label: 'Add', testId: 'scene-tab-add' },
  { id: 'stage', label: 'Stage', testId: 'scene-tab-stage' },
];

const ADD_TABS: readonly { id: AddSubTab; label: string; testId: string }[] = [
  { id: 'figure', label: 'Figure', testId: 'scene-subtab-objects' },
  { id: 'props', label: 'Props', testId: 'scene-subtab-props' },
  { id: 'animals', label: 'Animals', testId: 'scene-subtab-animals' },
  { id: 'import', label: 'Import', testId: 'scene-subtab-import' },
];

const FIGURE_STARTERS: readonly { id: string; label: string; gender: number; style: 'realistic' | 'anime' | 'chibi' | 'heroic' }[] = [
  { id: 'female', label: 'Female', gender: 0, style: 'realistic' },
  { id: 'neutral', label: 'Neutral', gender: 0.5, style: 'realistic' },
  { id: 'male', label: 'Male', gender: 1, style: 'realistic' },
  { id: 'anime', label: 'Anime', gender: 0.2, style: 'anime' },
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

function addStarterFigure(gender: number, style: 'realistic' | 'anime' | 'chibi' | 'heroic'): void {
  const id = addCharacterToScene();
  if (!id) return;
  useScene.getState().edit((d) => {
    const o = characterIn(d, id);
    if (!o) return;
    o.body = {
      ...DEFAULT_BODY,
      gender,
      style,
      styleAmount: style === 'realistic' ? 0 : 0.75,
    };
    o.hair = defaultHairForGender(gender);
  });
}

function beginSkySlider(): void {
  beginLightSliderEdit();
  beginLightDragInteraction();
}

function commitSkySlider(label: string): void {
  commitLightSliderEdit(label);
  endLightDragInteraction();
}

/** Scene inspector tab: Layers (Outliner), Add (Figure/Props/Animals/Import), and Stage (Backdrops + Sky HDRI). */
export function ScenePanel() {
  const doc = useScene((s) => s.doc);
  const [sceneTab, setSceneTab] = useSceneSubTab();
  const [addTab, setAddTab] = useAddSubTab();
  const [propFilter, setPropFilter] = useState<PropFilter>('all');
  const [recentAssets, setRecentAssets] = useState<AssetMeta[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const gridLabelId = useId();
  const hdriBgId = useId();

  const refreshRecentAssets = useCallback(async () => {
    const all = await listAssets();
    setRecentAssets(all.filter((m) => m.format !== 'rwgt').slice(0, 8));
  }, []);

  useEffect(() => {
    if (sceneTab === 'add' && addTab === 'import') {
      void refreshRecentAssets();
    }
  }, [sceneTab, addTab, refreshRecentAssets]);

  const charCount = countCharacters(doc);
  const visibleProps =
    propFilter === 'all' ? PROP_LIST : PROP_LIST.filter((p) => p.category === propFilter);
  const hdri = doc.lighting.hdri;

  return (
    <div
      className="scene-panel"
      data-testid="scene-panel"
      style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 'var(--space-2)' }}
    >
      <div className="rp-pills rp-subpills" role="tablist" aria-label="Scene section" style={{ margin: 0 }}>
        {SCENE_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            className="rp-pill rp-subpill"
            aria-selected={sceneTab === t.id}
            data-testid={t.testId}
            onClick={() => setSceneTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {sceneTab === 'layers' && (
        <div className="studio-card rp-card" style={CARD_STYLE}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={CARD_TITLE_STYLE}>Scene Layers</span>
            <span className="outliner-badge">{doc.order.length}</span>
          </div>
          <OutlinerPanel />
        </div>
      )}

      {sceneTab === 'add' && (
        <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
          <div className="rp-pills rp-subpills" role="tablist" aria-label="Add object category" style={{ margin: 0 }}>
            {ADD_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                className="rp-pill rp-subpill"
                aria-selected={addTab === t.id}
                data-testid={t.testId}
                onClick={() => setAddTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          {addTab === 'figure' && (
            <div className="studio-card rp-card" style={CARD_STYLE}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span style={CARD_TITLE_STYLE}>Studio Figures</span>
                <span className="outliner-badge">
                  {charCount} / {MAX_CHARACTERS}
                </span>
              </div>

              <button
                type="button"
                className="btn btn-accent"
                data-testid="scene-add-char-btn"
                disabled={charCount >= MAX_CHARACTERS}
                onClick={() => void addCharacterToScene()}
                style={{ width: '100%', justifyContent: 'space-between' }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <PlusIcon />
                  <span>Add Figure</span>
                </span>
                <span style={{ fontVariantNumeric: 'tabular-nums', opacity: 0.9 }}>
                  {charCount} / {MAX_CHARACTERS}
                </span>
              </button>

              <span style={{ ...CARD_TITLE_STYLE, marginTop: 4 }}>Quick Starters</span>
              <div className="action-grid" role="group" aria-label="Quick figure presets">
                {FIGURE_STARTERS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className="action-btn"
                    data-testid={`add-figure-preset-${preset.id}`}
                    disabled={charCount >= MAX_CHARACTERS}
                    onClick={() => addStarterFigure(preset.gender, preset.style)}
                  >
                    <PlusIcon />
                    <span>{preset.label}</span>
                  </button>
                ))}
              </div>

              <button
                type="button"
                className="btn"
                data-testid="scene-frame-all-btn"
                onClick={() => frameAll()}
                style={{ width: '100%' }}
              >
                <IconFrameAll />
                <span>Frame All</span>
              </button>
            </div>
          )}

          {addTab === 'props' && (
            <div className="studio-card rp-card" style={CARD_STYLE}>
              <div className="pose-chips" role="group" aria-label="Prop categories" style={{ margin: 0 }}>
                <button
                  type="button"
                  className="pose-chip"
                  aria-pressed={propFilter === 'all'}
                  data-testid="prop-cat-all"
                  onClick={() => setPropFilter('all')}
                  style={{ minWidth: 'var(--hit)' }}
                >
                  All
                </button>
                {PROP_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    className="pose-chip"
                    aria-pressed={propFilter === cat.id}
                    data-testid={`prop-cat-${cat.id}`}
                    onClick={() => setPropFilter(cat.id)}
                    style={{ minWidth: 'var(--hit)' }}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
              <div className="prop-picker-grid" style={{ marginTop: 0 }}>
                {visibleProps.map((prop) => (
                  <button
                    key={prop.id}
                    type="button"
                    className="prop-btn"
                    data-testid={`add-prop-${prop.id}`}
                    onClick={() => addPropToScene(prop.id)}
                  >
                    <CubeIcon />
                    <span>{prop.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {addTab === 'animals' && (
            <div className="studio-card rp-card" style={CARD_STYLE}>
              <span style={CARD_TITLE_STYLE}>Rigged Animals</span>
              <div className="prop-picker-grid" style={{ marginTop: 0 }}>
                {ANIMAL_SPECIES_LIST.map((animal) => (
                  <button
                    key={animal.species}
                    type="button"
                    className="prop-btn"
                    data-testid={`add-animal-${animal.species}`}
                    onClick={() => addAnimalToScene(animal.species)}
                  >
                    <PawIcon />
                    <span>{animal.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {addTab === 'import' && (
            <div className="studio-card rp-card scene-import-panel" data-testid="scene-import-panel" style={CARD_STYLE}>
              <input
                ref={fileInputRef}
                type="file"
                accept={ACCEPTED_MODEL_EXTENSIONS}
                data-testid="input-import-model"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const file = e.currentTarget.files?.[0];
                  e.currentTarget.value = '';
                  if (!file) return;
                  void importModelFileAction(file).then(() => refreshRecentAssets());
                }}
              />
              <button
                type="button"
                className="btn btn-accent scene-import-choose-btn"
                data-testid="btn-import-model"
                onClick={() => fileInputRef.current?.click()}
              >
                <ImportModelIcon />
                <span>Choose 3D Model</span>
              </button>
              <div className="scene-import-card">
                <p>
                  Pick a .glb, .gltf, .vrm, .fbx, .obj, .dae, or .zip (with textures) file. Rigged
                  human models (VRM, Mixamo) pose right away; unrigged models can be added as a prop
                  or auto-rigged with ~10 taps.
                </p>
                <p className="scene-import-tip">
                  Tip: You can also drag and drop a 3D file (or .ripplepose save) straight onto the
                  stage.
                </p>
              </div>
              {recentAssets.length > 0 && (
                <div className="scene-import-recent">
                  <span style={CARD_TITLE_STYLE}>Recent Imported Models</span>
                  <ul className="scene-import-recent-list">
                    {recentAssets.map((asset) => (
                      <li key={asset.assetId} className="scene-import-recent-row">
                        <div className="scene-import-recent-info">
                          <span className="scene-import-recent-name" title={asset.filename}>
                            {cleanModelName(asset.filename)}
                          </span>
                          <span className="scene-import-recent-meta">
                            {asset.format.toUpperCase()}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="btn scene-import-recent-btn"
                          data-testid={`btn-reimport-${asset.assetId}`}
                          onClick={() => {
                            void loadAssetBlob(asset.assetId).then((bytes) => {
                              if (bytes) {
                                void openImportDialogForBytes(asset.filename, bytes, true);
                              }
                            });
                          }}
                        >
                          Add Again
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {sceneTab === 'stage' && (
        <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
          <div className="studio-card rp-card" data-testid="section-backdrops" style={CARD_STYLE}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={CARD_TITLE_STYLE}>Floor &amp; Backdrops</span>
              <span className="outliner-badge">
                {ENVIRONMENT_LIST.find((env) => env.id === doc.environment)?.label}
              </span>
            </div>

            <div className="env-grid" role="group" aria-label="Backdrops" style={{ marginTop: 0 }}>
              {ENVIRONMENT_LIST.map((env) => (
                <button
                  key={env.id}
                  type="button"
                  className="env-card"
                  data-testid={`env-btn-${env.id}`}
                  aria-pressed={doc.environment === env.id}
                  onClick={() => setSceneEnvironment(env.id)}
                >
                  <span>{env.label}</span>
                  <small>{env.description}</small>
                </button>
              ))}
            </div>

            <label className="toggle-row" htmlFor={gridLabelId}>
              <span className="toggle-row-label">
                Floor grid
                <span className="toggle-row-hint">Show reference lines on the ground</span>
              </span>
              <button
                id={gridLabelId}
                type="button"
                role="switch"
                className="toggle-switch"
                aria-checked={doc.grid}
                aria-label="Floor grid"
                data-testid="grid-toggle"
                onClick={toggleSceneGrid}
              />
            </label>
          </div>

          <div className="studio-card rp-card" data-testid="section-light-sky" style={CARD_STYLE}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={CARD_TITLE_STYLE}>Sky &amp; HDRI Environment</span>
              <span className="outliner-badge">
                {HDRI_CATALOG.find((h) => h.id === hdri.id)?.label ?? 'None'}
              </span>
            </div>

            <div className="hdri-grid" role="group" aria-label="Environment sky">
              {HDRI_CATALOG.map((entry) => {
                const active = hdri.id === entry.id;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    className="pose-chip hdri-chip"
                    aria-pressed={active}
                    data-testid={`hdri-${entry.id}`}
                    onClick={() => setHdriAction({ id: entry.id })}
                  >
                    {entry.label}
                  </button>
                );
              })}
            </div>

            {hdri.id !== 'none' && (
              <div style={{ display: 'grid', gap: 'var(--space-1)', paddingTop: 4 }}>
                <SliderRow
                  label="Sky brightness"
                  value={hdri.intensity}
                  min={0}
                  max={3}
                  step={0.05}
                  defaultValue={0.55}
                  origin={0}
                  format={(v) => v.toFixed(2)}
                  testId="slider-hdri-intensity"
                  onBegin={beginSkySlider}
                  onChange={(v) => setHdriAction({ intensity: v })}
                  onCommit={() => commitSkySlider('Sky brightness')}
                />
                <SliderRow
                  label="Sky rotation"
                  value={hdri.rotationDeg}
                  min={0}
                  max={360}
                  step={1}
                  defaultValue={0}
                  origin={0}
                  format={(v) => `${Math.round(v)}°`}
                  testId="slider-hdri-rotation"
                  onBegin={beginSkySlider}
                  onChange={(v) => setHdriAction({ rotationDeg: v })}
                  onCommit={() => commitSkySlider('Sky rotation')}
                />
                <label className="toggle-row" htmlFor={hdriBgId}>
                  <span className="toggle-row-label">
                    Show Sky Backdrop
                    <span className="toggle-row-hint">Use sky dome behind the scene</span>
                  </span>
                  <button
                    id={hdriBgId}
                    type="button"
                    role="switch"
                    className="toggle-switch"
                    aria-checked={hdri.showBackground}
                    aria-label="Show Sky Backdrop"
                    data-testid="toggle-hdri-bg"
                    onClick={() => setHdriAction({ showBackground: !hdri.showBackground })}
                  />
                </label>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
