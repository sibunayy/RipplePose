import { useEffect } from 'react';
import { IconClose } from './icons';

export const TOAST_MS = 6000;

export function Toast({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDismiss, TOAST_MS);
    return () => clearTimeout(t);
  }, [message, onDismiss]);

  return (
    <div role="status" className="toast">
      <span>{message}</span>
      <button type="button" className="icon-btn" aria-label="Dismiss" title="Dismiss" onClick={onDismiss}>
        <IconClose />
      </button>
    </div>
  );
}
