import { create } from 'zustand';
import type { DocKind } from '../core/fileTypes';
import type { RecentFile, RecoverySnapshot } from '../platform';

export type ModuleId = 'home' | DocKind | 'settings';

export interface DocSession {
  id: string;
  kind: DocKind;
  title: string;
  /** Absolute path, or null for a document that has never been saved. */
  path: string | null;
  /** Format the document is saved as (file extension, lower case). */
  format: string;
  dirty: boolean;
  /** Increments on every edit; used to detect edits that happened during a save. */
  revision: number;
  savedRevision: number;
  lastSavedAt: number | null;
  lastRecoveryAt: number | null;
  readOnly: boolean;
  saving: boolean;
  /** Modification time of the file when it was opened or last saved, to notice changes made by other apps. */
  diskModified?: number;
}

interface WorkspaceState {
  module: ModuleId;
  docs: DocSession[];
  /** Active document per module, so switching modules returns to the same tab. */
  activeByKind: Partial<Record<DocKind, string>>;
  recents: RecentFile[];
  recovery: RecoverySnapshot[];
  setModule(m: ModuleId): void;
  addDoc(d: DocSession): void;
  updateDoc(id: string, patch: Partial<DocSession>): void;
  removeDoc(id: string): void;
  activate(id: string): void;
  markEdited(id: string): void;
}

export const useWorkspace = create<WorkspaceState>((set, get) => ({
  module: 'home',
  docs: [],
  activeByKind: {},
  recents: [],
  recovery: [],
  setModule: (module) => set({ module }),
  addDoc: (d) =>
    set((s) => ({ docs: [...s.docs, d], activeByKind: { ...s.activeByKind, [d.kind]: d.id }, module: d.kind })),
  updateDoc: (id, patch) => set((s) => ({ docs: s.docs.map((d) => (d.id === id ? { ...d, ...patch } : d)) })),
  removeDoc: (id) =>
    set((s) => {
      const idx = s.docs.findIndex((d) => d.id === id);
      if (idx < 0) return s;
      const doc = s.docs[idx];
      const docs = s.docs.filter((d) => d.id !== id);
      const activeByKind = { ...s.activeByKind };
      if (activeByKind[doc.kind] === id) {
        const sameKind = docs.filter((d) => d.kind === doc.kind);
        // Prefer the tab that was to the right, like Office does.
        const next = sameKind.find((d) => s.docs.indexOf(d) > idx) ?? sameKind[sameKind.length - 1];
        if (next) activeByKind[doc.kind] = next.id;
        else delete activeByKind[doc.kind];
      }
      return { docs, activeByKind };
    }),
  activate: (id) => {
    const d = get().docs.find((x) => x.id === id);
    if (d) set((s) => ({ module: d.kind, activeByKind: { ...s.activeByKind, [d.kind]: id } }));
  },
  markEdited: (id) =>
    set((s) => ({
      docs: s.docs.map((d) => (d.id === id ? { ...d, revision: d.revision + 1, dirty: true } : d)),
    })),
}));

export function activeDoc(): DocSession | null {
  const s = useWorkspace.getState();
  if (s.module !== 'docs' && s.module !== 'grid' && s.module !== 'reader' && s.module !== 'slides') return null;
  const id = s.activeByKind[s.module];
  return s.docs.find((d) => d.id === id) ?? null;
}

export function useActiveDoc(): DocSession | null {
  return useWorkspace((s) => {
    if (s.module !== 'docs' && s.module !== 'grid' && s.module !== 'reader' && s.module !== 'slides') return null;
    const id = s.activeByKind[s.module];
    return s.docs.find((d) => d.id === id) ?? null;
  });
}
