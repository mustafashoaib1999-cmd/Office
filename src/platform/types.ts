import type { DocKind } from '../core/fileTypes';

export interface AppInfo {
  version: string;
  platform: string;
  dataDir: string;
  documentsDir: string | null;
}

export interface RecentFile {
  path: string;
  name: string;
  kind: DocKind;
  source: 'local' | 'drive';
  driveFileId?: string | null;
  size?: number | null;
  openedAt: number;
  pinned: boolean;
}

export interface FileStat {
  exists: boolean;
  size: number;
  modified: number;
  readonly: boolean;
  isDir: boolean;
}

export interface RecoveryMeta {
  id: string;
  name: string;
  kind: DocKind;
  format: string;
  originalPath: string | null;
}

export interface RecoverySnapshot extends RecoveryMeta {
  snapshotPath: string;
  savedAt: number;
}

export interface DialogFilter {
  name: string;
  extensions: string[];
}

export interface OpenDialogOptions {
  title?: string;
  filters?: DialogFilter[];
  multiple?: boolean;
  directory?: boolean;
  defaultPath?: string;
}

export interface SaveDialogOptions {
  title?: string;
  filters?: DialogFilter[];
  defaultPath?: string;
}

/**
 * Everything the UI needs from the host. The Tauri implementation talks to Rust;
 * the memory implementation powers unit tests and browser previews.
 */
export interface Platform {
  readonly kind: 'tauri' | 'memory';
  appInfo(): Promise<AppInfo>;

  settingsGetAll(): Promise<Record<string, unknown>>;
  settingsSet(key: string, value: unknown): Promise<void>;

  recentList(limit?: number): Promise<RecentFile[]>;
  recentAdd(file: Omit<RecentFile, 'openedAt' | 'pinned'>, keep: number): Promise<void>;
  recentRemove(path: string): Promise<void>;
  recentPin(path: string, pinned: boolean): Promise<void>;
  recentClear(includePinned: boolean): Promise<void>;

  readFile(path: string): Promise<Uint8Array>;
  writeFile(path: string, data: Uint8Array): Promise<FileStat>;
  statFile(path: string): Promise<FileStat>;
  renameFile(path: string, newName: string): Promise<string>;
  duplicateFile(path: string): Promise<string>;
  trashFile(path: string): Promise<void>;

  recoverySave(meta: RecoveryMeta, data: Uint8Array): Promise<RecoverySnapshot>;
  recoveryList(): Promise<RecoverySnapshot[]>;
  recoveryRead(id: string): Promise<Uint8Array>;
  recoveryDiscard(id: string): Promise<void>;

  openDialog(opts: OpenDialogOptions): Promise<string[] | null>;
  saveDialog(opts: SaveDialogOptions): Promise<string | null>;

  /** Register a handler run when the user closes the window. Resolve true to allow closing. */
  onCloseRequested(handler: () => Promise<boolean>): () => void;
  setWindowTitle(title: string): void;

  /** Files the app was launched with ("Open with", double-clicking a document). Returned once. */
  takeLaunchFiles(): Promise<string[]>;
  /** Files handed over later: opened from the OS while running, or dropped on the window. */
  onOpenFiles(handler: (paths: string[]) => void): () => void;
  /** Touchpad pinches the web view does not deliver itself (Linux / WebKitGTK). */
  /** Make the app window full screen (slide show). Browsers use the Fullscreen API instead. */
  setFullscreen?(on: boolean): Promise<void>;
  onNativePinch?(handler: (p: { phase: 'begin' | 'change' | 'end'; scale: number; x: number; y: number }) => void): () => void;
}
