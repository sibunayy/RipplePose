/// <reference types="vite-plugin-pwa/client" />
import { registerSW } from 'virtual:pwa-register';
import { useNotice } from '../ui/notify';

export const UPDATE_MESSAGE = 'New version available — Reload';

/**
 * Registers the service worker (production builds only). A new version waits until the person
 * presses Reload, so the app never swaps under someone mid-pose.
 */
export function registerPwa(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const updateServiceWorker = registerSW({
    onNeedRefresh() {
      useNotice.getState().showUpdate(UPDATE_MESSAGE, { label: 'Reload', run: () => void updateServiceWorker(true) });
    },
    onRegisterError(err) {
      console.warn('RipplePose: offline support could not start.', err);
    },
  });
}
