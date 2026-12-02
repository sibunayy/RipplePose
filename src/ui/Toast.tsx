import { useEffect } from 'react';
import { IconClose } from './icons';
import type { NoticeAction } from './notify';

export const TOAST_MS = 6000;

export function Toast({
  message,
  onDismiss,
  action,
  sticky,
}: {
  message: string | null;
  onDismiss: () => void;
  action?: NoticeAction;
  sticky?: boolean;
}) {
  useEffect(() => {
    if (!message || sticky) return;
    const t = setTimeout(onDismiss, TOAST_MS);
    return () => clearTimeout(t);
  }, [message, onDismiss, sticky]);

  return (
    <div className="toast-region" role="status" aria-live="polite" aria-atomic="true">
      {message !== null && (
        <div className="toast">
          <span>{message}</span>
          {action && (
            <button type="button" className="toast-action" onClick={action.run}>
              {action.label}
            </button>
          )}
          <button type="button" className="icon-btn" aria-label="Dismiss" title="Dismiss" onClick={onDismiss}>
            <IconClose />
          </button>
        </div>
      )}
    </div>
  );
}
