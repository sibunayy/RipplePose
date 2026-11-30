import { StrictMode, useCallback, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { createDefaultDoc } from './doc/defaults';
import { loadAutosave, startAutosave } from './persist/autosave';
import { useScene } from './store/sceneStore';
import { installTestHooks } from './testHooks';
import { Toast } from './ui/Toast';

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

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
      <Notice initial={notice} />
    </StrictMode>,
  );

  if (canSave) startAutosave(useScene);
}

function Notice({ initial }: { initial?: string }) {
  const [msg, setMsg] = useState(initial);
  const dismiss = useCallback(() => setMsg(undefined), []);
  return msg ? <Toast message={msg} onDismiss={dismiss} /> : null;
}

void boot();
