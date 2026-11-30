import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { createDefaultDoc } from './doc/defaults';
import { loadAutosave, startAutosave } from './persist/autosave';
import { useScene } from './store/sceneStore';
import { registerPwa } from './platform/pwa';
import { installTestHooks } from './testHooks';
import { Toast } from './ui/Toast';
import { notify, useNotice } from './ui/notify';

async function boot() {
  let notice: string | undefined;
  let canSave = true;
  try {
    const loaded = await loadAutosave();
    useScene.getState().replaceDoc(loaded.doc);
    notice = loaded.notice;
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
    </StrictMode>,
  );

  if (canSave) startAutosave(useScene);
  registerPwa();
}

function Notice() {
  const msg = useNotice((s) => s.message);
  const action = useNotice((s) => s.action);
  const sticky = useNotice((s) => s.sticky);
  const dismiss = useNotice((s) => s.dismiss);
  return msg ? <Toast message={msg} onDismiss={dismiss} action={action} sticky={sticky} /> : null;
}

void boot();
