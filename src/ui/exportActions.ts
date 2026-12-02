import { shareOrDownloadFile } from '../export/shareFile';
import type { ExportOptions } from '../export/types';
import { useProjects } from '../persist/projects';
import { getViewportBridge } from '../viewport/viewportBridge';
import { notify } from './notify';
import { useUi } from './uiStore';

let activeExportAbort: AbortController | null = null;

function isAbortError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'name' in err &&
    (err as { name: unknown }).name === 'AbortError'
  );
}

/** Runs a full still-image, layered PSD, or PNG-layers ZIP export with progress and cancellation. */
export async function runSceneExportAction(options: ExportOptions): Promise<boolean> {
  if (activeExportAbort) return false;

  const runExport = getViewportBridge()?.runExport;
  if (!runExport) {
    notify("Viewport isn't ready yet");
    return false;
  }

  const controller = new AbortController();
  activeExportAbort = controller;

  const ui = useUi.getState();
  ui.setExportJob({
    phase: 'preparing',
    current: 0,
    total: 1,
    label: 'Preparing export…',
  });

  const projectsState = useProjects.getState();
  const activeProjectName = projectsState.projects.find(
    (p) => p.id === projectsState.activeId,
  )?.name;
  const resolvedOptions: ExportOptions =
    options.projectName && options.projectName.trim().length > 0
      ? options
      : { ...options, projectName: activeProjectName };

  try {
    const result = await runExport(resolvedOptions, {
      signal: controller.signal,
      onProgress: (progress) => useUi.getState().setExportJob(progress),
    });

    const outcome = await shareOrDownloadFile(result.blob, result.filename, result.mimeType);
    if (outcome === 'shared') notify('Export shared');
    else if (outcome === 'downloaded') notify('Export saved');

    useUi.getState().setExportModalOpen(false);
    return true;
  } catch (err) {
    if (isAbortError(err)) {
      notify('Export cancelled');
    } else {
      notify("Export couldn't finish — try a smaller scale or ZIP");
    }
    return false;
  } finally {
    if (activeExportAbort === controller) {
      activeExportAbort = null;
    }
    useUi.getState().setExportJob(null);
  }
}

/** Cancels the currently running scene export, if any. */
export function cancelSceneExportAction(): void {
  activeExportAbort?.abort();
}
