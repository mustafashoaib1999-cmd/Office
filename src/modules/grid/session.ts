import { create } from 'zustand';
import { Book } from './engine';
import { type Range, norm, MAX_ROWS, MAX_COLS, mergeAt, expandForMerges } from './model';
import { useWorkspace } from '../../state/workspace';
import { bumpTick } from '../../state/tick';

/** Selection: the active cell plus the selected range; `focus` is the moving corner for Shift+arrows. */
export interface Selection {
  r: number;
  c: number;
  range: Range;
  focus: { r: number; c: number };
}

export interface GridSession {
  id: string;
  book: Book;
  /** Selection per sheet, so switching sheets keeps each sheet's place. */
  sel: Selection[];
  scroll: { x: number; y: number }[];
  unsub: () => void;
}

const sessions = new Map<string, GridSession>();

export const cellSel = (r: number, c: number): Selection => ({ r, c, range: { r1: r, c1: c, r2: r, c2: c }, focus: { r, c } });

export function createSession(id: string, book: Book): GridSession {
  sessions.get(id)?.unsub();
  sessions.get(id)?.book.destroy();
  const s: GridSession = {
    id,
    book,
    sel: book.sheets.map(() => cellSel(0, 0)),
    scroll: book.sheets.map(() => ({ x: 0, y: 0 })),
    unsub: () => {},
  };
  let first = true;
  s.unsub = book.subscribe((edited) => {
    // Sheets can be added/removed: keep per-sheet state arrays in step.
    while (s.sel.length < book.sheets.length) s.sel.push(cellSel(0, 0));
    while (s.scroll.length < book.sheets.length) s.scroll.push({ x: 0, y: 0 });
    if (!first && edited) useWorkspace.getState().markEdited(id);
    bumpTick();
  });
  first = false;
  sessions.set(id, s);
  return s;
}

export function getSession(id: string | null | undefined): GridSession | undefined {
  return id ? sessions.get(id) : undefined;
}

export function disposeSession(id: string) {
  const s = sessions.get(id);
  if (!s) return;
  s.unsub();
  s.book.destroy();
  sessions.delete(id);
}

export function activeSession(): GridSession | undefined {
  return getSession(useWorkspace.getState().activeByKind.grid);
}

export function sel(s: GridSession): Selection {
  return s.sel[s.book.active] ?? cellSel(0, 0);
}

export function setSel(s: GridSession, next: Selection) {
  const meta = s.book.sheets[s.book.active];
  const r = Math.max(0, Math.min(MAX_ROWS - 1, next.r));
  const c = Math.max(0, Math.min(MAX_COLS - 1, next.c));
  // A merged area is always selected whole.
  const range = expandForMerges(meta, norm(next.range));
  s.sel[s.book.active] = { ...next, r, c, range };
  useGridView.getState().bump();
  bumpTick();
}

/** Select one cell (snapping into a merge's top-left). */
export function selectCell(s: GridSession, r: number, c: number) {
  const m = mergeAt(s.book.sheets[s.book.active], r, c);
  if (m) return setSel(s, { r: m.r1, c: m.c1, range: m, focus: { r: m.r1, c: m.c1 } });
  setSel(s, cellSel(r, c));
}

/** Extend the selection from the active cell to (r, c). */
export function extendTo(s: GridSession, r: number, c: number) {
  const cur = sel(s);
  r = Math.max(0, Math.min(MAX_ROWS - 1, r));
  c = Math.max(0, Math.min(MAX_COLS - 1, c));
  setSel(s, { ...cur, range: { r1: cur.r, c1: cur.c, r2: r, c2: c }, focus: { r, c } });
}

export interface Editing {
  id: string;
  sheet: number;
  r: number;
  c: number;
  text: string;
  /** 'enter': started by typing (arrows commit). 'edit': F2/double-click (arrows move the caret). */
  mode: 'enter' | 'edit';
  /** Where the user is typing. */
  from: 'cell' | 'bar';
  /** Reference inserted by pointing, replaced on the next pick. */
  ref: { start: number; end: number; anchor: { r: number; c: number } } | null;
  caret: number;
}

export interface Clip {
  id: string;
  sheet: number;
  range: Range;
  cut: boolean;
}

interface GridView {
  zoom: number;
  fill: string;
  color: string;
  border: string;
  showFormulas: boolean;
  headings: boolean;
  editing: Editing | null;
  clip: Clip | null;
  find: null | 'find' | 'replace';
  painter: { style: Record<string, unknown> | undefined } | null;
  /** Bumped when selection changes so the canvas redraws. */
  v: number;
  bump(): void;
  set(p: Partial<Omit<GridView, 'set' | 'bump' | 'zoomBy'>>): void;
  zoomBy(d: number): void;
}

export const useGridView = create<GridView>((set, get) => ({
  zoom: 100,
  fill: '#FFF2CC',
  color: '#C00000',
  border: 'all',
  showFormulas: false,
  headings: true,
  editing: null,
  clip: null,
  find: null,
  painter: null,
  v: 0,
  bump: () => set((s) => ({ v: s.v + 1 })),
  set: (p) => set(p),
  zoomBy: (d) => set({ zoom: Math.min(400, Math.max(10, get().zoom + d)) }),
}));

/** Characters after which typing a reference (by clicking or arrows) is allowed in a formula. */
export function canPointAt(text: string, caret: number): boolean {
  if (!text.startsWith('=')) return false;
  const before = text.slice(0, caret).trimEnd();
  return /[=(,+\-*/^&<>:;]$/.test(before);
}
