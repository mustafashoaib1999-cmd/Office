/** Annotation tools and editing actions for the PDF viewer. */
import { create } from 'zustand';
import { useWorkspace } from '../../state/workspace';
import { toast } from '../../state/ui';
import {
  annotsOf,
  HIGHLIGHT_COLORS,
  mergeLineRects,
  newAnnotId,
  NOTE_COLOR,
  NOTE_SIZE,
  useAnnots,
  type Annot,
} from './annotations';
import { loadPdf } from './pdf';
import { extractAnnotsAsync, writeAnnotsAsync } from './annotClient';
import { CSS_PER_PT, getReaderDoc, replaceDisplay, useReader, viewOf, type ReaderDoc } from './session';

export type Tool = 'select' | 'highlight' | 'note';

interface AnnotUi {
  tool: Tool;
  color: string;
  /** Selected annotation (shows its menu or note editor). */
  open: { doc: string; id: string } | null;
  set(p: Partial<Omit<AnnotUi, 'set'>>): void;
}
export const useAnnotUi = create<AnnotUi>((set) => ({
  tool: 'select',
  color: HIGHLIGHT_COLORS[0].value,
  open: null,
  set: (p) => set(p),
}));

// ------------------------------------------------------------------ loading / saving
/** Read the document's highlights and notes in the background after it opens. */
export async function initAnnots(id: string): Promise<void> {
  const d = getReaderDoc(id);
  if (!d) return;
  useAnnots.getState().setEditable(id, 'pending');
  const ex = await extractAnnotsAsync(d.bytes);
  if (!getReaderDoc(id)) return;
  useAnnots.getState().set(id, ex.annots);
  useAnnots.getState().setEditable(id, ex.editable);
  if (ex.display !== d.bytes) {
    try {
      const pdf = await loadPdf(ex.display, async () => null);
      if (getReaderDoc(id)) await replaceDisplay(d, pdf);
      else void pdf.loadingTask.destroy();
    } catch (e) {
      console.error('could not prepare the PDF for annotation', e);
    }
  }
}

/** Bytes to save: the original file with the current highlights and notes. */
export async function annotatedBytes(d: ReaderDoc): Promise<Uint8Array> {
  if (useAnnots.getState().editable[d.id] !== true) return d.bytes;
  const out = await writeAnnotsAsync(d.bytes, annotsOf(d.id));
  d.bytes = out;
  d.pending = null;
  return out;
}

let pendingTimer = 0;
function changed(docId: string) {
  useWorkspace.getState().markEdited(docId);
  // Prepare the annotated file in the background so crash recovery keeps the annotations.
  clearTimeout(pendingTimer);
  pendingTimer = window.setTimeout(async () => {
    const d = getReaderDoc(docId);
    if (!d) return;
    try {
      d.pending = await writeAnnotsAsync(d.bytes, annotsOf(docId));
    } catch {
      d.pending = null;
    }
  }, 1500);
}

function canEdit(docId: string): boolean {
  const e = useAnnots.getState().editable[docId];
  if (e === true) return true;
  if (e === 'pending') toast('info', 'Getting the PDF ready…', 'Try again in a moment.');
  else toast('warning', "This PDF can't be annotated", 'Password-protected PDFs can be read but not changed.');
  return false;
}

export function updateAnnots(docId: string, fn: (list: Annot[]) => Annot[]): void {
  useAnnots.getState().set(docId, fn(annotsOf(docId)));
  changed(docId);
}

export function patchAnnot(docId: string, id: string, p: Partial<Annot>): void {
  updateAnnots(docId, (l) => l.map((a) => (a.id === id ? { ...a, ...p, modified: Date.now() } : a)));
}

export function deleteAnnot(docId: string, id: string): void {
  updateAnnots(docId, (l) => l.filter((a) => a.id !== id));
  const ui = useAnnotUi.getState();
  if (ui.open?.id === id) ui.set({ open: null });
}

// ------------------------------------------------------------------ coordinates
/** pdf.js viewport of a page as it is shown now. */
export function viewportOf(d: ReaderDoc, page: number, zoom?: number, rotation?: number) {
  const v = viewOf(d.id);
  const p = d.pages[page];
  if (!v || !p) return null;
  return p.getViewport({ scale: (zoom ?? v.zoom) * CSS_PER_PT, rotation: (d.baseRotation[page] + (rotation ?? v.rotation)) % 360 });
}

