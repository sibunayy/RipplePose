import { useEffect } from 'react';

export const TOAST_MS = 6000;

export function Toast({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDismiss, TOAST_MS);
    return () => clearTimeout(t);
  }, [message, onDismiss]);

  return (
    <div
      role="status"
      style={{
        position: 'fixed',
        left: 16,
        right: 16,
        bottom: 'max(16px, env(safe-area-inset-bottom))',
        margin: '0 auto',
        maxWidth: 480,
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '8px 8px 8px 16px',
        background: '#222',
        color: '#fff',
        borderRadius: 12,
        zIndex: 1000,
      }}
    >
      <span style={{ flex: 1 }}>{message}</span>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={onDismiss}
        style={{ minWidth: 44, minHeight: 44, background: 'transparent', color: 'inherit', border: 0, fontSize: 20 }}
      >
        ×
      </button>
    </div>
  );
}
