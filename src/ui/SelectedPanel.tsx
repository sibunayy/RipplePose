import { useState } from 'react';
import { isEffectivelyLocked } from '../doc/objectOps';
import { PROP_VARIANT_COLORS } from '../scene/material';
import { useScene } from '../store/sceneStore';
import {
  attachPropAction,
  beginAttachProp,
  detachPropAction,
  frameCharacter,
  jointLabel,
  setPropVariant,
  ungroupSelectedObject,
} from './actions';
import { BodyPanel } from './BodyPanel';
import {
  AttachIcon,
  CubeIcon,
  DetachIcon,
  GroupIcon,
  IconFrameSubject,
  PawIcon,
  PoseIcon,
  UngroupIcon,
  WeightBrushIcon,
} from './icons';
import { enterWeightPaintAction } from './importActions';
import { PosePanel } from './PosePanel';
import { SelectedObjectHeader } from './SelectedObjectHeader';
import { TransformCard } from './TransformCard';
import { PORTRAIT_MAX_WIDTH, useUi } from './uiStore';

type SelectedSubTab = 'pose' | 'shape' | 'style' | 'move';

type SelectedSubTabSlice = {
  selectedSubTab?: SelectedSubTab;
  setSelectedSubTab?: (sub: SelectedSubTab) => void;
};

function useSelectedSubTab(): [SelectedSubTab, (sub: SelectedSubTab) => void] {
  const stored = useUi((s) => (s as unknown as SelectedSubTabSlice).selectedSubTab);
  const storedSetter = useUi((s) => (s as unknown as SelectedSubTabSlice).setSelectedSubTab);
  const [local, setLocal] = useState<SelectedSubTab>('pose');
  const current = stored ?? local;
  const set = (sub: SelectedSubTab) => {
    if (storedSetter) storedSetter(sub);
    else setLocal(sub);
  };
  return [current, set];
}

const CHARACTER_TABS: readonly { id: SelectedSubTab; label: string; testId: string }[] = [
  { id: 'pose', label: 'Pose', testId: 'tab-pose' },
  { id: 'shape', label: 'Shape', testId: 'tab-body' },
  { id: 'style', label: 'Style', testId: 'tab-style' },
  { id: 'move', label: 'Move', testId: 'tab-move' },
];

const ANIMAL_TABS: readonly { id: 'pose' | 'move'; label: string; testId: string }[] = [
  { id: 'pose', label: 'Pose', testId: 'tab-pose' },
  { id: 'move', label: 'Move', testId: 'tab-move' },
];

