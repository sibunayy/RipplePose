import { useId } from 'react';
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
import { CopyIcon, FkIcon, IkIcon, MirrorIcon, PasteIcon, PinIcon, ResetIcon } from './icons';
import { useUi } from './uiStore';

const HUMAN_BONE_SET = new Set<string>(HUMAN_BONES);

const PIN_EFFECTORS: { effector: PinEffector; label: string }[] = [
  { effector: 'leftHand', label: 'Left hand' },
  { effector: 'rightHand', label: 'Right hand' },
  { effector: 'leftFoot', label: 'Left foot' },
  { effector: 'rightFoot', label: 'Right foot' },
];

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

  const limitsLabelId = useId();
  const floorLabelId = useId();

  if (!targetId) {
    return <p className="panel-empty">No character in the scene.</p>;
  }

  return (
    <div className="pose-controls">
      <section className="control-section" aria-label="Posing mode">
        <div className="action-grid" role="group" aria-label="Drag or rotate mode">
          <button
            type="button"
            className="action-btn"
            data-testid="panel-mode-ik"
            aria-pressed={poseMode === 'ik'}
            onClick={() => setPoseMode('ik')}
          >
            <IkIcon />
            <span>IK (Drag limbs)</span>
          </button>
          <button
            type="button"
            className="action-btn"
            data-testid="panel-mode-fk"
            aria-pressed={poseMode === 'fk'}
            onClick={() => setPoseMode('fk')}
          >
            <FkIcon />
            <span>FK (Rotate rings)</span>
          </button>
        </div>
      </section>

      <section className="control-section" aria-label="Constraints">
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
      </section>

      <section className="control-section" aria-label="Pins">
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
      </section>

      <section className="control-section" aria-label="Pose actions">
        <div className="action-grid">
          <button
            type="button"
            className="action-btn"
            data-testid="action-mirror-pose"
            onClick={() => mirrorCharacterPose(targetId)}
          >
            <MirrorIcon />
            <span>Mirror L↔R</span>
          </button>
          <button
            type="button"
            className="action-btn"
            data-testid="action-copy-pose"
            onClick={() => copyCharacterPose(targetId)}
          >
            <CopyIcon />
            <span>Copy pose</span>
          </button>
          <button
            type="button"
            className="action-btn"
            data-testid="action-paste-pose"
            disabled={!copiedPose}
            onClick={() => pasteCharacterPose(targetId)}
          >
            <PasteIcon />
            <span>Paste pose</span>
          </button>
          <button
            type="button"
            className="action-btn"
            data-testid="action-reset-limb"
            disabled={!charBone}
            onClick={() => selection && charBone && resetCharacterLimb(selection.objectId, charBone)}
          >
            <ResetIcon />
            <span>Reset limb</span>
          </button>
          <button
            type="button"
            className="action-btn"
            data-testid="action-reset-joint"
            disabled={!charBone}
            onClick={() => selection && charBone && resetCharacterJoint(selection.objectId, charBone)}
          >
            <ResetIcon />
            <span>Reset joint</span>
          </button>
          <button
            type="button"
            className="action-btn"
            data-testid="action-reset-pose"
            data-danger="true"
            onClick={() => resetCharacterPose(targetId)}
          >
            <ResetIcon />
            <span>Reset pose</span>
          </button>
        </div>
      </section>
    </div>
  );
}
