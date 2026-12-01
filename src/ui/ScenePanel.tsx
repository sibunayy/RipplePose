import { useId, useState } from 'react';
import { MAX_CHARACTERS, countCharacters } from '../doc/objectOps';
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
import { BackdropIcon, CubeIcon, PawIcon, PlusIcon, PoseIcon } from './icons';
import { OutlinerPanel } from './OutlinerPanel';

type AddCategory = 'figures' | 'props' | 'animals';
type PropFilter = 'all' | PropCategory;

/** Scene inspector tab: outliner, add figures/props/animals, and backdrop & grid controls. */
export function ScenePanel() {
  const doc = useScene((s) => s.doc);
  const [addTab, setAddTab] = useState<AddCategory>('figures');
  const [propFilter, setPropFilter] = useState<PropFilter>('all');
  const gridLabelId = useId();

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
            <span>Figures</span>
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
      </section>

      <section className="scene-section" aria-label="Backdrop and grid">
        <div className="scene-section-head">
          <span className="scene-section-title">
            <BackdropIcon />
            <span>Backdrop &amp; grid</span>
          </span>
        </div>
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
      </section>
    </div>
  );
}
