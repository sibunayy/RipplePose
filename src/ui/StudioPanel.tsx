import { CameraPanel } from './CameraPanel';
import { CameraIcon, SunIcon } from './icons';
import { LightPanel } from './LightPanel';
import { useUi } from './uiStore';

/** Studio inspector tab: segmented switcher between Light and Camera panels. */
export function StudioPanel() {
  const subTab = useUi((s) => s.studioSubTab);
  const setSubTab = useUi((s) => s.setStudioSubTab);

  return (
    <div className="studio-root" data-testid="studio-panel">
      <div className="segmented segmented-2 studio-subtabs" role="tablist" aria-label="Studio section">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'light'}
          className="segment studio-subtab"
          data-testid="studio-subtab-light"
          onClick={() => setSubTab('light')}
        >
          <SunIcon />
          <span>Light</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'camera'}
          className="segment studio-subtab"
          data-testid="studio-subtab-camera"
          onClick={() => setSubTab('camera')}
        >
          <CameraIcon />
          <span>Camera</span>
        </button>
      </div>
      {subTab === 'light' ? <LightPanel /> : <CameraPanel />}
    </div>
  );
}
