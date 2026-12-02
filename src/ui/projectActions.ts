import { get } from 'idb-keyval';
import { parseSceneDoc } from '../doc/schema';
import { makeExportFilename, shareOrDownloadFile } from '../export/shareFile';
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
import { useScene } from '../store/sceneStore';
import { getViewportBridge } from '../viewport/viewportBridge';
import { notify } from './notify';
import { useUi } from './uiStore';

function resetUiForSceneSwitch(): void {
  const ui = useUi.getState();
  ui.clearSelectedIds();
  ui.setAttachingPropId(null);
  ui.setCameraMode('shot');
  ui.setFreeCamera(null);
  ui.closeMenu();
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

  const blob = await packProjectFile({
    doc,
    projectName: meta?.name ?? 'Untitled Scene',
    thumbnailDataUrl: meta?.thumbnail ?? null,
    createdAt: meta?.createdAt,
    updatedAt: meta?.updatedAt,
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
