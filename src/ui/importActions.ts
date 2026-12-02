import {
  MAX_CHARACTERS,
  addCustomCharacter,
  addCustomProp,
  countCharacters,
} from '../doc/objectOps';
import type { AutoRigMarkerId, ImportedModelFormat } from '../doc/types';
import { analyzeLoadedModel } from '../import/analyzeImport';
import { loadModelFromBytes } from '../import/modelLoader';
import { disposeObject3D, normalizeImportedModel } from '../import/normalizeModel';
import { detectModelFormat, type ImportAnalysis } from '../import/types';
import { getCharacterRig, bumpSkeletonVersion } from '../character/Mannequin';
import { loadAssetBlob, saveAssetBlob } from '../persist/assetStore';
import { isMobileUA } from '../platform/quality';
import {
  AUTO_RIG_MARKER_META,
  AUTO_RIG_MIRRORED_STEPS,
  AUTO_RIG_STEPS,
  estimateDefaultAutoRigMarkers,
} from '../rig/autoRig';
import type { HumanBone } from '../rig/humanBones';
import type { WeightBrushMode } from '../rig/weightBrush';
import {
  WeightPaintSession,
  getActiveWeightPaintSession,
  setActiveWeightPaintSession,
} from '../rig/weightPaintSession';
import { useScene } from '../store/sceneStore';
import { notify } from './notify';
import { useUi } from './uiStore';

const MODEL_EXT_RE = /\.(glb|gltf|vrm|fbx|obj)$/i;

function detectIsMobile(): boolean {
  if (typeof navigator === 'undefined') return false;
  return isMobileUA(navigator.userAgent, navigator.maxTouchPoints ?? 0);
}

/**
 * Turns a raw model filename into a clean, readable scene object name
 * (max 40 chars, fallback "Custom Model").
 */
export function cleanModelName(filename: string): string {
  const withoutExt = filename.trim().replace(MODEL_EXT_RE, '');
  const spaced = withoutExt.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  const clipped = spaced.slice(0, 40).trim();
  return clipped.length > 0 ? clipped : 'Custom Model';
}

function syncWeightPaintUiFromSession(session: WeightPaintSession): void {
  const snap = session.getSnapshot();
  useUi.getState().setWeightPaintUi({
    objectId: snap.objectId,
    activeBone: snap.activeBone,
    availableBones: snap.availableBones,
    mode: snap.mode,
    radius: snap.radius,
    strength: snap.strength,
    mirrorX: snap.mirrorX,
    fingerPaint: snap.fingerPaint,
    testBendDeg: snap.testBendDeg,
    canUndo: snap.canUndo,
    canRedo: snap.canRedo,
  });
}

async function analyzeAndStoreBytes(
  filename: string,
  bytes: Uint8Array,
): Promise<
  | { ok: true; analysis: ImportAnalysis; assetId: string; defaultName: string }
  | { ok: false; reason: string }
> {
  const format = detectModelFormat(filename);
  if (!format) {
    const reason = 'Supported 3D formats: GLB, glTF, VRM, FBX, and OBJ';
    notify(reason);
    return { ok: false, reason };
  }

  let analysis: ImportAnalysis;
  let loaded: Awaited<ReturnType<typeof loadModelFromBytes>> | null = null;
  try {
    loaded = await loadModelFromBytes(bytes, format, filename);
    const res = analyzeLoadedModel(loaded, {
      filename,
      fileSizeBytes: bytes.byteLength,
      isMobile: detectIsMobile(),
    });
    analysis = res.analysis;
  } catch (err) {
    const reason =
      err instanceof Error && err.message
        ? err.message
        : 'Could not read this 3D model file';
    notify(reason);
    return { ok: false, reason };
  } finally {
    if (loaded) {
      disposeObject3D(loaded.root);
    }
  }

  const meta = await saveAssetBlob({ bytes, format, filename });
  const defaultName = cleanModelName(filename);
  return { ok: true, analysis, assetId: meta.assetId, defaultName };
}

/**
 * Loads, analyzes, and stores an imported 3D model file.
 * - Already-rigged human models (without heavy warnings) enter straight as posable Characters.
 * - Static models or models with heavy warnings open the 1-tap Import dialog.
 */
