import { useEffect, useRef } from 'react';
import { isEffectivelyLocked, setObjectTransform } from '../doc/objectOps';
import type { SceneObject } from '../doc/types';
import { useScene } from '../store/sceneStore';
import { toggleObjectLocked } from './actions';
import { ResetIcon, UnlockIcon } from './icons';
import { SliderRow } from './SliderRow';

type TransformKey = 'x' | 'y' | 'z' | 'ry' | 'scale';

interface TransformSpec {
  key: TransformKey;
  label: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  origin: number;
  format: (v: number) => string;
}

const TRANSFORM_SPECS: readonly TransformSpec[] = [
  { key: 'x', label: 'Position X', min: -4, max: 4, step: 0.01, defaultValue: 0, origin: 0, format: (v) => `${v.toFixed(2)} m` },
  { key: 'y', label: 'Height Y', min: -1, max: 3, step: 0.01, defaultValue: 0, origin: 0, format: (v) => `${v.toFixed(2)} m` },
  { key: 'z', label: 'Position Z', min: -4, max: 4, step: 0.01, defaultValue: 0, origin: 0, format: (v) => `${v.toFixed(2)} m` },
  { key: 'ry', label: 'Turn Y', min: -180, max: 180, step: 1, defaultValue: 0, origin: 0, format: (v) => `${Math.round(v)}°` },
  { key: 'scale', label: 'Scale', min: 0.25, max: 3, step: 0.01, defaultValue: 1, origin: 1, format: (v) => `${v.toFixed(2)}×` },
];

function readTransformValue(obj: SceneObject, key: TransformKey): number {
  switch (key) {
    case 'x':
      return obj.position[0];
    case 'y':
      return obj.position[1];
    case 'z':
      return obj.position[2];
    case 'ry':
      return Math.round((obj.rotation[1] * 180) / Math.PI);
    case 'scale':
      return obj.scale[0];
  }
}

function writeTransformValue(id: string, key: TransformKey, value: number): void {
  useScene.getState().edit((d) => {
    const cur = d.objects[id];
    if (!cur) return;
    switch (key) {
      case 'x':
        setObjectTransform(d, id, { position: [value, cur.position[1], cur.position[2]] });
        break;
      case 'y':
        setObjectTransform(d, id, { position: [cur.position[0], value, cur.position[2]] });
        break;
      case 'z':
        setObjectTransform(d, id, { position: [cur.position[0], cur.position[1], value] });
        break;
      case 'ry':
        setObjectTransform(d, id, { rotation: [cur.rotation[0], (value * Math.PI) / 180, cur.rotation[2]] });
        break;
      case 'scale':
        setObjectTransform(d, id, { scale: [value, value, value] });
        break;
    }
  });
}

function resetObjectTransformAction(id: string): void {
  useScene.getState().edit((d) => {
    setObjectTransform(d, id, {
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    });
  });
}

/** United Position X/Y/Z, Turn Y, and Scale sliders for the selected object. */
export function TransformCard({ objectId }: { objectId?: string }) {
  const doc = useScene((s) => s.doc);
  const selection = useScene((s) => s.selection);
  const activeObjectId = useScene((s) => s.activeObjectId);
  const activeDragLabel = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (activeDragLabel.current) {
        const label = activeDragLabel.current;
        activeDragLabel.current = null;
        useScene.getState().commitEdit(label);
      }
    };
  }, []);

  const targetId = objectId ?? selection?.objectId ?? activeObjectId ?? doc.order[0] ?? null;
  const obj = targetId ? doc.objects[targetId] : undefined;
  if (!obj) return null;

  const locked = isEffectivelyLocked(doc, obj.id);
  const attached = obj.kind === 'prop' && Boolean(obj.attachment);
  const atDefault =
    Math.abs(obj.position[0]) < 1e-4 &&
    Math.abs(obj.position[1]) < 1e-4 &&
    Math.abs(obj.position[2]) < 1e-4 &&
    Math.abs(obj.rotation[1]) < 1e-4 &&
    Math.abs(obj.scale[0] - 1) < 1e-4;

  const beginSlider = (label: string) => {
    if (activeDragLabel.current) return;
    activeDragLabel.current = `Transform: ${label}`;
    useScene.getState().beginEdit();
  };

  const commitSlider = (label: string) => {
    const commitName = activeDragLabel.current ?? `Transform: ${label}`;
    activeDragLabel.current = null;
    useScene.getState().commitEdit(commitName);
  };

  return (
    <div
      className="studio-card rp-card transform-card"
      data-testid="transform-card"
      style={{ marginTop: 0, gap: 'var(--space-1)' }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 'var(--space-2)',
          marginBottom: 2,
        }}
      >
        <span
          style={{
            fontSize: 'var(--fs-xs)',
            fontWeight: 600,
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
            color: 'var(--text-muted)',
          }}
        >
          Position &amp; Size
        </span>
        {!locked && !attached && (
          <button
            type="button"
            className="btn btn-quiet studio-head-btn"
            data-testid="transform-reset-btn"
            disabled={atDefault}
            onClick={() => resetObjectTransformAction(obj.id)}
          >
            <ResetIcon />
            <span>Reset Position</span>
          </button>
        )}
      </div>

      {locked ? (
        <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
          <p className="panel-hint" style={{ margin: 0 }} data-testid="transform-locked-hint">
            Locked — unlock this item to move, turn, or resize it.
          </p>
          {obj.locked && (
            <button
              type="button"
              className="btn"
              data-testid="transform-unlock-btn"
              onClick={() => toggleObjectLocked(obj.id)}
            >
              <UnlockIcon />
              <span>Unlock</span>
            </button>
          )}
        </div>
      ) : attached ? (
        <div style={{ display: 'grid', gap: 'var(--space-1)' }}>
          <p className="panel-hint" style={{ margin: '0 0 var(--space-1)' }} data-testid="transform-attached-hint">
            Following attached hand — detach above to move freely.
          </p>
          {TRANSFORM_SPECS.filter((s) => s.key === 'scale').map((spec) => {
            const raw = readTransformValue(obj, spec.key);
            const clamped = Math.max(spec.min, Math.min(spec.max, raw));
            return (
              <SliderRow
                key={`${obj.id}-${spec.key}`}
                label={spec.label}
                value={clamped}
                min={spec.min}
                max={spec.max}
                step={spec.step}
                defaultValue={spec.defaultValue}
                origin={spec.origin}
                format={() => spec.format(raw)}
                testId={`transform-${spec.key}`}
                valueTestId={`transform-value-${spec.key}`}
                onBegin={() => beginSlider(spec.label)}
                onChange={(v) => writeTransformValue(obj.id, spec.key, v)}
                onCommit={() => commitSlider(spec.label)}
              />
            );
          })}
        </div>
      ) : (
        <div className="transform-grid" data-columns="1">
          {TRANSFORM_SPECS.map((spec) => {
            const raw = readTransformValue(obj, spec.key);
            const clamped = Math.max(spec.min, Math.min(spec.max, raw));
            return (
              <SliderRow
                key={`${obj.id}-${spec.key}`}
                label={spec.label}
                value={clamped}
                min={spec.min}
                max={spec.max}
                step={spec.step}
                defaultValue={spec.defaultValue}
                origin={spec.origin}
                format={() => spec.format(raw)}
                testId={`transform-${spec.key}`}
                valueTestId={`transform-value-${spec.key}`}
                onBegin={() => beginSlider(spec.label)}
                onChange={(v) => writeTransformValue(obj.id, spec.key, v)}
                onCommit={() => commitSlider(spec.label)}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
