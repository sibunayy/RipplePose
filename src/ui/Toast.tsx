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
  message: string;
  onDismiss: () => void;
  action?: NoticeAction;
  sticky?: boolean;
}) {
  useEffect(() => {
    if (sticky) return;
    const t = setTimeout(onDismiss, TOAST_MS);
    return () => clearTimeout(t);
  }, [message, onDismiss, sticky]);

  return (
    <div role="status" className="toast">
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
  );
}