export async function importModelBytesAction(
  filename: string,
  bytes: Uint8Array,
): Promise<{ ok: boolean; analysis?: ImportAnalysis; reason?: string }> {
  const prepared = await analyzeAndStoreBytes(filename, bytes);
  if (!prepared.ok) {
    return { ok: false, reason: prepared.reason };
  }

  const { analysis, assetId, defaultName } = prepared;

  if (analysis.detection === 'rigged-humanoid' && !analysis.heavyWarning) {
    const scene = useScene.getState();
    if (countCharacters(scene.doc) >= MAX_CHARACTERS) {
      useUi.getState().setImportDraft({ analysis, assetId, rawBytes: bytes, defaultName });
      notify(`A scene holds up to ${MAX_CHARACTERS} characters — add as a prop instead?`);
      return { ok: true, analysis };
    }

    let createdId: string | null = null;
    scene.edit((d) => {
      createdId = addCustomCharacter(d, {
        name: defaultName,
        customAsset: {
          assetId,
          format: analysis.format,
          originalFilename: analysis.filename,
          rigSource: analysis.rigSource ?? 'generic',
        },
      });
    });

    if (createdId) {
      useScene.getState().setActiveObject(createdId);
      notify(`Added ${defaultName} as a posable character`);
      return { ok: true, analysis };
    }
  }

  useUi.getState().setImportDraft({
    analysis,
    assetId,
    rawBytes: bytes,
    defaultName,
  });
  return { ok: true, analysis };
}

/**
 * Opens the Import Choice dialog for raw model bytes, optionally forcing the dialog
 * even for lightweight rigged humanoids (so the user can choose Prop vs Character).
 */
export async function openImportDialogForBytes(
  filename: string,
  bytes: Uint8Array,
  forceDialog = true,
): Promise<{ ok: boolean; analysis?: ImportAnalysis; reason?: string }> {
  if (!forceDialog) {
    return importModelBytesAction(filename, bytes);
  }
  const prepared = await analyzeAndStoreBytes(filename, bytes);
  if (!prepared.ok) {
    return { ok: false, reason: prepared.reason };
  }
  useUi.getState().setImportDraft({
    analysis: prepared.analysis,
    assetId: prepared.assetId,
    rawBytes: bytes,
    defaultName: prepared.defaultName,
  });
  return { ok: true, analysis: prepared.analysis };
}

/** Imports a browser `File` picked from the file sheet or dropped onto the canvas. */
export async function importModelFileAction(file: File): Promise<boolean> {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const res = await importModelBytesAction(file.name, bytes);
    return res.ok;
  } catch {
    notify('Could not read the selected file');
    return false;
  }
}

export async function confirmImportAsCharacterAction(): Promise<string | null> {
  const draft = useUi.getState().importDraft;
  if (!draft) return null;

  const scene = useScene.getState();
  if (countCharacters(scene.doc) >= MAX_CHARACTERS) {
    notify(`A scene holds up to ${MAX_CHARACTERS} characters`);
    return null;
  }

  let createdId: string | null = null;
  scene.edit((d) => {
    createdId = addCustomCharacter(d, {
      name: draft.defaultName,
      customAsset: {
        assetId: draft.assetId,
        format: draft.analysis.format,
        originalFilename: draft.analysis.filename,
        rigSource: draft.analysis.rigSource ?? 'generic',
      },
    });
  });

  if (!createdId) return null;

  useUi.getState().setImportDraft(null);
  useScene.getState().setActiveObject(createdId);
  notify(`Added ${draft.defaultName} as a posable character`);
  return createdId;
}

export async function confirmImportAsPropAction(): Promise<string | null> {
  const draft = useUi.getState().importDraft;
  if (!draft) return null;

  let createdId: string | null = null;
  useScene.getState().edit((d) => {
    createdId = addCustomProp(d, {
      name: draft.defaultName,
      customAsset: {
        assetId: draft.assetId,
        format: draft.analysis.format,
        originalFilename: draft.analysis.filename,
      },
    });
  });

  if (!createdId) return null;

  useUi.getState().setImportDraft(null);
  useScene.getState().setActiveObject(createdId);
  notify(`Added ${draft.defaultName} as a prop`);
  return createdId;
}

export function cancelImportDialogAction(): void {
  useUi.getState().setImportDraft(null);
}

