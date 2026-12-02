import { get } from 'idb-keyval';
import { parseSceneDoc } from '../doc/schema';
import type { ImportedModelFormat, SceneDoc } from '../doc/types';
import { makeExportFilename, shareOrDownloadFile } from '../export/shareFile';
import { MAX_IMPORT_FILE_BYTES } from '../import/types';
import {
  collectReferencedAssetIds,
  loadAssetBlob,
  saveAssetBlob,
} from '../persist/assetStore';
import {
  packProjectFile,
  RIPPLEPOSE_MIME,
  unpackProjectFile,
} from '../persist/projectFile';
import {
  createProject,
  deleteProject,
  duplicateProject,
  importProject,
  projectDocKey,
  renameProject,
  switchProject,
  syncActiveProject,
  useProjects,
} from '../persist/projects';
import { getActiveWeightPaintSession, setActiveWeightPaintSession } from '../rig/weightPaintSession';
import { useScene } from '../store/sceneStore';
import { getViewportBridge } from '../viewport/viewportBridge';
import { notify } from './notify';
import { useUi } from './uiStore';

export function resetUiForSceneSwitch(): void {
  const activeWp = getActiveWeightPaintSession();
  if (activeWp) {
    activeWp.dispose(true);
    setActiveWeightPaintSession(null);
  }
  const ui = useUi.getState();
  ui.clearSelectedIds();
  ui.setAttachingPropId(null);
  ui.setImportDraft(null);
  ui.setAutoRigUi(null);
  ui.setWeightPaintUi(null);
  ui.setCanvasTool('pose');
  ui.setCameraMode('shot');
  ui.setFreeCamera(null);
  ui.closeMenu();
}

export async function collectProjectAssetFiles(
  doc: SceneDoc,
): Promise<Record<string, Uint8Array>> {
  const refs = collectReferencedAssetIds(doc);
  const assets: Record<string, Uint8Array> = {};
  for (const { assetId, ext } of refs) {
    const bytes = await loadAssetBlob(assetId);
    if (bytes) {
      assets[`${assetId}.${ext}`] = bytes;
    }
  }
  return assets;
}

const VALID_BUNDLE_FORMATS = new Set<string>(['glb', 'gltf', 'vrm', 'fbx', 'obj', 'rwgt']);
const SAFE_ASSET_ID_RE = /^[a-zA-Z0-9._-]+$/;

export async function hydrateProjectAssetFiles(
  assets: Record<string, Uint8Array>,
): Promise<void> {
  for (const [relPath, bytes] of Object.entries(assets)) {
    if (
      !relPath ||
      relPath === '.keep' ||
      relPath.endsWith('/.keep') ||
      bytes.byteLength === 0 ||
      bytes.byteLength > MAX_IMPORT_FILE_BYTES
    ) {
      continue;
    }
    const base = relPath.split('/').pop() ?? relPath;
    if (!base || base === '.' || base === '..') continue;
    const dot = base.lastIndexOf('.');
    if (dot <= 0 || dot === base.length - 1) continue;
    const assetId = base.slice(0, dot);
    if (!SAFE_ASSET_ID_RE.test(assetId) || assetId.includes('..')) continue;
    const ext = base.slice(dot + 1).toLowerCase();
    if (!VALID_BUNDLE_FORMATS.has(ext)) continue;
    await saveAssetBlob({
      assetId,
      bytes,
      format: ext as ImportedModelFormat | 'rwgt',
      filename: base,
    });
  }
}

export async function flushActiveProjectWithThumbnail(): Promise<void> {
  let thumb: string | null = null;
  try {
    thumb = getViewportBridge()?.captureThumbnail?.(320, 240) ?? null;
  } catch {
    thumb = null;
  }
  await syncActiveProject(useScene.getState().doc, thumb ?? undefined);
}

export function openProjectsModalAction(): void {
  useUi.getState().setProjectsModalOpen(true);
  void flushActiveProjectWithThumbnail();
}

