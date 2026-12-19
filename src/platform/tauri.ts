import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { listen } from '@tauri-apps/api/event';
import { open, save } from '@tauri-apps/plugin-dialog';
import type { Platform, RecentFile, RecoverySnapshot, FileStat, AppInfo } from './types';

const enc = (s: string) => encodeURIComponent(s);

async function bytes(cmd: string, args: Record<string, unknown>): Promise<Uint8Array> {
  const res = await invoke<ArrayBuffer | number[]>(cmd, args);
  return res instanceof ArrayBuffer ? new Uint8Array(res) : new Uint8Array(res);
}

export function createTauriPlatform(): Platform {
  return {
    kind: 'tauri',
    appInfo: () => invoke<AppInfo>('app_info'),

    settingsGetAll: () => invoke('settings_get_all'),
    settingsSet: (key, value) => invoke('settings_set', { key, value }),

    recentList: (limit) => invoke<RecentFile[]>('recent_list', { limit }),
    recentAdd: (file, keep) => invoke('recent_add', { file: { ...file, openedAt: 0, pinned: false }, keep }),
    recentRemove: (path) => invoke('recent_remove', { path }),
    recentPin: (path, pinned) => invoke('recent_pin', { path, pinned }),
    recentClear: (includePinned) => invoke('recent_clear', { includePinned }),

    readFile: (path) => bytes('file_read', { path }),
    writeFile: (path, data) =>
      invoke<FileStat>('file_write', data, { headers: { 'x-path': enc(path) } }),
    statFile: (path) => invoke<FileStat>('file_stat', { path }),
    renameFile: (path, newName) => invoke<string>('file_rename', { path, newName }),
    duplicateFile: (path) => invoke<string>('file_duplicate', { path }),
    trashFile: (path) => invoke('file_trash', { path }),

    recoverySave: (meta, data) =>
      invoke<RecoverySnapshot>('recovery_save', data, {
        headers: {
          'x-id': enc(meta.id),
          'x-name': enc(meta.name),
          'x-kind': enc(meta.kind),
          'x-format': enc(meta.format),
          'x-original': enc(meta.originalPath ?? ''),
        },
      }),
    recoveryList: () => invoke<RecoverySnapshot[]>('recovery_list'),
    recoveryRead: (id) => bytes('recovery_read', { id }),
    recoveryDiscard: (id) => invoke('recovery_discard', { id }),

    async openDialog(opts) {
      const r = await open({ ...opts, multiple: opts.multiple ?? false, directory: opts.directory ?? false });
      if (r == null) return null;
      return Array.isArray(r) ? r : [r];
    },
    saveDialog: (opts) => save(opts),

    onCloseRequested(handler) {
      const win = getCurrentWindow();
      let unlisten: (() => void) | null = null;
      let disposed = false;
      win
        .onCloseRequested(async (event) => {
          // Tauri destroys the window after this handler unless we prevent it,
          // so only block closing when the user cancelled (e.g. unsaved changes).
          let allow = true;
          try {
            allow = await handler();
          } catch (e) {
            console.error('close handler failed; closing anyway', e);
          }
          if (!allow) event.preventDefault();
        })
        .then((u) => (disposed ? u() : (unlisten = u)));
      return () => {
        disposed = true;
        unlisten?.();
      };
    },
    setWindowTitle(title) {
      getCurrentWindow().setTitle(title).catch(() => {});
    },
    takeLaunchFiles() {
      return invoke<string[]>('launch_files_take');
    },
    async setFullscreen(on) {
      await getCurrentWindow().setFullscreen(on);
    },
    onNativePinch(handler) {
      let un: (() => void) | null = null;
      let disposed = false;
      listen<{ phase: 'begin' | 'change' | 'end'; scale: number; x: number; y: number }>('pinch', (e) => handler(e.payload))
        .then((u) => (disposed ? u() : (un = u)))
        .catch((e) => console.error(e));
      return () => {
        disposed = true;
        un?.();
      };
    },
    onOpenFiles(handler) {
      const unlisteners: (() => void)[] = [];
      let disposed = false;
      const keep = (p: Promise<() => void>) =>
        p.then((u) => (disposed ? u() : unlisteners.push(u))).catch((e) => console.error(e));
      keep(listen<string[]>('open-files', (e) => handler(e.payload)));
      keep(
        getCurrentWebview().onDragDropEvent((e) => {
          if (e.payload.type === 'drop' && e.payload.paths.length) handler(e.payload.paths);
        }),
      );
      return () => {
        disposed = true;
        unlisteners.forEach((u) => u());
      };
    },
  };
}
