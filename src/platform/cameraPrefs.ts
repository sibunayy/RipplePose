import { create } from 'zustand';

export const CAMERA_EASING_STORAGE_KEY = 'ripplepose:camera-easing:v1';

function readStoredCameraEasing(): boolean {
  try {
    if (typeof localStorage === 'undefined') return true;
    const raw = localStorage.getItem(CAMERA_EASING_STORAGE_KEY);
    if (raw === 'false') return false;
    if (raw === 'true') return true;
    return true;
  } catch {
    return true;
  }
}

function writeStoredCameraEasing(enabled: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(CAMERA_EASING_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Safari Private Mode or blocked storage: keep preference in memory for this session.
  }
}

interface CameraPrefsState {
  cameraEasing: boolean;
  setCameraEasing: (enabled: boolean) => void;
}

export const useCameraPrefs = create<CameraPrefsState>((set) => ({
  cameraEasing: readStoredCameraEasing(),
  setCameraEasing: (cameraEasing) => {
    writeStoredCameraEasing(cameraEasing);
    set({ cameraEasing });
  },
}));