export async function createNewProjectAction(name?: string): Promise<void> {
  await flushActiveProjectWithThumbnail();
  const { doc } = await createProject(name);
  useScene.getState().replaceDoc(doc);
  resetUiForSceneSwitch();
  useUi.getState().setProjectsModalOpen(false);
  notify('New scene created');
}

export async function switchProjectAction(id: string): Promise<void> {
  const { activeId } = useProjects.getState();
  if (id === activeId) {
    useUi.getState().setProjectsModalOpen(false);
    return;
  }

  await flushActiveProjectWithThumbnail();
  const doc = await switchProject(id);
  if (!doc) {
    notify('Could not open project');
    return;
  }

  useScene.getState().replaceDoc(doc);
  resetUiForSceneSwitch();
  useUi.getState().setProjectsModalOpen(false);

  const meta = useProjects.getState().projects.find((p) => p.id === id);
  notify(`Opened ${meta?.name ?? 'scene'}`);
}

export async function duplicateProjectAction(id: string): Promise<void> {
  const { activeId } = useProjects.getState();
  if (id === activeId) {
    await flushActiveProjectWithThumbnail();
  }
  const res = await duplicateProject(id);
  if (!res) {
    notify('Could not duplicate project');
    return;
  }
  notify('Project duplicated');
}

export async function renameProjectAction(id: string, name: string): Promise<void> {
  const res = await renameProject(id, name);
  if (!res) {
    notify('Could not rename project');
    return;
  }
  notify('Renamed');
}

export async function deleteProjectAction(id: string): Promise<void> {
  const { nextDoc } = await deleteProject(id);
  if (nextDoc) {
    useScene.getState().replaceDoc(nextDoc);
    resetUiForSceneSwitch();
  }
  notify('Project deleted');
}

export async function saveProjectFileAction(id?: string): Promise<void> {
  const { activeId } = useProjects.getState();
  const targetId = id ?? activeId;
  if (!targetId) {
    notify('No project to save');
    return;
  }

  const isActive = targetId === activeId;
  if (isActive) {
    await flushActiveProjectWithThumbnail();
  }

  const meta = useProjects.getState().projects.find((p) => p.id === targetId);
  let doc = isActive ? useScene.getState().doc : null;

  if (!doc) {
    try {
      const raw = await get<unknown>(projectDocKey(targetId));
      const parsed = raw !== undefined ? parseSceneDoc(raw) : null;
      if (parsed && parsed.ok) {
        doc = parsed.doc;
      }
    } catch {
      doc = null;
    }
  }

  if (!doc) {
    notify('Could not load project file');
    return;
  }

  const assets = await collectProjectAssetFiles(doc);

  const blob = await packProjectFile({
    doc,
    projectName: meta?.name ?? 'Untitled Scene',
    thumbnailDataUrl: meta?.thumbnail ?? null,
    createdAt: meta?.createdAt,
    updatedAt: meta?.updatedAt,
    assets,
  });

  const filename = makeExportFilename('ripplepose', meta?.name);
  const outcome = await shareOrDownloadFile(blob, filename, RIPPLEPOSE_MIME);
  if (outcome === 'shared') {
    notify('Project file shared');
  } else if (outcome === 'downloaded') {
    notify('Project file saved');
  }
}

export async function importProjectFileAction(file: File | Blob): Promise<void> {
  const result = await unpackProjectFile(file);
  if (!result.ok) {
    notify(result.reason);
    return;
  }

  await hydrateProjectAssetFiles(result.assets);

  await flushActiveProjectWithThumbnail();
  const { meta, doc } = await importProject({
    doc: result.doc,
    name: result.manifest.projectName,
    thumbnail: result.thumbnailDataUrl,
  });

  useScene.getState().replaceDoc(doc);
  resetUiForSceneSwitch();
  useUi.getState().setProjectsModalOpen(false);
  notify(`Imported ${meta.name}`);
}
