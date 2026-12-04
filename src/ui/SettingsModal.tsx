import { useCallback, useRef } from 'react';
import { useCameraPrefs } from '../platform/cameraPrefs';
import { NODE_OPACITY_MIN, useNodePrefs } from '../platform/nodePrefs';
import { resetOnboardingSeen } from '../platform/onboarding';
import { useQuality, type Level } from '../platform/quality';
import { useTheme, type ThemePreference } from '../platform/theme';
import {
  CloseIcon,
  HelpIcon,
  MonitorIcon,
  MoonIcon,
  SettingsIcon,
  SparklesIcon,
  SunIcon,
} from './icons';
import { useUi } from './uiStore';
import { useDialogFocus } from './useDialogFocus';
import './modals.css';

function capitalize(value: string): string {
  return value.length > 0 ? value[0].toUpperCase() + value.slice(1) : value;
}

const QUALITY_OPTIONS: ReadonlyArray<{
  level: Level;
  label: string;
  hint: string;
  testId: string;
}> = [
  {
    level: 'low',
    label: 'Low',
    hint: 'Longest battery life — no shadows or blur',
    testId: 'quality-opt-low',
  },
  {
    level: 'medium',
    label: 'Medium',
    hint: 'Balanced for iPad — crisp shadows & Focus Blur',
    testId: 'quality-opt-medium',
  },
  {
    level: 'high',
    label: 'High',
    hint: 'Sharper shadows & full effects',
    testId: 'quality-opt-high',
  },
  {
    level: 'ultra',
    label: 'Ultra',
    hint: 'Maximum detail (heavier on battery)',
    testId: 'quality-opt-ultra',
  },
];

const THEME_OPTIONS: ReadonlyArray<{
  pref: ThemePreference;
  label: string;
  testId: string;
}> = [
  { pref: 'system', label: 'System', testId: 'theme-opt-system' },
  { pref: 'dark', label: 'Dark', testId: 'theme-opt-dark' },
  { pref: 'light', label: 'Light', testId: 'theme-opt-light' },
];

