import type { DocKind } from '../core/fileTypes';

/**
 * Each module supplies an adapter that owns its in-memory documents (editor instances,
 * workbook models, PDF handles) keyed by session id.
 */
export interface ModuleAdapter {
  kind: DocKind;
  /** Format used for new documents and recovery snapshots. */
  defaultFormat: string;
  createBlank(id: string): void;
  /** Parse file bytes into a document. Throws with a readable message on failure. */
  load(id: string, data: Uint8Array, format: string): void | Promise<void>;
  serialize(id: string, format: string): Uint8Array | Promise<Uint8Array>;
  /** Lossless snapshot used for crash recovery (may differ from the user's format). */
  snapshot(id: string): { format: string; data: Uint8Array } | Promise<{ format: string; data: Uint8Array }>;
  dispose(id: string): void;
  /** The bytes from the last serialize() are now the file on disk (not called for copies). */
  saved?(id: string, data: Uint8Array): void;
  /**
   * Before saving over the original file: a warning about changes that can't be taken back
   * (for example deleted pages), or null. Auto-save never overwrites a file when there is one.
   */
  overwriteWarning?(id: string): string | null;
  /** Return keyboard focus to the document (after a dialog closes). */
  focus?(id: string): void;
}

const adapters = new Map<DocKind, ModuleAdapter>();

export function registerAdapter(a: ModuleAdapter): void {
  adapters.set(a.kind, a);
}

export function getAdapter(kind: DocKind): ModuleAdapter | undefined {
  return adapters.get(kind);
}

export function clearAdapters(): void {
  adapters.clear();
}
