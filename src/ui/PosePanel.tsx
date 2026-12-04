import { useId, useState } from 'react';
import { clearAnimalPins, toggleAnimalPin, useAnimalPins } from '../character/AnimalFigure';
import type { AnimalSpecies, PinEffector } from '../doc/types';
import { characterIn, isAnimal } from '../doc/types';
import { getAnimalIkConfig } from '../rig/animalIk';
import { HUMAN_BONES, type HumanBone } from '../rig/humanBones';
import { ANIMAL_RIGS } from '../scene/animals';
import { useScene } from '../store/sceneStore';
import { togglePinEffector } from '../viewport/ikDrag';
import {
  applyAnimalPreset,
  copyCharacterPose,
  mirrorCharacterPose,
  pasteCharacterPose,
  resetAnimalPose,
  resetCharacterJoint,
  resetCharacterLimb,
  resetCharacterPose,
  toggleGroundContact,
  toggleJointLimits,
} from './actions';
import { ExpressionCard } from './ExpressionCard';
import { HandsPanel } from './HandsPanel';
import { CopyIcon, MirrorIcon, PasteIcon, PinIcon, ResetIcon } from './icons';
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

const PIN_EFFECTORS: readonly { effector: PinEffector; label: string }[] = [
  { effector: 'leftHand', label: 'Left Hand' },
  { effector: 'rightHand', label: 'Right Hand' },
  { effector: 'leftFoot', label: 'Left Foot' },
  { effector: 'rightFoot', label: 'Right Foot' },
];

const PIN_EFFECTOR_SET = new Set<string>(PIN_EFFECTORS.map((p) => p.effector));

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

function resetAnimalJoint(objectId: string, bone: string): void {
  useScene.getState().edit((d) => {
    const o = d.objects[objectId];
    if (o && o.kind === 'animal') {
      delete o.pose[bone];
    }
  });
}

/** Converts raw rig IDs into clean human English (e.g. "leftUpperArm" → "Left Upper Arm", "hips" → "Hips (Root)"). */
export function formatBoneLabel(bone: string, species?: AnimalSpecies | null): string {
  if (bone === 'hips') return 'Hips (Root)';
  if (species) {
    const manifestLabel = ANIMAL_RIGS[species]?.bones.find((b) => b.name === bone)?.label;
    if (manifestLabel) return manifestLabel;
  }
  return bone
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([a-zA-Z])(\d)/g, '$1 $2')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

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

