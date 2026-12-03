import { CameraPanel } from './CameraPanel';
import { CameraIcon, LookIcon, SunIcon } from './icons';
import { LightPanel } from './LightPanel';
import { LookPanel } from './LookPanel';
import { useUi } from './uiStore';

/** Studio inspector tab: crisp 3-pill switcher between Light, Camera, and Look panels. */
export function StudioPanel() {
  const subTab = useUi((s) => s.studioSubTab);
  const setSubTab = useUi((s) => s.setStudioSubTab);

  return (
    <div
      className="studio-root"
      data-testid="studio-panel"
      style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 'var(--space-2)' }}
    >
      <div className="rp-pills rp-subpills" role="tablist" aria-label="Studio section" style={{ margin: 0 }}>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'light'}
          className="rp-pill rp-subpill"
          data-testid="tab-light"
          onClick={() => setSubTab('light')}
        >
          <SunIcon />
          <span>Light</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'camera'}
          className="rp-pill rp-subpill"
          data-testid="tab-camera"
          onClick={() => setSubTab('camera')}
        >
          <CameraIcon />
          <span>Camera</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'look'}
          className="rp-pill rp-subpill"
          data-testid="tab-look"
          onClick={() => setSubTab('look')}
        >
          <LookIcon />
          <span>Look</span>
        </button>
      </div>
      {subTab === 'light' ? (
        <LightPanel />
      ) : subTab === 'camera' ? (
        <CameraPanel />
      ) : (
        <LookPanel />
      )}
    </div>
  );
}
