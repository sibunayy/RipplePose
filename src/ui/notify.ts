import { create } from 'zustand';

/** An optional button on the toast; `run` is called when it is pressed. */
export interface NoticeAction {
  label: string;
  run: () => void;
}

/** The app's single toast line: the latest message wins, a repeat of the shown one is a no-op. */
interface NoticeState {
  message: string | undefined;
  action: NoticeAction | undefined;
  /** Stays until dismissed or acted on (no auto-dismiss). */
  sticky: boolean;
  /** The "new version" notice: its own slot, so no other toast can replace it. */
  update: { message: string; action: NoticeAction } | undefined;
  showUpdate: (message: string, action: NoticeAction) => void;
  dismissUpdate: () => void;
  show: (message: string, opts?: { action?: NoticeAction; sticky?: boolean }) => void;
  dismiss: () => void;
}

export const useNotice = create<NoticeState>((set) => ({
  message: undefined,
  action: undefined,
  sticky: false,
  update: undefined,
  showUpdate: (message, action) => set({ update: { message, action } }),
  dismissUpdate: () => set({ update: undefined }),
  show: (message, opts) => set({ message, action: opts?.action, sticky: !!opts?.sticky }),
  dismiss: () => set({ message: undefined, action: undefined, sticky: false }),
}));

export const notify = (message: string, opts?: { action?: NoticeAction; sticky?: boolean }) =>
  useNotice.getState().show(message, opts);