export async function startAutoRigFromDraftAction(): Promise<boolean> {
  const draft = useUi.getState().importDraft;
  if (!draft) return false;

  if (countCharacters(useScene.getState().doc) >= MAX_CHARACTERS) {
    notify(`A scene holds up to ${MAX_CHARACTERS} characters`);
    return false;
  }

  let loaded: Awaited<ReturnType<typeof loadModelFromBytes>> | null = null;
  try {
    loaded = await loadModelFromBytes(
      draft.rawBytes,
      draft.analysis.format,
      draft.analysis.filename,
    );
    const normalized = normalizeImportedModel(loaded.root, { asCharacter: true });
    const markers = estimateDefaultAutoRigMarkers(normalized.wrapper);

    useUi.getState().setImportDraft(null);
    useUi.getState().setAutoRigUi({
      assetId: draft.assetId,
      format: draft.analysis.format,
      originalFilename: draft.analysis.filename,
      stepIndex: 0,
      activeMarker: AUTO_RIG_MIRRORED_STEPS[0]!,
      mirrorX: true,
      markers,
      placed: {},
      building: false,
    });
    useUi.getState().setCanvasTool('autorig-markers');
    return true;
  } catch (err) {
    const reason =
      err instanceof Error && err.message
        ? err.message
        : 'Could not prepare this model for auto-rigging';
    notify(reason);
    return false;
  } finally {
    if (loaded) {
      disposeObject3D(loaded.root);
    }
  }
}

export function selectAutoRigStepAction(markerId: AutoRigMarkerId): void {
  const ui = useUi.getState().autoRigUi;
  if (!ui) return;
  const steps = ui.mirrorX ? AUTO_RIG_MIRRORED_STEPS : AUTO_RIG_STEPS;
  const idx = steps.indexOf(markerId);
  useUi.getState().updateAutoRigUi({
    activeMarker: markerId,
    stepIndex: idx >= 0 ? idx : ui.stepIndex,
  });
}

export function toggleAutoRigMirrorAction(): void {
  const ui = useUi.getState().autoRigUi;
  if (!ui) return;
  const nextMirror = !ui.mirrorX;
  const steps = nextMirror ? AUTO_RIG_MIRRORED_STEPS : AUTO_RIG_STEPS;

  let nextActive = ui.activeMarker;
  if (nextMirror && nextActive.startsWith('right')) {
    nextActive = AUTO_RIG_MARKER_META[nextActive].mirror ?? nextActive;
  }
  const nextIdx = Math.max(0, steps.indexOf(nextActive));
  useUi.getState().updateAutoRigUi({
    mirrorX: nextMirror,
    activeMarker: steps[nextIdx] ?? steps[0]!,
    stepIndex: nextIdx,
  });
}

export async function resetAutoRigMarkersAction(): Promise<void> {
  const ui = useUi.getState().autoRigUi;
  if (!ui) return;

  const bytes = await loadAssetBlob(ui.assetId);
  if (!bytes) {
    notify('Could not reload the model to reset markers');
    return;
  }

  let loaded: Awaited<ReturnType<typeof loadModelFromBytes>> | null = null;
  try {
    loaded = await loadModelFromBytes(bytes, ui.format as ImportedModelFormat, ui.originalFilename);
    const normalized = normalizeImportedModel(loaded.root, { asCharacter: true });
    const markers = estimateDefaultAutoRigMarkers(normalized.wrapper);
    const steps = ui.mirrorX ? AUTO_RIG_MIRRORED_STEPS : AUTO_RIG_STEPS;
    useUi.getState().updateAutoRigUi({
      markers,
      placed: {},
      stepIndex: 0,
      activeMarker: steps[0]!,
    });
    notify('Markers reset to auto-estimate');
  } catch {
    notify('Could not reset markers');
  } finally {
    if (loaded) {
      disposeObject3D(loaded.root);
    }
  }
}

export function cancelAutoRigAction(): void {
  useUi.getState().setAutoRigUi(null);
  useUi.getState().setCanvasTool('pose');
  notify('Auto-rig cancelled');
}

export async function finishAutoRigAction(): Promise<string | null> {
  const ui = useUi.getState().autoRigUi;
  if (!ui || ui.building) return null;

  const scene = useScene.getState();
  if (countCharacters(scene.doc) >= MAX_CHARACTERS) {
    notify(`A scene holds up to ${MAX_CHARACTERS} characters`);
    return null;
  }

  useUi.getState().updateAutoRigUi({ building: true });

  const modelName = cleanModelName(ui.originalFilename);
  let createdId: string | null = null;
  scene.edit((d) => {
    createdId = addCustomCharacter(d, {
      name: modelName,
      customAsset: {
        assetId: ui.assetId,
        format: ui.format,
        originalFilename: ui.originalFilename,
        rigSource: 'autorig',
        autoRigMarkers: ui.markers,
      },
    });
  });

  if (!createdId) {
    useUi.getState().updateAutoRigUi({ building: false });
    return null;
  }

  useUi.getState().setAutoRigUi(null);
  useUi.getState().setCanvasTool('pose');
  useScene.getState().setActiveObject(createdId);
  notify(`Auto-rigged ${modelName} — ready to pose!`);
  return createdId;
}