/** Context-first Selected inspector: shows only the controls relevant to the active object. */
export function SelectedPanel() {
  const doc = useScene((s) => s.doc);
  const selection = useScene((s) => s.selection);
  const activeObjectId = useScene((s) => s.activeObjectId);
  const attachingPropId = useUi((s) => s.attachingPropId);
  const setAttachingPropId = useUi((s) => s.setAttachingPropId);
  const [subTab, setSubTab] = useSelectedSubTab();

  const targetId = selection?.objectId ?? activeObjectId ?? doc.order[0] ?? null;
  const activeObj = targetId ? doc.objects[targetId] : undefined;
  const isLocked = activeObj ? isEffectivelyLocked(doc, activeObj.id) : false;

  const firstCharId = doc.order.find((oid) => doc.objects[oid]?.kind === 'character') ?? null;

  const startAttach = (propId: string) => {
    beginAttachProp(propId);
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.(`(max-width: ${PORTRAIT_MAX_WIDTH}px), (orientation: portrait)`).matches
    ) {
      useUi.getState().setInspectorOpen(false);
    }
  };

  return (
    <div
      className="selected-panel"
      data-testid="selected-panel"
      style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 'var(--space-2)' }}
    >
      <SelectedObjectHeader objectId={targetId ?? undefined} />

      {activeObj?.kind === 'character' && (() => {
        const charTabs = activeObj.customAsset
          ? CHARACTER_TABS.filter((t) => t.id !== 'style')
          : CHARACTER_TABS;
        const effectiveSubTab: SelectedSubTab =
          activeObj.customAsset && subTab === 'style' ? 'pose' : subTab;
        return (
          <>
            <div className="rp-pills rp-subpills" role="tablist" aria-label="Figure sections" style={{ margin: 0 }}>
              {charTabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  className="rp-pill rp-subpill"
                  aria-selected={effectiveSubTab === t.id}
                  data-testid={t.testId}
                  onClick={() => setSubTab(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {effectiveSubTab === 'pose' && <PosePanel />}
            {effectiveSubTab === 'shape' && <BodyPanel mode="shape" />}
            {effectiveSubTab === 'style' && <BodyPanel mode="style" />}
            {effectiveSubTab === 'move' && (
              <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
                <TransformCard objectId={activeObj.id} />

                <div
                  className="studio-card rp-card"
                  style={{ marginTop: 0, gap: 'var(--space-2)' }}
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
                    Quick Actions
                  </span>
                  <div className="action-grid" role="group" aria-label="Figure quick actions">
                    <button
                      type="button"
                      className="action-btn"
                      data-testid="action-frame-subject"
                      onClick={() => frameCharacter()}
                    >
                      <IconFrameSubject />
                      <span>Frame Subject</span>
                    </button>
                  </div>

                  {activeObj.customAsset && (
                    <button
                      type="button"
                      className="btn btn-accent studio-cta"
                      data-testid="btn-edit-weights"
                      onClick={() => enterWeightPaintAction(activeObj.id)}
                    >
                      <WeightBrushIcon />
                      <span>Edit Skin Weights</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </>
        );
      })()}

      {activeObj?.kind === 'prop' && (
        <div style={{ display: 'grid', gap: 'var(--space-2)' }} data-testid="selected-object-card">
          <div
            className="studio-card rp-card"
            data-testid="prop-attachment-card"
            style={{ marginTop: 0, gap: 'var(--space-2)' }}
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
              Hand Attachment
            </span>

            {activeObj.prop === 'custom' && (
              <p className="panel-hint" style={{ margin: 0 }} data-testid="custom-prop-label">
                {activeObj.customAsset?.originalFilename ?? 'Custom prop'}
              </p>
            )}

            {activeObj.attachment ? (
              <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
                <p className="panel-hint" style={{ margin: 0, color: 'var(--text)' }} data-testid="prop-attached-status">
                  Attached: {doc.objects[activeObj.attachment.objectId]?.name ?? 'Figure'} ·{' '}
                  {jointLabel(activeObj.attachment.bone)}
                </p>
                <div className="action-grid">
                  <button
                    type="button"
                    className="action-btn"
                    data-testid="prop-move-hand-btn"
                    aria-pressed={attachingPropId === activeObj.id}
                    disabled={isLocked}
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
                    disabled={isLocked}
                    onClick={() => detachPropAction(activeObj.id)}
                  >
                    <DetachIcon />
                    <span>Detach</span>
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
                <button
                  type="button"
                  className={`btn studio-cta${attachingPropId === activeObj.id ? ' btn-accent' : ''}`}
                  data-testid="prop-attach-btn"
                  aria-pressed={attachingPropId === activeObj.id}
                  disabled={isLocked}
                  onClick={() => {
                    if (attachingPropId === activeObj.id) setAttachingPropId(null);
                    else startAttach(activeObj.id);
                  }}
                >
                  <AttachIcon />
                  <span>{attachingPropId === activeObj.id ? 'Tap a hand…' : 'Attach to Hand'}</span>
                </button>
                <div className="action-grid" role="group" aria-label="Quick snap to hand">
                  <button
                    type="button"
                    className="action-btn"
                    data-testid="prop-snap-right-btn"
                    disabled={isLocked || !firstCharId}
                    onClick={() => {
                      if (firstCharId) attachPropAction(activeObj.id, firstCharId, 'rightHand');
                    }}
                  >
                    <AttachIcon />
                    <span>Snap Right</span>
                  </button>
                  <button
                    type="button"
                    className="action-btn"
                    data-testid="prop-snap-left-btn"
                    disabled={isLocked || !firstCharId}
                    onClick={() => {
                      if (firstCharId) attachPropAction(activeObj.id, firstCharId, 'leftHand');
                    }}
                  >
                    <AttachIcon />
                    <span>Snap Left</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <div
            className="studio-card rp-card"
            data-testid="prop-shade-card"
            style={{ marginTop: 0, gap: 'var(--space-2)' }}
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
              Clay Shade
            </span>
            <div
              style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-1)' }}
              role="radiogroup"
              aria-label="Clay shade"
            >
              {PROP_VARIANT_COLORS.map((hex, idx) => {
                const selected = activeObj.variant === idx;
                return (
                  <button
                    key={hex}
                    type="button"
                    role="radio"
                    className="outliner-icon-btn"
                    aria-label={`Clay shade ${idx + 1}`}
                    aria-checked={selected}
                    data-testid={`prop-shade-${idx}`}
                    disabled={isLocked}
                    onClick={() => setPropVariant(activeObj.id, idx)}
                  >
                    <span
                      aria-hidden="true"
                      style={{
                        width: 26,
                        height: 26,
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

          <TransformCard objectId={activeObj.id} />
        </div>
      )}

      {activeObj?.kind === 'animal' && (
        <>
          <div className="rp-pills rp-subpills" role="tablist" aria-label="Animal sections" style={{ margin: 0 }}>
            {ANIMAL_TABS.map((t) => {
              const activeAnimalTab = subTab === 'move' ? 'move' : 'pose';
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  className="rp-pill rp-subpill"
                  aria-selected={activeAnimalTab === t.id}
                  data-testid={t.testId}
                  onClick={() => setSubTab(t.id)}
                >
                  {t.label}
                </button>
              );
            })}
          </div>

          {subTab === 'move' ? <TransformCard objectId={activeObj.id} /> : <PosePanel />}
        </>
      )}

      {activeObj?.kind === 'group' && (
        <div style={{ display: 'grid', gap: 'var(--space-2)' }} data-testid="selected-object-card">
          <div
            className="studio-card rp-card"
            data-testid="group-members-card"
            style={{ marginTop: 0, gap: 'var(--space-2)' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-2)' }}>
              <span
                style={{
                  fontSize: 'var(--fs-xs)',
                  fontWeight: 600,
                  letterSpacing: '0.06em',
                  textTransform: 'uppercase',
                  color: 'var(--text-muted)',
                }}
              >
                Group Members
              </span>
              <button
                type="button"
                className="btn btn-quiet studio-head-btn"
                data-testid="selected-ungroup-btn"
                onClick={() => ungroupSelectedObject(activeObj.id)}
              >
                <UngroupIcon />
                <span>Ungroup</span>
              </button>
            </div>
            <ul className="outliner-list" role="list">
              {doc.order
                .map((id) => doc.objects[id])
                .filter((o): o is NonNullable<typeof o> => Boolean(o && o.parentId === activeObj.id))
                .map((member) => (
                  <li key={member.id} className="outliner-row" style={{ paddingLeft: 4 }}>
                    <button
                      type="button"
                      className="outliner-select-btn"
                      onClick={() => {
                        const s = useScene.getState();
                        s.select(null);
                        s.setActiveObject(member.id);
                      }}
                    >
                      {member.kind === 'character' ? (
                        <PoseIcon />
                      ) : member.kind === 'prop' ? (
                        <CubeIcon />
                      ) : member.kind === 'animal' ? (
                        <PawIcon />
                      ) : (
                        <GroupIcon />
                      )}
                      <span className="outliner-name">{member.name}</span>
                    </button>
                  </li>
                ))}
            </ul>
          </div>

          <TransformCard objectId={activeObj.id} />
        </div>
      )}
    </div>
  );
}
