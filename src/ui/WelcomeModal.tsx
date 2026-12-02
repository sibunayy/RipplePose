import { useCallback, useEffect, useRef, useState } from 'react';
import { markOnboardingSeen } from '../platform/onboarding';
import { CloseIcon, ExportLayersIcon, PoseIcon, SparklesIcon, StudioIcon } from './icons';
import { useUi } from './uiStore';
import { useDialogFocus } from './useDialogFocus';
import './modals.css';

const STEPS = [
  {
    title: 'Pose & Touch Gestures',
    icon: PoseIcon,
    body: (
      <>
        Drag any hand, foot, hip, or head to pose naturally. Orbit with one finger, zoom &amp; pan with two,{' '}
        <strong>two-finger tap to Undo</strong>, and <strong>three-finger tap to Redo</strong>.
      </>
    ),
  },
  {
    title: 'Studio Light, Camera & Look',
    icon: StudioIcon,
    body: (
      <>
        Open the <strong>Studio</strong> tab to switch 12 lighting setups, drag on the figure to aim lights, set a
        viewfinder frame (A4, 16:9, Square), or switch into <strong>Line Art</strong>, <strong>Clay</strong>, and{' '}
        <strong>Toon</strong> styles.
      </>
    ),
  },
  {
    title: 'Export to Procreate & Import Models',
    icon: ExportLayersIcon,
    body: (
      <>
        Tap <strong>Export</strong> to save crisp layered <strong>.psd</strong> files (with Line Art, Shadows &amp; AO
        pre-set to Multiply) straight to your iPad Share Sheet, or import your own <strong>VRM, GLB, FBX &amp; OBJ</strong>{' '}
        models.
      </>
    ),
  },
] as const;

export function WelcomeModal() {
  const open = useUi((s) => s.welcomeModalOpen);
  const setWelcomeModalOpen = useUi((s) => s.setWelcomeModalOpen);

  const [step, setStep] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setStep(0);
    }
  }, [open]);

  const finish = useCallback(() => {
    markOnboardingSeen();
    setWelcomeModalOpen(false);
  }, [setWelcomeModalOpen]);

  useDialogFocus({ open, containerRef, onClose: finish });

  if (!open) return null;

  const current = STEPS[step];
  const StepIcon = current.icon;
  const isFirst = step === 0;
  const isLast = step === STEPS.length - 1;

  return (
    <div
      className="rp-modal-backdrop"
      role="presentation"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) finish();
      }}
    >
      <div
        ref={containerRef}
        className="rp-modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="welcome-modal-title"
        data-testid="welcome-modal"
      >
        <div className="rp-modal-header">
          <div className="rp-modal-title-wrap">
            <SparklesIcon />
            <h2 id="welcome-modal-title" className="rp-modal-title">
              Welcome to RipplePose
            </h2>
          </div>
          <button
            type="button"
            className="rp-modal-close"
            aria-label="Close welcome guide"
            onClick={finish}
          >
            <CloseIcon />
          </button>
        </div>

        <div className="rp-modal-body">
          <div className="rp-welcome-step">
            <div className="rp-welcome-hero" aria-hidden="true">
              <StepIcon />
            </div>
            <h3 className="rp-welcome-heading">{current.title}</h3>
            <p className="rp-welcome-copy">{current.body}</p>
            <div className="rp-welcome-dots" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
              {STEPS.map((s, index) => (
                <span key={s.title} className="rp-welcome-dot" data-active={index === step ? 'true' : 'false'} />
              ))}
            </div>
          </div>
        </div>

        <div className="rp-modal-footer">
          <div className="rp-modal-footer-group">
            {!isFirst && (
              <button
                type="button"
                className="btn btn-quiet"
                data-testid="welcome-back"
                onClick={() => setStep((s) => Math.max(0, s - 1))}
              >
                Back
              </button>
            )}
            {!isLast && (
              <button
                type="button"
                className="btn btn-quiet"
                data-testid="welcome-skip"
                onClick={finish}
              >
                Skip
              </button>
            )}
          </div>

          {!isLast ? (
            <button
              type="button"
              className="btn btn-accent"
              data-testid="welcome-next"
              data-autofocus
              onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}
            >
              Next
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-accent"
              data-testid="welcome-done"
              data-autofocus
              onClick={finish}
            >
              Start Posing
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
