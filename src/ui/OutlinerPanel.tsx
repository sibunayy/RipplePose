import { useEffect, useState, type CSSProperties } from 'react';
import { isEffectivelyHidden, isEffectivelyLocked, treeRows } from '../doc/objectOps';
import type { SceneObjectKind } from '../doc/types';
import { ANIMAL_RIGS } from '../scene/animals';
import { useScene } from '../store/sceneStore';
import {
  deleteObjectById,
  deleteObjectsByIds,
  duplicateObjectById,
  duplicateObjectsByIds,
  groupSelectedObjects,
  renameObjectById,
  setObjectsLocked,
  setObjectsVisible,
  toggleObjectLocked,
  toggleObjectVisible,
  ungroupSelectedObject,
} from './actions';
import {
  CopyIcon,
  CubeIcon,
  EditIcon,
  EyeIcon,
  EyeOffIcon,
  GroupIcon,
  LockIcon,
  PawIcon,
  PoseIcon,
  TrashIcon,
  UngroupIcon,
  UnlockIcon,
} from './icons';
import { useUi } from './uiStore';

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

/** Focused scene hierarchy tree and multi-select batch toolbar (Selected tab owns per-object controls). */
export function OutlinerPanel() {
  const doc = useScene((s) => s.doc);
  const selection = useScene((s) => s.selection);
  const activeObjectId = useScene((s) => s.activeObjectId);

  const selectedIds = useUi((s) => s.selectedIds);
  const toggleSelectedId = useUi((s) => s.toggleSelectedId);
  const clearSelectedIds = useUi((s) => s.clearSelectedIds);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');

  const rows = treeRows(doc);
  const activeId = selection?.objectId ?? activeObjectId ?? doc.order[0] ?? null;
  const activeObj = activeId ? doc.objects[activeId] : undefined;
  const validSelectedIds = selectedIds.filter((id) => Boolean(doc.objects[id]));

  useEffect(() => {
    if (renamingId && !doc.objects[renamingId]) {
      setRenamingId(null);
    }
  }, [doc.objects, renamingId]);

  const startRename = () => {
    if (!activeObj) return;
    setRenamingId(activeObj.id);
    setRenameText(activeObj.name);
  };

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
    <div className="outliner-panel" data-testid="outliner-panel">
      {hasSelection && (
        <div
          className="outliner-toolbar"
          role="group"
          aria-label="Multi-select actions"
          data-testid="outliner-multiselect-bar"
          style={{ marginTop: 0, marginBottom: 'var(--space-2)' }}
        >
          {validSelectedIds.length >= 2 && (
            <button
              type="button"
              className="action-btn"
              data-testid="outliner-batch-group-btn"
              onClick={() => groupSelectedObjects(validSelectedIds)}
            >
              <GroupIcon />
              <span>Group</span>
            </button>
          )}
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
                aria-label={`Select ${obj.name} for batch actions`}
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
                    {ANIMAL_RIGS[obj.species]?.label ?? 'Animal'}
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
    </div>
  );
}