export function SettingsModal() {
  const open = useUi((s) => s.settingsModalOpen);
  const setSettingsModalOpen = useUi((s) => s.setSettingsModalOpen);
  const setHelpModalOpen = useUi((s) => s.setHelpModalOpen);
  const setWelcomeModalOpen = useUi((s) => s.setWelcomeModalOpen);

  const level = useQuality((s) => s.level);
  const source = useQuality((s) => s.source);
  const detectedLevel = useQuality((s) => s.detectedLevel);
  const rendererName = useQuality((s) => s.rendererName);
  const chooseAuto = useQuality((s) => s.chooseAuto);
  const choose = useQuality((s) => s.choose);

  const preference = useTheme((s) => s.preference);
  const setPreference = useTheme((s) => s.setPreference);

  const cameraEasing = useCameraPrefs((s) => s.cameraEasing);
  const setCameraEasing = useCameraPrefs((s) => s.setCameraEasing);

  const nodeOpacity = useNodePrefs((s) => s.nodeOpacity);
  const setNodeOpacity = useNodePrefs((s) => s.setNodeOpacity);

  const containerRef = useRef<HTMLDivElement>(null);

  const onClose = useCallback(() => {
    setSettingsModalOpen(false);
  }, [setSettingsModalOpen]);

  useDialogFocus({ open, containerRef, onClose });

  if (!open) return null;

  const isAuto = source !== 'user';
  const offlineStatus =
    typeof navigator !== 'undefined' && 'serviceWorker' in navigator && navigator.serviceWorker.controller
      ? 'Ready offline'
      : 'Online';

  return (
    <div
      className="rp-modal-backdrop"
      role="presentation"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={containerRef}
        className="rp-modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        data-testid="settings-modal"
      >
        <div className="rp-modal-header">
          <div className="rp-modal-title-wrap">
            <SettingsIcon />
            <h2 id="settings-modal-title" className="rp-modal-title">
              Settings
            </h2>
          </div>
          <button
            type="button"
            className="rp-modal-close"
            aria-label="Close settings"
            data-testid="settings-modal-close"
            onClick={onClose}
          >
            <CloseIcon />
          </button>
        </div>

        <div className="rp-modal-body">
          <section className="rp-modal-section" aria-labelledby="settings-quality-heading">
            <h3 id="settings-quality-heading" className="rp-modal-section-title">
              Graphics Quality
            </h3>
            <div className="rp-radio-list" role="radiogroup" aria-label="Graphics Quality">
              <button
                type="button"
                role="radio"
                aria-checked={isAuto}
                className="rp-radio-card"
                data-testid="quality-opt-auto"
                onClick={() => chooseAuto()}
              >
                <span className="rp-radio-copy">
                  <span className="rp-radio-label">Auto ({capitalize(detectedLevel)})</span>
                  <span className="rp-radio-hint">Recommended for this device</span>
                </span>
                <span className="rp-radio-dot" aria-hidden="true" />
              </button>

              {QUALITY_OPTIONS.map((opt) => {
                const checked = source === 'user' && level === opt.level;
                return (
                  <button
                    key={opt.level}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    className="rp-radio-card"
                    data-testid={opt.testId}
                    onClick={() => choose(opt.level)}
                  >
                    <span className="rp-radio-copy">
                      <span className="rp-radio-label">{opt.label}</span>
                      <span className="rp-radio-hint">{opt.hint}</span>
                    </span>
                    <span className="rp-radio-dot" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          </section>

          <section className="rp-modal-section" aria-labelledby="settings-appearance-heading">
            <h3 id="settings-appearance-heading" className="rp-modal-section-title">
              Appearance
            </h3>
            <div className="rp-segmented-3" role="radiogroup" aria-label="Appearance">
              {THEME_OPTIONS.map((opt) => (
                <button
                  key={opt.pref}
                  type="button"
                  role="radio"
                  aria-checked={preference === opt.pref}
                  className="rp-seg-radio"
                  data-testid={opt.testId}
                  onClick={() => setPreference(opt.pref)}
                >
                  {opt.pref === 'system' ? (
                    <MonitorIcon />
                  ) : opt.pref === 'dark' ? (
                    <MoonIcon />
                  ) : (
                    <SunIcon />
                  )}
                  <span>{opt.label}</span>
                </button>
              ))}
            </div>
            <p className="rp-modal-caption">
              Follows your iPad or computer appearance. Your 3D studio stage stays neutral dark for accurate lighting.
            </p>
          </section>

          <section className="rp-modal-section" aria-labelledby="settings-camera-heading">
            <h3 id="settings-camera-heading" className="rp-modal-section-title">
              Camera Controls
            </h3>
            <button
              type="button"
              role="switch"
              aria-checked={cameraEasing}
              className="rp-radio-card"
              data-testid="setting-camera-easing"
              onClick={() => setCameraEasing(!cameraEasing)}
            >
              <span className="rp-radio-copy">
                <span className="rp-radio-label">Camera Smoothing / Easing</span>
                <span className="rp-radio-hint">
                  Smooth camera inertia when orbiting or zooming. Turn off for instant 1:1 response.
                </span>
              </span>
              <span className="toggle-switch" aria-hidden="true" aria-checked={cameraEasing} />
            </button>
          </section>

          <section className="rp-modal-section" aria-labelledby="settings-nodes-heading">
            <h3 id="settings-nodes-heading" className="rp-modal-section-title">
              Joint Nodes
            </h3>
            <div className="rp-radio-card" style={{ cursor: 'default' }}>
              <span className="rp-radio-copy" style={{ width: '100%' }}>
                <span className="rp-radio-label">
                  Node opacity: {Math.round(nodeOpacity * 100)}%
                </span>
                <span className="rp-radio-hint">
                  How solid the dots and diamonds on your figure look. While one is selected, the others hide.
                </span>
                <input
                  type="range"
                  className="slider"
                  min={Math.round(NODE_OPACITY_MIN * 100)}
                  max={100}
                  step={5}
                  value={Math.round(nodeOpacity * 100)}
                  aria-label="Node opacity"
                  data-testid="setting-node-opacity"
                  onChange={(e) => setNodeOpacity(Number(e.currentTarget.value) / 100)}
                />
              </span>
            </div>
          </section>

          <section className="rp-modal-section" aria-labelledby="settings-help-heading">
            <h3 id="settings-help-heading" className="rp-modal-section-title">
              Help &amp; Tips
            </h3>
            <div className="rp-action-list">
              <button
                type="button"
                className="rp-action-btn"
                data-testid="btn-open-help"
                onClick={() => setHelpModalOpen(true)}
              >
                <HelpIcon />
                <span>Gestures &amp; Shortcuts Guide</span>
              </button>
              <button
                type="button"
                className="rp-action-btn"
                data-testid="btn-replay-welcome"
                onClick={() => {
                  resetOnboardingSeen();
                  setWelcomeModalOpen(true);
                }}
              >
                <SparklesIcon />
                <span>Replay Welcome Tips</span>
              </button>
            </div>
          </section>

          <section className="rp-modal-section" aria-labelledby="settings-about-heading">
            <h3 id="settings-about-heading" className="rp-modal-section-title">
              About &amp; Device Info
            </h3>
            <div className="rp-meta-card">
              <span className="rp-meta-key">App version</span>
              <span className="rp-meta-val">RipplePose 1.0</span>
              <span className="rp-meta-key">Active Quality</span>
              <span className="rp-meta-val">
                {capitalize(level)} {source === 'user' ? '(Custom)' : '(Auto)'}
              </span>
              <span className="rp-meta-key">GPU</span>
              <span className="rp-meta-val">{rendererName ?? 'WebGL2'}</span>
              <span className="rp-meta-key">Offline status</span>
              <span className="rp-meta-val">{offlineStatus}</span>
            </div>

            <a
              className="rp-action-btn"
              href="https://github.com/sibunayy/RipplePose"
              target="_blank"
              rel="noopener noreferrer"
              data-testid="link-source-code"
            >
              <span>Source code on GitHub (GPL-3.0-or-later)</span>
            </a>

            <details className="rp-credits-details">
              <summary className="rp-credits-summary">Source &amp; Licences</summary>
              <ul className="rp-credits-list">
                <li>
                  <strong>Mannequin figure:</strong> MakeHuman Community base mesh &amp; rig via MPFB (CC0 1.0 public
                  domain).
                </li>
                <li>
                  <strong>Animal figures:</strong> Cat, Bird, Dog, and Horse by Quaternius (CC0 1.0 public domain).
                </li>
                <li>
                  <strong>Studio HDRI skies:</strong> Studio Small 09, Table Mountain 2, Kloofendal Overcast, Kloppenheim
                  02, and Fireplace from Poly Haven (CC0 1.0 public domain).
                </li>
                <li>
                  <strong>Hair:</strong> Short Messy, Bangs and Curly by Cortu; Short Wavy and Long Straight by
                  culturalibre; Layers by Faydaen; Side Braid by Elvaerwyn; Anime Bob by learning; Bob Cut by
                  littleright; Long Tousled by punkduck (CC BY 4.0). From the MakeHuman Hair 01 pack.
                </li>
                <li>
                  <strong>Suits:</strong> Heroine Suit 1 by culturalibre (CC0); Heroine Suit 7 by culturalibre and Suit
                  M-01 by Mindfront (both CC BY 4.0, from the MakeHuman asset packs).
                </li>
                <li>
                  <strong>Held items:</strong> AKM, L1A1 and Colt M1911A1 by JALdMIC, Short Bow by MaciekG (all CC BY
                  4.0, from the MakeHuman Equipment 02 pack).
                </li>
                <li>
                  <strong>Props &amp; backdrops:</strong> Original procedural geometry built in RipplePose.
                </li>
                <li>
                  <strong>Licence:</strong> RipplePose is free software under the GNU GPL v3 or later. Parts are
                  ported from MPFB 2 (© MakeHuman Community).
                </li>
              </ul>
            </details>
          </section>
        </div>
      </div>
    </div>
  );
}
