import { countCharacters, isEffectivelyLocked, MAX_CHARACTERS, subtreeIds } from '../doc/objectOps';
import type { SceneObject, SceneObjectKind } from '../doc/types';
import { ANIMAL_RIGS } from '../scene/animals';
import { PROP_LIBRARY } from '../scene/props';
import { useScene } from '../store/sceneStore';
import {
  addCharacterToScene,
  deleteObjectById,
  duplicateObjectById,
  jointLabel,
  toggleObjectLocked,
  toggleObjectVisible,
} from './actions';
import {
  CopyIcon,
  CubeIcon,
  EyeIcon,
  EyeOffIcon,
  GroupIcon,
  LockIcon,
  PawIcon,
  PlusIcon,
  PoseIcon,
  SceneIcon,
  TrashIcon,
  UnlockIcon,
} from './icons';
import { useUi } from './uiStore';

const KIND_BADGE: Record<SceneObjectKind, string> = {
  character: 'Figure',
  prop: 'Prop',
  animal: 'Animal',
  group: 'Group',
};

function KindGlyph({ kind }: { kind: SceneObjectKind }) {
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

function objectSubtitle(obj: SceneObject, memberCount: number): string {
  switch (obj.kind) {
    case 'character': {
      if (obj.customAsset) {
        return obj.customAsset.originalFilename.replace(/\.[^.]+$/, '') || 'Custom Figure';
      }
      const sex = obj.body.gender <= 0.25 ? 'Female' : obj.body.gender >= 0.75 ? 'Male' : 'Neutral';
      const style = obj.body.style.charAt(0).toUpperCase() + obj.body.style.slice(1);
      return `${sex} · ${style}`;
    }
    case 'prop': {
      if (obj.attachment) {
        return `Attached · ${jointLabel(obj.attachment.bone)}`;
      }
      if (obj.prop === 'custom') {
        return obj.customAsset?.originalFilename.replace(/\.[^.]+$/, '') || 'Custom Prop';
      }
      return PROP_LIBRARY[obj.prop]?.label ?? 'Studio Prop';
    }
    case 'animal':
      return ANIMAL_RIGS[obj.species]?.label ?? obj.species;
    case 'group':
      return `${memberCount} ${memberCount === 1 ? 'item' : 'items'}`;
  }
}

function openSceneLayers(): void {
  const ui = useUi.getState() as unknown as {
    setTab?: (t: 'selected' | 'scene' | 'studio') => void;
    setActiveTab?: (t: string) => void;
    setSceneSubTab?: (sub: 'layers' | 'add' | 'stage') => void;
  };
  if (ui.setTab) ui.setTab('scene');
  else ui.setActiveTab?.('scene');
  ui.setSceneSubTab?.('layers');
}

/** Compact context card pinned at the top of the Selected tab with quick hide, lock, duplicate, and delete actions. */
export function SelectedObjectHeader({ objectId }: { objectId?: string }) {
  const doc = useScene((s) => s.doc);
  const selection = useScene((s) => s.selection);
  const activeObjectId = useScene((s) => s.activeObjectId);

  const targetId = objectId ?? selection?.objectId ?? activeObjectId ?? doc.order[0] ?? null;
  const activeObj = targetId ? doc.objects[targetId] : undefined;

  if (!activeObj) {
    return (
      <div
        className="studio-card rp-card"
        data-testid="selected-empty-state"
        style={{ marginTop: 0, gap: 'var(--space-2)' }}
      >
        <div style={{ display: 'grid', gap: 2 }}>
          <strong style={{ fontSize: 'var(--fs-m)', fontWeight: 600 }}>Nothing selected</strong>
          <span style={{ fontSize: 'var(--fs-xs)', color: 'var(--text-muted)', lineHeight: '16px' }}>
            Tap an object on the stage, add a new figure, or pick one from Scene layers.
          </span>
        </div>
        <div className="action-grid" role="group" aria-label="Empty scene actions">
          <button
            type="button"
            className="btn btn-accent"
            data-testid="empty-add-figure"
            onClick={() => void addCharacterToScene()}
          >
            <PlusIcon />
            <span>Add Figure</span>
          </button>
          <button
            type="button"
            className="btn"
            data-testid="empty-open-scene"
            onClick={openSceneLayers}
          >
            <SceneIcon />
            <span>Open Scene</span>
          </button>
        </div>
      </div>
    );
  }

  const memberCount =
    activeObj.kind === 'group'
      ? Object.values(doc.objects).filter((o) => o.parentId === activeObj.id).length
      : 0;
  const subtitle = objectSubtitle(activeObj, memberCount);
  const sub = subtreeIds(doc, activeObj.id);
  const subCharCount = sub.filter((oid) => doc.objects[oid]?.kind === 'character').length;
  const totalChars = countCharacters(doc);
  const canDelete = !(subCharCount > 0 && totalChars - subCharCount < 1);
  const canDuplicate = !(subCharCount > 0 && totalChars + subCharCount > MAX_CHARACTERS);
  const locked = isEffectivelyLocked(doc, activeObj.id);

  return (
    <div
      className="studio-card rp-card selected-object-header"
      data-testid="selected-object-header"
      data-kind={activeObj.kind}
      style={{ marginTop: 0, gap: 'var(--space-2)' }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--space-2)',
          minWidth: 0,
        }}
      >
        <span
          aria-hidden="true"
          style={{
            flex: 'none',
            display: 'grid',
            placeItems: 'center',
            width: 34,
            height: 34,
            borderRadius: 'var(--radius-s)',
            background: 'var(--accent-tint)',
            color: 'var(--accent-text)',
          }}
        >
          <KindGlyph kind={activeObj.kind} />
        </span>
        <div style={{ flex: '1 1 auto', minWidth: 0, display: 'grid', gap: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
            <span
              data-testid="selected-object-name"
              style={{
                flex: '0 1 auto',
                minWidth: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                fontSize: 'var(--fs-m)',
                fontWeight: 600,
                color: 'var(--text)',
              }}
            >
              {activeObj.name}
            </span>
            <span
              className="outliner-badge"
              data-testid="selected-object-badge"
              data-kind={activeObj.kind}
            >
              {KIND_BADGE[activeObj.kind]}
            </span>
          </div>
          <span
            data-testid="selected-object-subtitle"
            style={{
              fontSize: 'var(--fs-xs)',
              color: 'var(--text-muted)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {subtitle}
            {!activeObj.visible ? ' · Hidden' : ''}
            {locked ? ' · Locked' : ''}
          </span>
        </div>
      </div>

      <div
        role="group"
        aria-label={`${activeObj.name} quick actions`}
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
          gap: 4,
          paddingTop: 6,
          borderTop: '1px solid var(--border)',
        }}
      >
        <button
          type="button"
          className="outliner-icon-btn"
          data-testid="selected-toggle-visible"
          aria-label={activeObj.visible ? `Hide ${activeObj.name}` : `Show ${activeObj.name}`}
          aria-pressed={!activeObj.visible}
          title={activeObj.visible ? 'Hide' : 'Show'}
          onClick={() => toggleObjectVisible(activeObj.id)}
          style={{ width: '100%' }}
        >
          {activeObj.visible ? <EyeIcon /> : <EyeOffIcon />}
        </button>
        <button
          type="button"
          className="outliner-icon-btn"
          data-testid="selected-toggle-lock"
          aria-label={activeObj.locked ? `Unlock ${activeObj.name}` : `Lock ${activeObj.name}`}
          aria-pressed={activeObj.locked}
          title={activeObj.locked ? 'Unlock' : 'Lock'}
          onClick={() => toggleObjectLocked(activeObj.id)}
          style={{ width: '100%' }}
        >
          {activeObj.locked ? <LockIcon /> : <UnlockIcon />}
        </button>
        <button
          type="button"
          className="outliner-icon-btn"
          data-testid="selected-duplicate-btn"
          aria-label={`Duplicate ${activeObj.name}`}
          title="Duplicate"
          disabled={!canDuplicate}
          onClick={() => duplicateObjectById(activeObj.id)}
          style={{ width: '100%' }}
        >
          <CopyIcon />
        </button>
        <button
          type="button"
          className="outliner-icon-btn"
          data-testid="selected-delete-btn"
          aria-label={`Delete ${activeObj.name}`}
          title={locked ? 'Unlock to delete' : canDelete ? 'Delete' : 'Keep at least one figure'}
          disabled={!canDelete || locked}
          onClick={() => deleteObjectById(activeObj.id)}
          style={{ width: '100%', color: canDelete && !locked ? 'var(--danger)' : undefined }}
        >
          <TrashIcon />
        </button>
      </div>
    </div>
  );
}