/** PDF rectangle → [left, top, width, height] in CSS px within the page box. */
export function toScreen(d: ReaderDoc, page: number, r: number[], zoom?: number, rotation?: number): [number, number, number, number] | null {
  const vp = viewportOf(d, page, zoom, rotation);
  if (!vp) return null;
  const [x1, y1] = vp.convertToViewportPoint(r[0], r[1]) as number[];
  const [x2, y2] = vp.convertToViewportPoint(r[2], r[3]) as number[];
  return [Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)];
}

/** Point in CSS px within the page box → PDF coordinates. */
export function toPdf(d: ReaderDoc, page: number, x: number, y: number): [number, number] | null {
  const vp = viewportOf(d, page);
  if (!vp) return null;
  const [px, py] = vp.convertToPdfPoint(x, y) as number[];
  return [px, py];
}

// ------------------------------------------------------------------ creating
/** Turn the current text selection into a highlight. Returns false when nothing is selected. */
export function highlightSelection(docId: string, color = useAnnotUi.getState().color): boolean {
  const d = getReaderDoc(docId);
  const sel = window.getSelection();
  if (!d || !sel || sel.isCollapsed || !sel.rangeCount) return false;
  const pageEls = [...document.querySelectorAll<HTMLElement>('.reader-scroll .pdf-page')];
  const byPage = new Map<number, number[][]>();
  for (let r = 0; r < sel.rangeCount; r++) {
    for (const rect of sel.getRangeAt(r).getClientRects()) {
      if (rect.width < 1 || rect.height < 1) continue;
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const el = pageEls.find((p) => {
        const b = p.getBoundingClientRect();
        return cx >= b.left && cx <= b.right && cy >= b.top && cy <= b.bottom;
      });
      if (!el) continue;
      const page = Number(el.dataset.page) - 1;
      const b = el.getBoundingClientRect();
      if (!byPage.has(page)) byPage.set(page, []);
      byPage.get(page)!.push([rect.left - b.left, rect.top - b.top, rect.right - b.left, rect.bottom - b.top]);
    }
  }
  if (!byPage.size) return false;
  if (!canEdit(docId)) return true;
  const made: Annot[] = [];
  for (const [page, rects] of byPage) {
    const pdfRects = mergeLineRects(rects)
      .map(([l, t, r, b]) => {
        const a = toPdf(d, page, l, t);
        const c = toPdf(d, page, r, b);
        if (!a || !c) return null;
        return [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[0], c[0]), Math.max(a[1], c[1])];
      })
      .filter((x): x is number[] => !!x);
    if (pdfRects.length) made.push({ id: newAnnotId(), kind: 'highlight', page, color, text: '', rects: pdfRects, modified: Date.now() });
  }
  if (!made.length) return false;
  updateAnnots(docId, (l) => [...l, ...made]);
  sel.removeAllRanges();
  return true;
}

/** Add a sticky note at a point on a page (CSS px within the page box) and open it for typing. */
export function addNote(docId: string, page: number, x: number, y: number): void {
  const d = getReaderDoc(docId);
  if (!d || !canEdit(docId)) return;
  const p = toPdf(d, page, x, y);
  if (!p) return;
  const a: Annot = { id: newAnnotId(), kind: 'note', page, color: NOTE_COLOR, text: '', x: p[0] - NOTE_SIZE / 2, y: p[1] + NOTE_SIZE / 2, modified: Date.now() };
  updateAnnots(docId, (l) => [...l, a]);
  useAnnotUi.getState().set({ open: { doc: docId, id: a.id }, tool: 'select' });
}

/** Add a note at the middle of the visible part of the current page. */
export function addNoteHere(docId: string): void {
  const d = getReaderDoc(docId);
  const v = viewOf(docId);
  if (!d || !v) return;
  const el = document.querySelector<HTMLElement>(`.reader-scroll .pdf-page[data-page="${v.page + 1}"]`);
  const scroll = document.querySelector<HTMLElement>('.reader-scroll');
  if (!el || !scroll) return;
  const b = el.getBoundingClientRect();
  const s = scroll.getBoundingClientRect();
  const y = Math.max(40, Math.min(b.height - 40, (Math.max(b.top, s.top) + Math.min(b.bottom, s.bottom)) / 2 - b.top));
  addNote(docId, v.page, b.width - 60, y);
}

export const activeDocId = () => {
  const ws = useWorkspace.getState();
  return ws.module === 'reader' ? ws.activeByKind.reader : undefined;
};

/** Keep the tool state tidy when documents close. */
useReader.subscribe((s) => {
  const open = useAnnotUi.getState().open;
  if (open && !s.views[open.doc]) useAnnotUi.getState().set({ open: null });
});
