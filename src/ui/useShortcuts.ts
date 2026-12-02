import { useEffect } from 'react';
import type { PinEffector } from '../doc/types';
import { markOnboardingSeen } from '../platform/onboarding';
import { useScene } from '../store/sceneStore';
import { togglePinEffector } from '../viewport/ikDrag';
import {
  addCharacterToScene,
  copyCharacterPose,
  frameAll,
  frameCharacter,
  mirrorCharacterPose,
  pasteCharacterPose,
  redo,
  setCameraModeAction,
  setCameraProjectionAction,
  toggleDragToLightAction,
  undo,
} from './actions';
import {
  cancelAutoRigAction,
  cancelImportDialogAction,
  cancelWeightPaintAction,
  weightPaintRedoAction,
  weightPaintUndoAction,
} from './importActions';
import { useUi } from './uiStore';

const NON_TEXT_INPUTS = new Set(['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color']);
const NAV_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

function isPinEffector(bone: string): bone is PinEffector {
  return bone === 'leftHand' || bone === 'rightHand' || bone === 'leftFoot' || bone === 'rightFoot';
}

/** True when the key belongs to the focused control rather than to the app. */
function ownedByControl(e: KeyboardEvent): boolean {
  const t = e.target;
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return true;
  if (t instanceof HTMLInputElement) {
    if (!NON_TEXT_INPUTS.has(t.type)) return true;
    // Sliders keep their arrows (and Delete, which resets them).
    if (t.type === 'range' && (NAV_KEYS.has(e.key) || e.key === 'Delete' || e.key === 'Backspace')) return true;
  }
  return false;
}

function hasTextSelection(): boolean {
  const sel = window.getSelection();
  return Boolean(sel && sel.toString().length > 0);
}

/**
 * The one app-wide keyboard listener:
 * Ctrl/⌘+Z undo, Ctrl/⌘+Shift+Z or Ctrl+Y redo, Ctrl/⌘+(Shift+)C/V copy/paste pose,
 * F frame, I toggle IK/FK, K IK, R FK, M mirror, P pin selected limb, Esc deselect/exit.
 */
export function useShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || ownedByControl(e)) return;
      const key = e.key.toLowerCase();
      const cmd = e.ctrlKey || e.metaKey;
      const s = useScene.getState();
      if (cmd && !e.altKey) {
        if (key === 'z') {
          e.preventDefault();
          if (useUi.getState().canvasTool === 'weight-paint') {
            if (e.shiftKey) weightPaintRedoAction();
            else weightPaintUndoAction();
          } else {
            if (e.shiftKey) redo();
            else undo();
          }
        } else if (key === 'y' && e.ctrlKey && !e.shiftKey) {
          e.preventDefault();
          if (useUi.getState().canvasTool === 'weight-paint') {
            weightPaintRedoAction();
          } else {
            redo();
          }
        } else if (key === 'c' && (e.shiftKey || !hasTextSelection())) {
          e.preventDefault();
          copyCharacterPose();
        } else if (key === 'v' && (e.shiftKey || !hasTextSelection())) {
          e.preventDefault();
          pasteCharacterPose();
        } else if (key === 'e' && !e.shiftKey) {
          e.preventDefault();
          const ui = useUi.getState();
          ui.setExportModalOpen(!ui.exportModalOpen);
        }
        return;
      }
      if (e.altKey || e.metaKey || e.ctrlKey) return;
      switch (key) {
        case 'f':
          if (e.shiftKey ? frameAll() : frameCharacter()) e.preventDefault();
          break;
        case 'n':
          // Shift+N adds a figure; plain N is reserved for later tools.
          if (e.shiftKey) {
            e.preventDefault();
            void addCharacterToScene();
          }
          break;
        case 'i':
          e.preventDefault();
          s.setPoseMode(s.poseMode === 'ik' ? 'fk' : 'ik');
          break;
        case 'k':
          e.preventDefault();
          s.setPoseMode('ik');
          break;
        case 'r':
          e.preventDefault();
          s.setPoseMode('fk');
          break;
        case 'm':
          e.preventDefault();
          mirrorCharacterPose();
          break;
        case 'l':
          e.preventDefault();
          toggleDragToLightAction();
          break;
        case 'o':
          e.preventDefault();
          setCameraProjectionAction(
            s.doc.camera.projection === 'perspective' ? 'orthographic' : 'perspective',
          );
          break;
        case 'c':
          e.preventDefault();
          setCameraModeAction(useUi.getState().cameraMode === 'shot' ? 'free' : 'shot');
          break;
        case 'p':
          if (s.selection && isPinEffector(s.selection.bone)) {
            e.preventDefault();
            togglePinEffector(s.selection.objectId, s.selection.bone);
          }
          break;
        case '?': {
          e.preventDefault();
          const ui = useUi.getState();
          ui.setHelpModalOpen(!ui.helpModalOpen);
          break;
        }
        case 'escape': {
          const ui = useUi.getState();
          if (ui.importDraft) {
            cancelImportDialogAction();
            return;
          }
          if (ui.canvasTool === 'autorig-markers') {
            cancelAutoRigAction();
            return;
          }
          if (ui.canvasTool === 'weight-paint') {
            cancelWeightPaintAction();
            return;
          }
          if (ui.exportModalOpen && !ui.exportJob) {
            ui.setExportModalOpen(false);
            return;
          }
          if (ui.projectsModalOpen) {
            ui.setProjectsModalOpen(false);
            return;
          }
          if (ui.settingsModalOpen) {
            ui.setSettingsModalOpen(false);
            return;
          }
          if (ui.helpModalOpen) {
            ui.setHelpModalOpen(false);
            return;
          }
          if (ui.welcomeModalOpen) {
            markOnboardingSeen();
            ui.setWelcomeModalOpen(false);
            return;
          }
          if (ui.canvasTool !== 'pose') {
            ui.setCanvasTool('pose');
            return;
          }
          if (ui.attachingPropId) {
            ui.setAttachingPropId(null);
            return;
          }
          if (ui.menu) ui.closeMenu();
          else if (s.selection) s.select(null);
          else if (ui.focusMode) ui.setFocusMode(false);
          break;
        }
        default:
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
