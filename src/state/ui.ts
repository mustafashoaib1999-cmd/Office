import type { DocKind } from '../core/fileTypes';
import { create } from 'zustand';
import type { ReactNode } from 'react';

export type ToastKind = 'info' | 'success' | 'warning' | 'error';

export interface Toast {
  id: number;
  kind: ToastKind;
  title: string;
  message?: string;
  action?: { label: string; run: () => void };
  leaving?: boolean;
}

export interface DialogButton {
  label: string;
  value: string;
  primary?: boolean;
  danger?: boolean;
}

export interface DialogRequest {
  id: number;
  title: string;
  message?: ReactNode;
  buttons: DialogButton[];
  /** When set the dialog shows a text input; its value is returned with the button. */
  input?: { value: string; label?: string; selectStem?: boolean; password?: boolean };
  resolve: (r: { button: string; input?: string }) => void;
}

interface UiState {
  toasts: Toast[];
  dialogs: DialogRequest[];
  paletteOpen: boolean;
  backstageOpen: boolean;
  /** Set while documents handed over at start-up ("Open with", double-click) are loading:
   *  the app shows only a short "Opening…" screen instead of Home or older documents. */
  launch: { name: string; kind: DocKind | null; count: number } | null;
  setPalette(open: boolean): void;
  setBackstage(open: boolean): void;
}

export const useUi = create<UiState>((set) => ({
  toasts: [],
  dialogs: [],
  paletteOpen: false,
  backstageOpen: false,
  launch: null,
  setPalette: (paletteOpen) => set({ paletteOpen }),
  setBackstage: (backstageOpen) => set({ backstageOpen }),
}));

let seq = 1;

export function toast(kind: ToastKind, title: string, message?: string, action?: Toast['action']): number {
  const id = seq++;
  useUi.setState((s) => ({ toasts: [...s.toasts.slice(-4), { id, kind, title, message, action }] }));
  const ttl = kind === 'error' ? 8000 : action ? 7000 : 4000;
  setTimeout(() => dismissToast(id), ttl);
  return id;
}

export function dismissToast(id: number): void {
  useUi.setState((s) => ({ toasts: s.toasts.map((t) => (t.id === id ? { ...t, leaving: true } : t)) }));
  setTimeout(() => useUi.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 220);
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === 'string') return e;
  return 'Unexpected error';
}

/** Promise-based modal dialog. Resolves with the clicked button's value ("cancel" on Esc). */
export function showDialog(d: Omit<DialogRequest, 'id' | 'resolve'>): Promise<{ button: string; input?: string }> {
  return new Promise((resolve) => {
    const id = seq++;
    const req: DialogRequest = {
      ...d,
      id,
      resolve: (r) => {
        useUi.setState((s) => ({ dialogs: s.dialogs.filter((x) => x.id !== id) }));
        resolve(r);
      },
    };
    useUi.setState((s) => ({ dialogs: [...s.dialogs, req] }));
  });
}

export async function confirmDialog(title: string, message: ReactNode, ok = 'OK', danger = false): Promise<boolean> {
  const r = await showDialog({
    title,
    message,
    buttons: [
      { label: 'Cancel', value: 'cancel' },
      { label: ok, value: 'ok', primary: !danger, danger },
    ],
  });
  return r.button === 'ok';
}

export async function promptDialog(title: string, label: string, value: string, selectStem = false): Promise<string | null> {
  const r = await showDialog({
    title,
    input: { value, label, selectStem },
    buttons: [
      { label: 'Cancel', value: 'cancel' },
      { label: 'OK', value: 'ok', primary: true },
    ],
  });
  return r.button === 'ok' ? (r.input ?? '').trim() : null;
}