/** Context-aware posing controls for the selected character or rigged animal. */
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

  const activeObj = useScene((s) => (targetId ? s.doc.objects[targetId] : undefined));
  const animal = activeObj && isAnimal(activeObj) ? activeObj : null;
  const animalSpecies = animal?.species ?? null;
  const animalBone =
    animal && selection && selection.objectId === animal.id ? selection.bone : null;
  const animalPins = useAnimalPins((s) => (targetId ? s.pins[targetId] : undefined));

  const limitsLabelId = useId();
  const floorLabelId = useId();

  if (!targetId || !activeObj) {
    return <p className="panel-empty">Select a figure or animal to pose.</p>;
  }

  const pinnedCount = PIN_EFFECTORS.filter(({ effector }) => pins?.[effector]?.pinned).length;
  const animalPresets = animalSpecies ? ANIMAL_RIGS[animalSpecies].presets : [];
  const animalPinEffectors = animalSpecies ? getAnimalIkConfig(animalSpecies).pinEffectors : [];
  const animalPinnedCount = animalPins ? Object.keys(animalPins).length : 0;

  const rigToggles = (
    <div style={{ display: 'grid', gap: 2 }}>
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
    </div>
  );

  // Animal posing view: no human Library/Hands sub-pills, pure species presets + paw pins + rig options.
  if (animal && animalSpecies) {
    const isAnimalPinEffector = Boolean(animalBone && animalPinEffectors.includes(animalBone));
    const animalBonePinned = Boolean(animalBone && animalPins?.[animalBone]);

    return (
      <div className="pose-controls" style={{ display: 'grid', gap: 'var(--space-2)' }}>
        <div className="studio-card rp-card" data-testid="section-animal-presets" style={CARD_STYLE}>
          <span style={CARD_TITLE_STYLE}>{ANIMAL_RIGS[animalSpecies].label} Presets</span>
          <div className="action-grid" role="group" aria-label="Animal pose presets">
            {animalPresets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className="action-btn"
                data-testid={`animal-preset-${preset.id}`}
                onClick={() => {
                  applyAnimalPreset(targetId, preset.pose, preset.label);
                  clearAnimalPins(targetId);
                }}
              >
                <span>{preset.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="studio-card rp-card" style={{ marginTop: 0, padding: '0 12px', gap: 0 }}>
          <Section
            title={animalSpecies === 'bird' ? 'Feet & Rig' : animalSpecies === 'horse' ? 'Hooves & Rig' : 'Paws & Rig'}
            badge={animalPinnedCount > 0 ? `${animalPinnedCount} pinned` : undefined}
            defaultOpen={true}
            testId="section-animal-pins"
          >
            <div className="pin-grid" role="group" aria-label="Pin paws and feet">
              {animalPinEffectors.map((effector) => {
                const pinned = Boolean(animalPins?.[effector]);
                return (
                  <button
                    key={effector}
                    type="button"
                    className="pin-btn"
                    data-testid={`animal-pin-btn-${effector}`}
                    aria-pressed={pinned}
                    onClick={() => toggleAnimalPin(targetId, effector)}
                  >
                    <PinIcon />
                    <span>{formatBoneLabel(effector, animalSpecies)}</span>
                  </button>
                );
              })}
            </div>

            <div className="action-grid" role="group" aria-label="Pin all or clear">
              <button
                type="button"
                className="action-btn"
                data-testid="animal-pin-all"
                disabled={animalPinnedCount >= animalPinEffectors.length}
                onClick={() => {
                  for (const effector of animalPinEffectors) {
                    if (!useAnimalPins.getState().pins[targetId]?.[effector]) {
                      toggleAnimalPin(targetId, effector);
                    }
                  }
                }}
              >
                <PinIcon />
                <span>
                  {animalSpecies === 'bird'
                    ? 'Pin Both Feet'
                    : animalSpecies === 'horse'
                      ? 'Pin All Hooves'
                      : 'Pin All Paws'}
                </span>
              </button>
              <button
                type="button"
                className="action-btn"
                data-testid="animal-clear-pins"
                disabled={animalPinnedCount === 0}
                onClick={() => clearAnimalPins(targetId)}
              >
                <ResetIcon />
                <span>Clear Pins</span>
              </button>
            </div>

            {rigToggles}

            <button
              type="button"
              className="action-btn"
              data-testid="action-reset-animal-pose"
              data-danger="true"
              style={{ justifyContent: 'center' }}
              onClick={() => {
                resetAnimalPose(targetId);
                clearAnimalPins(targetId);
              }}
            >
              <ResetIcon />
              <span>Reset Pose</span>
            </button>
          </Section>
        </div>

        {animalBone && (
          <div className="studio-card rp-card" data-testid="section-selected-joint" style={CARD_STYLE}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={CARD_TITLE_STYLE}>Selected Joint</span>
              <span className="outliner-badge" data-testid="selected-joint-label">
                {formatBoneLabel(animalBone, animalSpecies)}
              </span>
            </div>
            <div className="action-grid" role="group" aria-label="Selected animal joint actions">
              {isAnimalPinEffector && (
                <button
                  type="button"
                  className="action-btn"
                  data-testid="action-pin-selected-joint"
                  aria-pressed={animalBonePinned}
                  onClick={() => toggleAnimalPin(targetId, animalBone)}
                >
                  <PinIcon />
                  <span>{animalBonePinned ? 'Unpin Joint' : 'Pin Joint'}</span>
                </button>
              )}
              <button
                type="button"
                className="action-btn"
                data-testid="action-reset-joint"
                onClick={() => resetAnimalJoint(targetId, animalBone)}
              >
                <ResetIcon />
                <span>Reset Joint</span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Character posing view: Controls | Library | Hands
  const selectedPinEffector =
    charBone && PIN_EFFECTOR_SET.has(charBone) ? (charBone as PinEffector) : null;
  const selectedBonePinned = Boolean(selectedPinEffector && pins?.[selectedPinEffector]?.pinned);

  return (
    <div className="pose-controls" style={{ display: 'grid', gap: 'var(--space-2)' }}>
      <div className="rp-pills rp-subpills" role="tablist" aria-label="Pose section" style={{ margin: 0 }}>
        {SUB_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            className="rp-pill rp-subpill"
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
          <div className="studio-card rp-card" data-testid="section-pose-actions" style={CARD_STYLE}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={CARD_TITLE_STYLE}>Quick Actions</span>
              <button
                type="button"
                className="btn btn-quiet studio-head-btn"
                data-testid="pose-mode-hint-switch"
                onClick={() => setPoseMode(poseMode === 'ik' ? 'fk' : 'ik')}
                title="Switch posing mode (also on the left rail)"
              >
                {poseMode === 'ik' ? 'Drag IK' : 'Rotate FK'} · Switch
              </button>
            </div>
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
                <span>Reset Pose</span>
              </button>
            </div>
          </div>

          {activeObj.kind === 'character' && !activeObj.customAsset && <ExpressionCard objectId={targetId} />}

          <div className="studio-card rp-card" style={{ marginTop: 0, padding: '0 12px', gap: 0 }}>
            <Section
              title="Rig Options"
              defaultOpen={true}
              testId="section-rig-options"
              rightAction={
                pinnedCount > 0 ? (
                  <span className="outliner-badge" data-kind="animal" data-testid="rig-pins-badge">
                    {pinnedCount} pinned
                  </span>
                ) : undefined
              }
            >
              {rigToggles}

              <div className="pin-grid" role="group" aria-label="Pin hands and feet">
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
                style={{ width: '100%' }}
              >
                Clear Pins{pinnedCount > 0 ? ` (${pinnedCount})` : ''}
              </button>
            </Section>
          </div>

          {charBone && (
            <div className="studio-card rp-card" data-testid="section-selected-joint" style={CARD_STYLE}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span style={CARD_TITLE_STYLE}>Selected Joint</span>
                <span className="outliner-badge" data-testid="selected-joint-label">
                  {formatBoneLabel(charBone)}
                </span>
              </div>
              {selectedPinEffector && (
                <button
                  type="button"
                  className="action-btn"
                  data-testid="action-pin-selected-joint"
                  aria-pressed={selectedBonePinned}
                  onClick={() => togglePinEffector(targetId, selectedPinEffector)}
                >
                  <PinIcon />
                  <span>{selectedBonePinned ? 'Unpin Joint' : 'Pin Joint'}</span>
                </button>
              )}
              <div className="action-grid" role="group" aria-label="Selected joint actions">
                <button
                  type="button"
                  className="action-btn"
                  data-testid="action-reset-joint"
                  onClick={() => selection && resetCharacterJoint(selection.objectId, charBone)}
                >
                  <ResetIcon />
                  <span>Reset Joint</span>
                </button>
                <button
                  type="button"
                  className="action-btn"
                  data-testid="action-reset-limb"
                  onClick={() => selection && resetCharacterLimb(selection.objectId, charBone)}
                >
                  <ResetIcon />
                  <span>Reset Limb</span>
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
