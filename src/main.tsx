import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { createDefaultDoc } from './doc/defaults';
import { startAutosave } from './persist/autosave';
import { bootProjects, syncActiveProject } from './persist/projects';
import { useScene } from './store/sceneStore';
import { initTheme } from './platform/theme';
import { registerPwa } from './platform/pwa';
import { installTestHooks } from './testHooks';
import { MakeHumanPerfPanel, showMakeHumanPerf } from './ui/MakeHumanPerfPanel';
import { Notice } from './ui/Notice';
import { notify } from './ui/notify';

async function boot() {
  initTheme();
  let notice: string | undefined;
  let canSave = true;
  try {
    const loaded = await bootProjects();
    useScene.getState().replaceDoc(loaded.doc);
    notice = loaded.notice ?? undefined;
  } catch {
    useScene.getState().replaceDoc(createDefaultDoc());
    canSave = false;
    notice = 'Saving is unavailable in this browser mode.';
  }

  if (import.meta.env.DEV || new URLSearchParams(location.search).has('e2e')) installTestHooks();

  if (notice) notify(notice);
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
      <Notice />
      {showMakeHumanPerf() && <MakeHumanPerfPanel />}
    </StrictMode>,
  );

  if (canSave) {
    startAutosave(useScene, {
      onSaved: (savedDoc) => syncActiveProject(savedDoc),
    });
  }
  registerPwa();
}

void boot();
