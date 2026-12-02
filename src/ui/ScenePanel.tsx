import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { MAX_CHARACTERS, countCharacters } from '../doc/objectOps';
import { ACCEPTED_MODEL_EXTENSIONS } from '../import/types';
import { listAssets, loadAssetBlob, type AssetMeta } from '../persist/assetStore';
import { ANIMAL_SPECIES_LIST } from '../scene/animals';
import { ENVIRONMENT_LIST } from '../scene/environments';
import { PROP_CATEGORIES, PROP_LIST, type PropCategory } from '../scene/props';
import { useScene } from '../store/sceneStore';
import {
  addAnimalToScene,
  addCharacterToScene,
  addPropToScene,
  setSceneEnvironment,
  toggleSceneGrid,
} from './actions';
import {
  cleanModelName,
  importModelFileAction,
  openImportDialogForBytes,
} from './importActions';
import {
  CubeIcon,
  ImportModelIcon,
  PawIcon,
  PlusIcon,
  PoseIcon,
} from './icons';
import { OutlinerPanel } from './OutlinerPanel';
import { Section } from './Section';

type AddCategory = 'figures' | 'props' | 'animals' | 'import';
type PropFilter = 'all' | PropCategory;

/** Scene inspector tab: outliner, add figures/props/animals/import, and backdrop & grid controls. */
export function ScenePanel() {
  const doc = useScene((s) => s.doc);
  const [addTab, setAddTab] = useState<AddCategory>('figures');
  const [propFilter, setPropFilter] = useState<PropFilter>('all');
  const [recentAssets, setRecentAssets] = useState<AssetMeta[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const gridLabelId = useId();

  const refreshRecentAssets = useCallback(async () => {
    const all = await listAssets();
    setRecentAssets(all.filter((m) => m.format !== 'rwgt').slice(0, 8));
  }, []);

  useEffect(() => {
    if (addTab === 'import') {
      void refreshRecentAssets();
    }
  }, [addTab, refreshRecentAssets]);

  const charCount = countCharacters(doc);
  const visibleProps = propFilter === 'all' ? PROP_LIST : PROP_LIST.filter((p) => p.category === propFilter);

  return (
    <div className="scene-panel" data-testid="scene-panel">
      <section className="scene-section" aria-label="Outliner">
        <div className="scene-section-head">
          <span className="scene-section-title">
            Outliner
            <span className="scene-section-count">{doc.order.length}</span>
          </span>
        </div>
        <OutlinerPanel />
      </section>

      <section className="scene-section" aria-label="Add to scene">
        <div className="scene-section-head">
          <span className="scene-section-title">Add to scene</span>
        </div>
        <div className="add-tabs" role="tablist" aria-label="Add object category">
          <button
            type="button"
            role="tab"
            className="add-tab"
            aria-selected={addTab === 'figures'}
            data-testid="add-tab-figures"
            onClick={() => setAddTab('figures')}
          >
            <PoseIcon />
            <span>Objects</span>
          </button>
          <button
            type="button"
            role="tab"
            className="add-tab"
            aria-selected={addTab === 'props'}
            data-testid="add-tab-props"
            onClick={() => setAddTab('props')}
          >
            <CubeIcon />
            <span>Props</span>
          </button>
          <button
            type="button"
            role="tab"
            className="add-tab"
            aria-selected={addTab === 'animals'}
            data-testid="add-tab-animals"
            onClick={() => setAddTab('animals')}
          >
            <PawIcon />
            <span>Animals</span>
          </button>
          <button
            type="button"
            role="tab"
            className="add-tab"
            aria-selected={addTab === 'import'}
            data-testid="scene-tab-import"
            onClick={() => setAddTab('import')}
          >
            <ImportModelIcon />
            <span>Import</span>
          </button>
        </div>

        {addTab === 'figures' && (
          <button
            type="button"
            className="btn btn-accent"
            data-testid="scene-add-char-btn"
            onClick={() => void addCharacterToScene()}
            style={{ width: '100%', justifyContent: 'space-between' }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <PlusIcon />
              <span>Add figure</span>
            </span>
            <span style={{ fontVariantNumeric: 'tabular-nums', opacity: 0.9 }}>
              {charCount} / {MAX_CHARACTERS}
            </span>
          </button>
        )}

        {addTab === 'props' && (
          <div>
            <div className="pose-chips" role="group" aria-label="Prop categories">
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
            <div className="prop-picker-grid">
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
          <div className="prop-picker-grid">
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
        )}

        {addTab === 'import' && (
          <div className="scene-import-panel" data-testid="scene-import-panel">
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
                human models (VRM, Mixamo) pose right away; unrigged models can be added as a prop or
                auto-rigged with ~10 taps.
              </p>
              <p className="scene-import-tip">
                Tip: You can also drag and drop a 3D file (or .ripplepose save) straight onto the
                stage.
              </p>
            </div>
            {recentAssets.length > 0 && (
              <div className="scene-import-recent">
                <div className="scene-section-head">
                  <span className="scene-section-title">Recent Imported Models</span>
                </div>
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
      </section>

      <Section
        title="Backdrops"
        badge={ENVIRONMENT_LIST.find((env) => env.id === doc.environment)?.label}
        defaultOpen={true}
        testId="section-backdrops"
      >
        <div className="env-grid" role="group" aria-label="Backdrops">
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
      </Section>
    </div>
  );
}
