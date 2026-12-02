import { useEffect, useId, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { isEffectivelyHidden, isEffectivelyLocked, setObjectTransform, treeRows } from '../doc/objectOps';
import type { SceneObject, SceneObjectKind } from '../doc/types';
import { ANIMAL_RIGS } from '../scene/animals';
import { PROP_VARIANT_COLORS } from '../scene/material';
import { PROP_LIBRARY } from '../scene/props';
import { useScene } from '../store/sceneStore';
import {
  applyAnimalPreset,
  beginAttachProp,
  deleteObjectById,
  deleteObjectsByIds,
  detachPropAction,
  duplicateObjectById,
  duplicateObjectsByIds,
  groupSelectedObjects,
  jointLabel,
  quickAttachPropToPreferredBone,
  renameObjectById,
  resetAnimalPose,
  setObjectsLocked,
  setObjectsVisible,
  setPropVariant,
  toggleObjectLocked,
  toggleObjectVisible,
  ungroupSelectedObject,
} from './actions';
import {
  AttachIcon,
  CopyIcon,
  CubeIcon,
  DetachIcon,
  EditIcon,
  EyeIcon,
  EyeOffIcon,
  GroupIcon,
  LockIcon,
  PawIcon,
  PoseIcon,
  ResetIcon,
  TrashIcon,
  UngroupIcon,
  UnlockIcon,
} from './icons';
import { PORTRAIT_MAX_WIDTH, useUi } from './uiStore';

const DOUBLE_TAP_MS = 350;

type TransformKey = 'y' | 'x' | 'z' | 'ry' | 'scale';

interface TransformSpec {
  key: TransformKey;
  label: string;
  min: number;
  max: number;
  step: number;
  neutral: number;
  format: (v: number) => string;
}

const TRANSFORM_SPECS: readonly TransformSpec[] = [
  { key: 'y', label: 'Height Y', min: -1, max: 3, step: 0.01, neutral: 0, format: (v) => `${v.toFixed(2)} m` },
  { key: 'x', label: 'Left / Right X', min: -4, max: 4, step: 0.01, neutral: 0, format: (v) => `${v.toFixed(2)} m` },
  { key: 'z', label: 'Forward / Back Z', min: -4, max: 4, step: 0.01, neutral: 0, format: (v) => `${v.toFixed(2)} m` },
  { key: 'ry', label: 'Turn (Rotate Y)', min: -180, max: 180, step: 1, neutral: 0, format: (v) => `${Math.round(v)}°` },
  { key: 'scale', label: 'Size (Scale)', min: 0.25, max: 3, step: 0.01, neutral: 1, format: (v) => `${v.toFixed(2)}×` },
];

function readTransformValue(obj: SceneObject, key: TransformKey): number {
  switch (key) {
    case 'y':
      return obj.position[1];
    case 'x':
      return obj.position[0];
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
      case 'y':
        setObjectTransform(d, id, { position: [cur.position[0], value, cur.position[2]] });
        break;
      case 'x':
        setObjectTransform(d, id, { position: [value, cur.position[1], cur.position[2]] });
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

function formatBoneTitle(bone: string): string {
  const spaced = bone.replace(/([A-Z])/g, ' $1').trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function KindIcon({ kind }: { kind: SceneObjectKind }) {
  switch (kind) {
    case 'character':
      return <PoseIcon />;
    case 'prop':
      return <CubeIcon />;
    case 'animal':
      return <PawIcon />;
    case 'group':
      return <GroupIcon />;
  }
}

function CheckGlyph({ checked }: { checked: boolean }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 18 18"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="2.5" y="2.5" width="13" height="13" rx="3.5" />
      {checked && <path d="m5.5 9.2 2.4 2.4 4.6-4.8" />}
    </svg>
  );
}

function TransformSlider({ id, spec }: { id: string; spec: TransformSpec }) {
  const raw = useScene((s) => {
    const obj = s.doc.objects[id];
    return obj ? readTransformValue(obj, spec.key) : spec.neutral;
  });
  const clampedValue = Math.max(spec.min, Math.min(spec.max, raw));
  const inputId = useId();
  const dragging = useRef(false);
  const lastLabelTap = useRef(0);
  const dragCleanup = useRef<(() => void) | null>(null);
  const name = `Transform: ${spec.label}`;

  const endDrag = () => {
    dragCleanup.current?.();
    if (!dragging.current) return;
    dragging.current = false;
    useScene.getState().commitEdit(name);
  };
  useEffect(() => endDrag, []);

  const onPointerDown = (e: ReactPointerEvent) => {
    if (dragging.current) return;
    dragging.current = true;
    useScene.getState().beginEdit();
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

  const reset = () => writeTransformValue(id, spec.key, spec.neutral);

  const onLabelPointerDown = (e: ReactPointerEvent) => {
    const now = e.timeStamp;
    if (now - lastLabelTap.current < DOUBLE_TAP_MS) {
      lastLabelTap.current = 0;
      reset();
    } else lastLabelTap.current = now;
  };

  const t = (x: number) => Math.max(0, Math.min(1, (x - spec.min) / (spec.max - spec.min)));
  const origin = t(spec.neutral);
  const valT = t(clampedValue);
  const lo = Math.min(origin, valT);
  const hi = Math.max(origin, valT);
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
        <output htmlFor={inputId} className="slider-value" data-testid={`transform-value-${spec.key}`}>
          {spec.format(raw)}
        </output>
      </div>
      <input
        id={inputId}
        className="slider"
        type="range"
        min={spec.min}
        max={spec.max}
        step={spec.step}
        value={clampedValue}
        style={style}
        aria-label={spec.label}
        aria-valuetext={spec.format(raw)}
        data-testid={`transform-${spec.key}`}
        onPointerDown={onPointerDown}
        onChange={(e) => writeTransformValue(id, spec.key, Number(e.currentTarget.value))}
        onKeyDown={(e) => {
          if (e.key === 'Delete' || e.key === 'Backspace') {
            e.preventDefault();
            reset();
          }
        }}
      />
    </div>
  );
}

/** Outliner hierarchy, object actions, prop/animal controls, and transform sliders. */
export function OutlinerPanel() {
  const doc = useScene((s) => s.doc);
  const selection = useScene((s) => s.selection);
  const activeObjectId = useScene((s) => s.activeObjectId);

  const selectedIds = useUi((s) => s.selectedIds);
  const toggleSelectedId = useUi((s) => s.toggleSelectedId);
  const clearSelectedIds = useUi((s) => s.clearSelectedIds);
  const attachingPropId = useUi((s) => s.attachingPropId);
  const setAttachingPropId = useUi((s) => s.setAttachingPropId);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');

  const rows = treeRows(doc);
  const activeId = selection?.objectId ?? activeObjectId ?? doc.order[0] ?? null;
  const activeObj = activeId ? doc.objects[activeId] : undefined;
  const validSelectedIds = selectedIds.filter((id) => Boolean(doc.objects[id]));
  const hasCharacter = doc.order.some((oid) => doc.objects[oid]?.kind === 'character');

  useEffect(() => {
    if (renamingId && !doc.objects[renamingId]) {
      setRenamingId(null);
    }
  }, [doc.objects, renamingId]);

  /** Enters tap-a-hand mode; on narrow screens the Properties drawer steps aside so every hand is tappable. */
  const startAttach = (propId: string) => {
    beginAttachProp(propId);
    if (typeof window !== 'undefined' && window.matchMedia?.(`(max-width: ${PORTRAIT_MAX_WIDTH}px), (orientation: portrait)`).matches) {
      useUi.getState().setInspectorOpen(false);
    }
  };

  const startRename = () => {
    if (!activeObj) return;
    setRenamingId(activeObj.id);
    setRenameText(activeObj.name);
  };

  const activeLocked = activeObj ? isEffectivelyLocked(doc, activeObj.id) : false;
  const activeAttached = Boolean(activeObj && activeObj.kind === 'prop' && activeObj.attachment);
  const showTransforms = Boolean(activeObj && !activeLocked && !activeAttached);
  const hasSelection = validSelectedIds.length > 0;
  const anySelectedVisible = validSelectedIds.some((id) => doc.objects[id]?.visible);
  const anySelectedUnlocked = validSelectedIds.some((id) => !doc.objects[id]?.locked);

  const handleDeleteAction = () => {
    if (hasSelection) {
      const res = deleteObjectsByIds(validSelectedIds);
      if (res.deleted > 0) clearSelectedIds();
    } else if (activeObj) {
      deleteObjectById(activeObj.id);
    }
  };

  const handleDuplicateAction = () => {
    if (hasSelection) {
      duplicateObjectsByIds(validSelectedIds);
    } else if (activeObj) {
      duplicateObjectById(activeObj.id);
    }
  };

  return (
    <div className="outliner-panel">
      {hasSelection && (
        <div
          className="outliner-toolbar"
          role="group"
          aria-label="Multi-select actions"
          data-testid="outliner-multiselect-bar"
          style={{ marginTop: 0, marginBottom: 'var(--space-2)' }}
        >
          <button
            type="button"
            className="action-btn"
            data-testid="outliner-batch-visibility-btn"
            onClick={() => setObjectsVisible(validSelectedIds, !anySelectedVisible)}
          >
            {anySelectedVisible ? <EyeOffIcon /> : <EyeIcon />}
            <span>{anySelectedVisible ? 'Hide' : 'Show'}</span>
          </button>
          <button
            type="button"
            className="action-btn"
            data-testid="outliner-batch-lock-btn"
            onClick={() => setObjectsLocked(validSelectedIds, anySelectedUnlocked)}
          >
            {anySelectedUnlocked ? <LockIcon /> : <UnlockIcon />}
            <span>{anySelectedUnlocked ? 'Lock' : 'Unlock'}</span>
          </button>
          <button
            type="button"
            className="action-btn"
            data-testid="outliner-batch-delete-btn"
            data-danger="true"
            onClick={handleDeleteAction}
          >
            <TrashIcon />
            <span>Delete ({validSelectedIds.length})</span>
          </button>
          <button
            type="button"
            className="action-btn"
            data-testid="outliner-batch-clear-btn"
            onClick={clearSelectedIds}
          >
            <span>Clear</span>
          </button>
        </div>
      )}

      <ul className="outliner-list" role="listbox" aria-label="Scene objects">
        {rows.map((row) => {
          const obj = doc.objects[row.id];
          if (!obj) return null;
          const isActive = row.id === activeId;
          const hidden = isEffectivelyHidden(doc, row.id);
          const locked = isEffectivelyLocked(doc, row.id);
          const checked = selectedIds.includes(row.id);

          if (renamingId === row.id) {
            return (
              <li key={row.id}>
                <form
                  className="outliner-rename-row"
                  style={{ '--depth': row.depth } as CSSProperties}
                  onSubmit={(e) => {
                    e.preventDefault();
                    renameObjectById(row.id, renameText);
                    setRenamingId(null);
                  }}
                >
                  <input
                    type="text"
                    className="outliner-rename-input"
                    data-testid="outliner-rename-input"
                    aria-label="Object name"
                    maxLength={60}
                    value={renameText}
                    onChange={(e) => setRenameText(e.currentTarget.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        e.stopPropagation();
                        setRenamingId(null);
                      }
                    }}
                    autoFocus
                  />
                  <button
                    type="submit"
                    className="btn btn-accent"
                    data-testid="outliner-rename-save-btn"
                    style={{ padding: '0 var(--space-2)' }}
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    className="btn btn-quiet"
                    data-testid="outliner-rename-cancel-btn"
                    style={{ padding: '0 var(--space-2)' }}
                    onClick={() => setRenamingId(null)}
                  >
                    Cancel
                  </button>
                </form>
              </li>
            );
          }

          const rowClass = [
            'outliner-row',
            isActive && 'is-active',
            hidden && 'is-hidden',
            locked && 'is-locked',
            checked && 'is-checked',
          ]
            .filter(Boolean)
            .join(' ');

          return (
            <li
              key={row.id}
              className={rowClass}
              style={{ '--depth': row.depth } as CSSProperties}
              data-testid={`outliner-row-${row.id}`}
              data-active={isActive || undefined}
              aria-selected={isActive}
            >
              <button
                type="button"
                className="outliner-icon-btn"
                aria-label={`Select ${obj.name} for grouping`}
                aria-pressed={checked}
                data-testid={`outliner-check-${row.id}`}
                onClick={() => toggleSelectedId(row.id)}
              >
                <CheckGlyph checked={checked} />
              </button>

              <button
                type="button"
                className="outliner-select-btn"
                data-testid={`outliner-select-${row.id}`}
                onClick={() => {
                  const s = useScene.getState();
                  if (s.selection?.objectId !== row.id) s.select(null);
                  s.setActiveObject(row.id);
                }}
              >
                <KindIcon kind={obj.kind} />
                <span className="outliner-name">{obj.name}</span>
                {obj.kind === 'prop' && obj.attachment && <span className="outliner-badge">Attached</span>}
                {obj.kind === 'group' && (
                  <span className="outliner-badge" data-kind="group">
                    Group
                  </span>
                )}
                {obj.kind === 'animal' && (
                  <span className="outliner-badge" data-kind="animal">
                    FK
                  </span>
                )}
              </button>

              <button
                type="button"
                className="outliner-icon-btn"
                data-testid={`outliner-eye-${row.id}`}
                aria-label={obj.visible ? `Hide ${obj.name}` : `Show ${obj.name}`}
                data-off={!obj.visible || undefined}
                onClick={() => toggleObjectVisible(row.id)}
              >
                {obj.visible ? <EyeIcon /> : <EyeOffIcon />}
              </button>

              <button
                type="button"
                className="outliner-icon-btn"
                data-testid={`outliner-lock-${row.id}`}
                aria-label={obj.locked ? `Unlock ${obj.name}` : `Lock ${obj.name}`}
                aria-pressed={obj.locked}
                data-off={!obj.locked || undefined}
                onClick={() => toggleObjectLocked(row.id)}
              >
                {obj.locked ? <LockIcon /> : <UnlockIcon />}
              </button>
            </li>
          );
        })}
      </ul>

      <div className="outliner-toolbar" role="group" aria-label="Object actions">
        <button
          type="button"
          className="action-btn"
          data-testid="outliner-rename-btn"
          disabled={!activeObj}
          onClick={startRename}
        >
          <EditIcon />
          <span>Rename</span>
        </button>
        <button
          type="button"
          className="action-btn"
          data-testid="outliner-duplicate-btn"
          disabled={!activeObj && !hasSelection}
          onClick={handleDuplicateAction}
        >
          <CopyIcon />
          <span>Duplicate</span>
        </button>
        <button
          type="button"
          className="action-btn"
          data-testid="outliner-group-btn"
          disabled={validSelectedIds.length < 2}
          onClick={() => groupSelectedObjects(validSelectedIds)}
        >
          <GroupIcon />
          <span>Group</span>
        </button>
        {activeObj?.kind === 'group' && (
          <button
            type="button"
            className="action-btn"
            data-testid="outliner-ungroup-btn"
            onClick={() => ungroupSelectedObject(activeObj.id)}
          >
            <UngroupIcon />
            <span>Ungroup</span>
          </button>
        )}
        <button
          type="button"
          className="action-btn"
          data-testid="outliner-delete-btn"
          data-danger="true"
          disabled={!activeObj && !hasSelection}
          onClick={handleDeleteAction}
        >
          <TrashIcon />
          <span>{validSelectedIds.length > 1 ? `Delete (${validSelectedIds.length})` : 'Delete'}</span>
        </button>
      </div>

      {activeObj && (
        <div className="transform-card" data-testid="selected-object-card">
          {activeObj.kind === 'prop' && (
            <div style={{ display: 'grid', gap: 'var(--space-2)', paddingBottom: 'var(--space-1)' }}>
              {activeObj.prop === 'custom' && (
                <p className="panel-hint" style={{ margin: 0 }} data-testid="custom-prop-label">
                  {activeObj.customAsset?.originalFilename ?? 'Custom prop'}
                </p>
              )}
              {activeObj.attachment ? (
                <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
                  <p className="panel-hint" style={{ margin: 0 }} data-testid="prop-attached-status">
                    Attached: {doc.objects[activeObj.attachment.objectId]?.name ?? 'Figure'} ·{' '}
                    {jointLabel(activeObj.attachment.bone)}
                  </p>
                  <div className="action-grid">
                    <button
                      type="button"
                      className="action-btn"
                      data-testid="prop-move-hand-btn"
                      aria-pressed={attachingPropId === activeObj.id}
                      onClick={() => {
                        if (attachingPropId === activeObj.id) setAttachingPropId(null);
                        else startAttach(activeObj.id);
                      }}
                    >
                      <AttachIcon />
                      <span>{attachingPropId === activeObj.id ? 'Tap a hand…' : 'Move Hand'}</span>
                    </button>
                    <button
                      type="button"
                      className="action-btn"
                      data-testid="prop-detach-btn"
                      onClick={() => detachPropAction(activeObj.id)}
                    >
                      <DetachIcon />
                      <span>Detach</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="action-grid">
                  <button
                    type="button"
                    className="action-btn"
                    data-testid="prop-attach-btn"
                    aria-pressed={attachingPropId === activeObj.id}
                    onClick={() => {
                      if (attachingPropId === activeObj.id) setAttachingPropId(null);
                      else startAttach(activeObj.id);
                    }}
                  >
                    <AttachIcon />
                    <span>{attachingPropId === activeObj.id ? 'Tap a hand…' : 'Attach to Hand'}</span>
                  </button>
                  <button
                    type="button"
                    className="action-btn"
                    data-testid="prop-quick-attach-btn"
                    disabled={!hasCharacter}
                    onClick={() => quickAttachPropToPreferredBone(activeObj.id)}
                  >
                    <AttachIcon />
                    <span>
                      Snap to{' '}
                      {formatBoneTitle(
                        activeObj.prop === 'custom'
                          ? 'rightHand'
                          : (PROP_LIBRARY[activeObj.prop].grip?.preferredBone ?? 'rightHand'),
                      )}
                    </span>
                  </button>
                </div>
              )}

              <div>
                <div className="slider-head" style={{ marginBottom: 'var(--space-1)' }}>
                  <span className="slider-label">Clay shade</span>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-1)' }} role="group" aria-label="Clay shade">
                  {PROP_VARIANT_COLORS.map((hex, idx) => {
                    const selected = activeObj.variant === idx;
                    return (
                      <button
                        key={hex}
                        type="button"
                        className="outliner-icon-btn"
                        aria-label={`Clay shade ${idx + 1}`}
                        aria-pressed={selected}
                        data-testid={`prop-variant-${idx}`}
                        onClick={() => setPropVariant(activeObj.id, idx)}
                      >
                        <span
                          aria-hidden="true"
                          style={{
                            width: 22,
                            height: 22,
                            borderRadius: '50%',
                            backgroundColor: hex,
                            boxShadow: selected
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
          )}

          {activeObj.kind === 'animal' && (
            <div style={{ display: 'grid', gap: 'var(--space-2)', paddingBottom: 'var(--space-1)' }}>
              <div className="animal-note" data-testid="animal-fk-note" style={{ marginTop: 0 }}>
                <PawIcon />
                <span>
                  Animals pose joint-by-joint using the rotation rings. Tap any joint dot on the animal. Human pose
                  presets and IK don&apos;t apply to animals.
                </span>
              </div>
              <div className="action-grid" role="group" aria-label="Animal poses">
                {ANIMAL_RIGS[activeObj.species].presets.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className="action-btn"
                    data-testid={`animal-preset-${preset.id}`}
                    onClick={() => applyAnimalPreset(activeObj.id, preset.pose, preset.label)}
                  >
                    <span>{preset.label}</span>
                  </button>
                ))}
                <button
                  type="button"
                  className="action-btn"
                  data-testid="animal-reset-pose-btn"
                  data-danger="true"
                  onClick={() => resetAnimalPose(activeObj.id)}
                >
                  <ResetIcon />
                  <span>Reset pose</span>
                </button>
              </div>
            </div>
          )}

          {showTransforms ? (
            <div className="transform-grid" data-columns="1">
              {TRANSFORM_SPECS.map((spec) => (
                <TransformSlider key={`${activeObj.id}-${spec.key}`} id={activeObj.id} spec={spec} />
              ))}
            </div>
          ) : (
            activeLocked && (
              <p className="panel-hint" style={{ margin: '0 0 var(--space-2)' }}>
                Locked — unlock in the list above to move or resize.
              </p>
            )
          )}
        </div>
      )}
    </div>
  );
}