export function enterWeightPaintAction(objectId: string): boolean {
  const rig = getCharacterRig(objectId);
  const skinnedMesh = rig?.primarySkinnedMesh ?? rig?.mesh;
  if (!rig || !skinnedMesh) {
    notify('Wait a moment for the model to finish loading');
    return false;
  }

  const prev = getActiveWeightPaintSession();
  if (prev) {
    prev.dispose(true);
    setActiveWeightPaintSession(null);
  }

  const session = new WeightPaintSession({
    objectId,
    skinnedMesh,
    bones: rig.boneByHuman,
  });
  setActiveWeightPaintSession(session);
  syncWeightPaintUiFromSession(session);
  useUi.getState().setCanvasTool('weight-paint');
  return true;
}

export function setWeightPaintBoneAction(bone: HumanBone): void {
  const session = getActiveWeightPaintSession();
  if (!session) return;
  session.setActiveBone(bone);
  syncWeightPaintUiFromSession(session);
  bumpSkeletonVersion();
}

export function setWeightPaintModeAction(mode: WeightBrushMode): void {
  const session = getActiveWeightPaintSession();
  if (!session) return;
  session.setMode(mode);
  syncWeightPaintUiFromSession(session);
}

export function setWeightPaintRadiusAction(radius: number): void {
  const session = getActiveWeightPaintSession();
  if (!session) return;
  session.setRadius(radius);
  syncWeightPaintUiFromSession(session);
}

export function setWeightPaintStrengthAction(strength: number): void {
  const session = getActiveWeightPaintSession();
  if (!session) return;
  session.setStrength(strength);
  syncWeightPaintUiFromSession(session);
}

export function setWeightPaintMirrorAction(mirrorX: boolean): void {
  const session = getActiveWeightPaintSession();
  if (!session) return;
  session.setMirrorX(mirrorX);
  syncWeightPaintUiFromSession(session);
}

export function setWeightPaintFingerPaintAction(fingerPaint: boolean): void {
  const session = getActiveWeightPaintSession();
  if (!session) return;
  session.setFingerPaint(fingerPaint);
  syncWeightPaintUiFromSession(session);
}

export function setWeightPaintTestBendAction(deg: number): void {
  const session = getActiveWeightPaintSession();
  if (!session) return;
  session.setTestBendDeg(deg);
  syncWeightPaintUiFromSession(session);
  bumpSkeletonVersion();
}

export function weightPaintUndoAction(): void {
  const session = getActiveWeightPaintSession();
  if (!session) return;
  session.undo();
  syncWeightPaintUiFromSession(session);
}

export function weightPaintRedoAction(): void {
  const session = getActiveWeightPaintSession();
  if (!session) return;
  session.redo();
  syncWeightPaintUiFromSession(session);
}

export async function commitWeightPaintAction(): Promise<boolean> {
  const session = getActiveWeightPaintSession();
  if (!session) return false;

  const bytes = session.exportEncodedWeights();
  const meta = await saveAssetBlob({
    bytes,
    format: 'rwgt',
    filename: 'weights.rwgt',
  });

  const targetId = session.objectId;
  useScene.getState().edit((d) => {
    const obj = d.objects[targetId];
    if (obj && obj.kind === 'character' && obj.customAsset) {
      obj.customAsset.weightsAssetId = meta.assetId;
    }
  });

  session.dispose(true);
  setActiveWeightPaintSession(null);
  useUi.getState().setWeightPaintUi(null);
  useUi.getState().setCanvasTool('pose');
  notify('Skin weights saved');
  return true;
}

export function cancelWeightPaintAction(): void {
  const session = getActiveWeightPaintSession();
  if (session) {
    session.cancel();
    setActiveWeightPaintSession(null);
  }
  useUi.getState().setWeightPaintUi(null);
  useUi.getState().setCanvasTool('pose');
  notify('Weight edits cancelled');
}
