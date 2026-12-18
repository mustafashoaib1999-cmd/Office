/**
 * In-memory platform used by unit tests and when the UI runs in a plain browser
 * (e.g. `npm run dev` for UI work). Files live in a Map keyed by path.
 */
import { basename, dirname, join, stem, extname } from '../core/path';
import type { Platform, RecentFile, RecoverySnapshot, FileStat, AppInfo } from './types';

export interface MemoryPlatform extends Platform {
  files: Map<string, { data: Uint8Array; modified: number }>;
  /** Queue answers for the next open/save dialogs (null = user cancelled). */
  queueDialog(answer: string | string[] | null): void;
  /** Files the next takeLaunchFiles() returns (tests). */
  launchFiles: string[];
  /** Simulate the OS handing files to the running app (tests). */
  handOver(paths: string[]): void;
}

export function createMemoryPlatform(): MemoryPlatform {
  const files = new Map<string, { data: Uint8Array; modified: number }>();
  const settings = new Map<string, unknown>();
  let recents: RecentFile[] = [];
  const recovery = new Map<string, { snap: RecoverySnapshot; data: Uint8Array }>();
  const dialogQueue: (string | string[] | null)[] = [];
  const openHandlers = new Set<(paths: string[]) => void>();
  let tick = Date.now();
  const now = () => ++tick;

  const stat = (path: string): FileStat => {
    const f = files.get(path);
    return f
      ? { exists: true, size: f.data.length, modified: f.modified, readonly: false, isDir: false }
      : { exists: false, size: 0, modified: 0, readonly: false, isDir: false };
  };
  const need = (path: string) => {
    const f = files.get(path);
    if (!f) throw new Error(`File error: No such file: ${path}`);
    return f;
  };

  const browserPick = (multiple: boolean, accept: string): Promise<string[] | null> =>
    new Promise((resolve) => {
      if (typeof document === 'undefined') return resolve(null);
      const input = document.createElement('input');
      input.type = 'file';
      input.multiple = multiple;
      input.accept = accept;
      input.onchange = async () => {
        const out: string[] = [];
        for (const f of Array.from(input.files ?? [])) {
          const p = `/memory/${f.name}`;
          files.set(p, { data: new Uint8Array(await f.arrayBuffer()), modified: now() });
          out.push(p);
        }
        resolve(out.length ? out : null);
      };
      input.oncancel = () => resolve(null);
      input.click();
    });

  const p: MemoryPlatform = {
    kind: 'memory',
    files,
    queueDialog: (a) => void dialogQueue.push(a),
    appInfo: async (): Promise<AppInfo> => ({
      version: '0.1.0-browser',
      platform: 'browser',
      dataDir: '/memory/.qalam',
      documentsDir: '/memory',
    }),

    settingsGetAll: async () => Object.fromEntries(settings),
    settingsSet: async (k, v) => void settings.set(k, structuredClone(v)),

    recentList: async (limit = 100) =>
      [...recents]
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.openedAt - a.openedAt)
        .slice(0, limit),
    recentAdd: async (file, keep) => {
      const existing = recents.find((r) => r.path === file.path);
      recents = recents.filter((r) => r.path !== file.path);
      recents.push({ ...file, openedAt: now(), pinned: existing?.pinned ?? false });
      const unpinned = recents.filter((r) => !r.pinned).sort((a, b) => b.openedAt - a.openedAt);
      const drop = new Set(unpinned.slice(Math.max(1, keep)).map((r) => r.path));
      recents = recents.filter((r) => !drop.has(r.path));
    },
    recentRemove: async (path) => void (recents = recents.filter((r) => r.path !== path)),
    recentPin: async (path, pinned) =>
      void (recents = recents.map((r) => (r.path === path ? { ...r, pinned } : r))),
    recentClear: async (all) => void (recents = all ? [] : recents.filter((r) => r.pinned)),

    readFile: async (path) => need(path).data.slice(),
    writeFile: async (path, data) => {
      files.set(path, { data: data.slice(), modified: now() });
      return stat(path);
    },
    statFile: async (path) => stat(path),
    renameFile: async (path, newName) => {
      if (/[\\/:*?"<>|]/.test(newName) || !newName.trim()) throw new Error(`'${newName}' is not a valid file name`);
      const to = join(dirname(path), newName);
      if (files.has(to)) throw new Error(`A file named '${newName}' already exists`);
      files.set(to, need(path));
      files.delete(path);
      recents = recents.map((r) => (r.path === path ? { ...r, path: to, name: newName } : r));
      return to;
    },
    duplicateFile: async (path) => {
      const src = need(path);
      const ext = extname(path) ? `.${extname(path)}` : '';
      for (let n = 1; n < 1000; n++) {
        const cand = join(dirname(path), `${stem(path)}${n === 1 ? ' (copy)' : ` (copy ${n})`}${ext}`);
        if (!files.has(cand)) {
          files.set(cand, { data: src.data.slice(), modified: now() });
          return cand;
        }
      }
      throw new Error('Too many copies');
    },
    trashFile: async (path) => {
      need(path);
      files.delete(path);
      recents = recents.filter((r) => r.path !== path);
    },

    recoverySave: async (meta, data) => {
      const snap: RecoverySnapshot = { ...meta, snapshotPath: `/memory/.qalam/recovery/${meta.id}.snap`, savedAt: now() };
      recovery.set(meta.id, { snap, data: data.slice() });
      return snap;
    },
    recoveryList: async () => [...recovery.values()].map((r) => r.snap).sort((a, b) => b.savedAt - a.savedAt),
    recoveryRead: async (id) => {
      const r = recovery.get(id);
      if (!r) throw new Error('Recovery snapshot not found');
      return r.data.slice();
    },
    recoveryDiscard: async (id) => void recovery.delete(id),

    async openDialog(opts) {
      if (dialogQueue.length) {
        const a = dialogQueue.shift()!;
        return a == null ? null : Array.isArray(a) ? a : [a];
      }
      const accept = (opts.filters ?? []).flatMap((f) => f.extensions.map((e) => `.${e}`)).join(',');
      return browserPick(!!opts.multiple, accept);
    },
    async saveDialog(opts) {
      if (dialogQueue.length) {
        const a = dialogQueue.shift()!;
        return Array.isArray(a) ? a[0] : a;
      }
      if (typeof window === 'undefined' || typeof window.prompt !== 'function') return null;
      const name = window.prompt('Save as (browser preview — stored in memory only):', basename(opts.defaultPath ?? 'Untitled'));
      return name ? `/memory/${basename(name)}` : null;
    },

    onCloseRequested(handler) {
      const fn = (e: BeforeUnloadEvent) => {
        // Browsers cannot await async handlers; warn when anything is dirty.
        void handler;
        if ((window as unknown as { __tesseraDirty?: boolean }).__tesseraDirty) {
          e.preventDefault();
          e.returnValue = '';
        }
      };
      if (typeof window !== 'undefined') window.addEventListener('beforeunload', fn);
      return () => typeof window !== 'undefined' && window.removeEventListener('beforeunload', fn);
    },
    setWindowTitle(title) {
      if (typeof document !== 'undefined') document.title = title;
    },
    launchFiles: [],
    async takeLaunchFiles() {
      const f = p.launchFiles;
      p.launchFiles = [];
      return f;
    },
    onOpenFiles(handler) {
      openHandlers.add(handler);
      return () => openHandlers.delete(handler);
    },
    handOver(paths) {
      openHandlers.forEach((h) => h(paths));
    },
  };
  // Browser preview tests only: files and launch arguments set before the app starts, to
  // simulate opening a file from the file manager.
  const seed = typeof window !== 'undefined' ? (window as unknown as { __tesseraSeed?: { files?: Record<string, number[]>; launch?: string[] } }).__tesseraSeed : undefined;
  if (seed) {
    for (const [path, bytes] of Object.entries(seed.files ?? {})) files.set(path, { data: new Uint8Array(bytes), modified: now() });
    p.launchFiles = seed.launch ?? [];
    // Let browser tests read back what was saved.
    (window as unknown as { __tesseraFiles?: typeof files }).__tesseraFiles = files;
  }
  return p;
}
