import { useId, useState } from 'react';
import type { PinEffector } from '../doc/types';
import { characterIn } from '../doc/types';
import { HUMAN_BONES, type HumanBone } from '../rig/humanBones';
import { useScene } from '../store/sceneStore';
import { togglePinEffector } from '../viewport/ikDrag';
import {
  copyCharacterPose,
  mirrorCharacterPose,
  pasteCharacterPose,
  resetCharacterJoint,
  resetCharacterLimb,
  resetCharacterPose,
  toggleGroundContact,
  toggleJointLimits,
} from './actions';
import { HandsPanel } from './HandsPanel';
import { CopyIcon, FkIcon, IkIcon, MirrorIcon, PasteIcon, PinIcon, ResetIcon } from './icons';
import { LibraryPanel } from './LibraryPanel';
import { Section } from './Section';
import { useUi } from './uiStore';

type PoseSubTab = 'controls' | 'library' | 'hands';

const SUB_TABS: readonly { id: PoseSubTab; label: string; testId: string }[] = [
  { id: 'controls', label: 'Controls', testId: 'tab-pose-controls' },
  { id: 'library', label: 'Library', testId: 'tab-library' },
  { id: 'hands', label: 'Hands', testId: 'tab-hands' },
];

const HUMAN_BONE_SET = new Set<string>(HUMAN_BONES);

const PIN_EFFECTORS: { effector: PinEffector; label: string }[] = [
  { effector: 'leftHand', label: 'Left hand' },
  { effector: 'rightHand', label: 'Right hand' },
  { effector: 'leftFoot', label: 'Left foot' },
  { effector: 'rightFoot', label: 'Right foot' },
];

/** `poseSubTab` is added to the UI store by the shell; fall back to local state until it exists. */
type PoseSubTabSlice = {
  poseSubTab?: PoseSubTab;
  setPoseSubTab?: (sub: PoseSubTab) => void;
};

function usePoseSubTab(): [PoseSubTab, (sub: PoseSubTab) => void] {
  const stored = useUi((s) => (s as unknown as PoseSubTabSlice).poseSubTab);
  const storedSetter = useUi((s) => (s as unknown as PoseSubTabSlice).setPoseSubTab);
  const [local, setLocal] = useState<PoseSubTab>('controls');
  const current = stored ?? local;
  const set = (sub: PoseSubTab) => {
    if (storedSetter) storedSetter(sub);
    else setLocal(sub);
  };
  return [current, set];
}

function clearPins(targetId: string): void {
  useScene.getState().edit((d) => {
    const o = characterIn(d, targetId);
    if (o) o.pins = {};
  });
}

