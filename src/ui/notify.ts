import { create } from 'zustand';

/** The app's single toast line: the latest message wins, a repeat of the shown one is a no-op. */
interface NoticeState {
  message: string | undefined;
  show: (message: string) => void;
  dismiss: () => void;
}

export const useNotice = create<NoticeState>((set) => ({
  message: undefined,
  show: (message) => set({ message }),
  dismiss: () => set({ message: undefined }),
}));

export const notify = (message: string) => useNotice.getState().show(message);
