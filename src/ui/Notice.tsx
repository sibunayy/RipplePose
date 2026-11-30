import { Toast } from './Toast';
import { useNotice, type NoticeAction } from './notify';

export interface ShownNotice {
  message: string;
  action?: NoticeAction;
  sticky: boolean;
  isUpdate: boolean;
}

type NoticeSlots = Pick<ReturnType<typeof useNotice.getState>, 'message' | 'action' | 'sticky' | 'update'>;

/** What the toast shows: the latest message, or else a pending update notice (which waits its turn). */
export function pickNotice(s: NoticeSlots): ShownNotice | null {
  if (s.message) return { message: s.message, action: s.action, sticky: s.sticky, isUpdate: false };
  if (s.update) return { message: s.update.message, action: s.update.action, sticky: true, isUpdate: true };
  return null;
}

export function Notice() {
  const message = useNotice((s) => s.message);
  const action = useNotice((s) => s.action);
  const sticky = useNotice((s) => s.sticky);
  const update = useNotice((s) => s.update);
  const dismiss = useNotice((s) => s.dismiss);
  const dismissUpdate = useNotice((s) => s.dismissUpdate);
  const shown = pickNotice({ message, action, sticky, update });
  if (!shown) return null;
  return (
    <Toast
      message={shown.message}
      onDismiss={shown.isUpdate ? dismissUpdate : dismiss}
      action={shown.action}
      sticky={shown.sticky}
    />
  );
}