/** Posing controls shared by the landscape side panel and compact bottom sheet. */
export function PosePanel() {
  const targetId = useScene((s) => s.selection?.objectId ?? s.activeObjectId ?? s.doc.order[0]);
  const selection = useScene((s) => s.selection);
  const poseMode = useScene((s) => s.poseMode);
  const setPoseMode = useScene((s) => s.setPoseMode);
  const jointLimits = useScene((s) => s.doc.posing.jointLimits);
  const groundContact = useScene((s) => s.doc.posing.groundContact);
  const pins = useScene((s) => (targetId ? characterIn(s.doc, targetId)?.pins : undefined));
  const charBone = useScene((s) =>
    selection && characterIn(s.doc, selection.objectId) && HUMAN_BONE_SET.has(selection.bone)
      ? (selection.bone as HumanBone)
      : null,
  );
  const copiedPose = useUi((s) => s.copiedPose);
  const [subTab, setSubTab] = usePoseSubTab();

  const limitsLabelId = useId();
  const floorLabelId = useId();

  if (!targetId) {
    return <p className="panel-empty">No character in the scene.</p>;
  }

  const pinnedCount = PIN_EFFECTORS.filter(({ effector }) => pins?.[effector]?.pinned).length;

  return (
    <div className="pose-controls" style={{ display: 'grid', gap: 'var(--space-2)' }}>
      <div className="segmented segmented-3" role="tablist" aria-label="Pose section">
        {SUB_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            className="segment"
            aria-selected={subTab === tab.id}
            data-testid={tab.testId}
            onClick={() => setSubTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {subTab === 'library' && <LibraryPanel />}
      {subTab === 'hands' && <HandsPanel />}

      {subTab === 'controls' && (
        <>
          <div className="action-grid" role="group" aria-label="Drag or rotate mode">
            <button
              type="button"
              className="action-btn"
              data-testid="panel-mode-ik"
              aria-pressed={poseMode === 'ik'}
              onClick={() => setPoseMode('ik')}
            >
              <IkIcon />
              <span>Drag IK</span>
            </button>
            <button
              type="button"
              className="action-btn"
              data-testid="panel-mode-fk"
              aria-pressed={poseMode === 'fk'}
              onClick={() => setPoseMode('fk')}
            >
              <FkIcon />
              <span>Rotate FK</span>
            </button>
          </div>

          <Section title="Quick Actions" defaultOpen={true}>
            <div className="action-grid" role="group" aria-label="Pose actions">
              <button
                type="button"
                className="action-btn"
                data-testid="action-mirror-pose"
                onClick={() => mirrorCharacterPose(targetId)}
              >
                <MirrorIcon />
                <span>Mirror</span>
              </button>
              <button
                type="button"
                className="action-btn"
                data-testid="action-copy-pose"
                onClick={() => copyCharacterPose(targetId)}
              >
                <CopyIcon />
                <span>Copy</span>
              </button>
              <button
                type="button"
                className="action-btn"
                data-testid="action-paste-pose"
                disabled={!copiedPose}
                onClick={() => pasteCharacterPose(targetId)}
              >
                <PasteIcon />
                <span>Paste</span>
              </button>
              <button
                type="button"
                className="action-btn"
                data-testid="action-reset-pose"
                data-danger="true"
                onClick={() => resetCharacterPose(targetId)}
              >
                <ResetIcon />
                <span>Reset</span>
              </button>
            </div>
          </Section>

          <Section
            title="Rig Options"
            badge={pinnedCount > 0 ? `${pinnedCount} pinned` : undefined}
            defaultOpen={false}
            testId="section-rig-options"
          >
            <label className="toggle-row" htmlFor={limitsLabelId}>
              <span className="toggle-row-label">
                Joint limits
                <span className="toggle-row-hint">Keep bends within natural range</span>
              </span>
              <button
                id={limitsLabelId}
                type="button"
                role="switch"
                className="toggle-switch"
                aria-checked={jointLimits}
                aria-label="Joint limits"
                data-testid="toggle-joint-limits"
                onClick={toggleJointLimits}
              />
            </label>
            <label className="toggle-row" htmlFor={floorLabelId}>
              <span className="toggle-row-label">
                Floor contact
                <span className="toggle-row-hint">Keep feet from sinking below floor</span>
              </span>
              <button
                id={floorLabelId}
                type="button"
                role="switch"
                className="toggle-switch"
                aria-checked={groundContact}
                aria-label="Floor contact"
                data-testid="toggle-ground-contact"
                onClick={toggleGroundContact}
              />
            </label>
            <div className="pin-grid" role="group" aria-label="Pin limbs">
              {PIN_EFFECTORS.map(({ effector, label }) => {
                const pinned = Boolean(pins?.[effector]?.pinned);
                return (
                  <button
                    key={effector}
                    type="button"
                    className="pin-btn"
                    data-testid={`pin-btn-${effector}`}
                    aria-pressed={pinned}
                    onClick={() => togglePinEffector(targetId, effector)}
                  >
                    <PinIcon />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              className="btn btn-quiet"
              data-testid="action-clear-pins"
              disabled={pinnedCount === 0}
              onClick={() => clearPins(targetId)}
              style={{ width: '100%', marginTop: 'var(--space-2)' }}
            >
              Clear pins
            </button>
          </Section>

          {charBone && (
            <Section
              title="Selected Joint"
              badge={charBone}
              defaultOpen={true}
              testId="section-selected-joint"
            >
              <div className="action-grid" role="group" aria-label="Selected joint actions">
                <button
                  type="button"
                  className="action-btn"
                  data-testid="action-reset-limb"
                  onClick={() => selection && resetCharacterLimb(selection.objectId, charBone)}
                >
                  <ResetIcon />
                  <span>Reset limb</span>
                </button>
                <button
                  type="button"
                  className="action-btn"
                  data-testid="action-reset-joint"
                  onClick={() => selection && resetCharacterJoint(selection.objectId, charBone)}
                >
                  <ResetIcon />
                  <span>Reset joint</span>
                </button>
              </div>
            </Section>
          )}
        </>
      )}
    </div>
  );
}
