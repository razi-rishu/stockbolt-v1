/**
 * Short messages at the bottom of the screen (UI state only): "Invoice saved",
 * "Couldn't load receipts — check your connection". Shown by <Toaster>.
 */
import { create } from 'zustand';

export type ToastKind = 'success' | 'error' | 'info';
export interface Toast { id: number; kind: ToastKind; text: string; detail?: string }

interface ToastState {
  toasts: Toast[];
  show: (kind: ToastKind, text: string, detail?: string) => void;
  dismiss: (id: number) => void;
}

let next = 1;
const SHOW_MS = { success: 3500, info: 4500, error: 8000 } as const;

export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],
  show: (kind, text, detail) => {
    // The same message twice in a row (two lists failing together) shows once.
    if (get().toasts.some((x) => x.text === text && x.detail === detail)) return;
    const id = next++;
    set({ toasts: [...get().toasts.slice(-2), { id, kind, text, detail }] });
    setTimeout(() => get().dismiss(id), SHOW_MS[kind]);
  },
  dismiss: (id) => set({ toasts: get().toasts.filter((x) => x.id !== id) }),
}));

/** For code outside React (the query client). */
export const toast = {
  success: (text: string) => useToastStore.getState().show('success', text),
  error: (text: string, detail?: string) => useToastStore.getState().show('error', text, detail),
  info: (text: string) => useToastStore.getState().show('info', text),
};
