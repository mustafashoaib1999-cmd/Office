import { create } from 'zustand';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import { useWorkspace } from '../../state/workspace';
import { buildPageText, findInPages, type FindOptions, type Match, type PageText } from './pdf';

/** pdf.js page units are 1/72 inch; CSS pixels are 1/96 inch. */
export const CSS_PER_PT = 96 / 72;
export const PAGE_GAP = 14;
export const PAGE_PAD = 20;

export interface ReaderDoc {
  id: string;
  pdf: PDFDocumentProxy;
  /** The file as opened or last saved. */
  bytes: Uint8Array;
  /** Page objects of `pdf`, for converting between screen and PDF coordinates. */
  pages: PDFPageProxy[];
  /** The file with the current highlights and notes, prepared in the background for crash recovery. */
  pending: Uint8Array | null;
  /** Page sizes in CSS px at 100% zoom, with the page's own rotation applied. */
  sizes: { w: number; h: number }[];
  /** The page's own /Rotate value. */
  baseRotation: number[];
  texts: (PageText | null)[];
  textsReady: Promise<void> | null;
  title: string | null;
  /** pdf.js ids of the annotations from other tools that the file had when it was read. */
  otherRefs?: Set<string>;
  /** Encryption of the file as opened: whether it is encrypted, and what its author restricted. */
  protection?: { encrypted: boolean; restricted: boolean };
  /** Password typed to open the file (kept in memory only, to unlock it on request). */
  password?: string;
  /** Protection was removed with Unlock and not saved yet. */
  unlocked?: boolean;
}

const docs = new Map<string, ReaderDoc>();

/** Whether pdf.js found the file encrypted, and whether its permissions restrict anything. */
async function protectionOf(pdf: PDFDocumentProxy): Promise<{ encrypted: boolean; restricted: boolean }> {
  try {
    const info = (await pdf.getMetadata()).info as { EncryptFilterName?: string | null };
    const perms = await pdf.getPermissions();
    return { encrypted: !!info?.EncryptFilterName, restricted: !!perms };
  } catch {
    return { encrypted: false, restricted: false };
  }
}

/** Page objects and sizes of a parsed PDF. */
async function measure(pdf: PDFDocumentProxy) {
  const sizes: ReaderDoc['sizes'] = [];
  const baseRotation: number[] = [];
  const pageList: PDFPageProxy[] = [];
  // Page sizes are needed up front to lay out the scroll area; this is cheap (no rendering).
  const BATCH = 32;
  for (let i = 1; i <= pdf.numPages; i += BATCH) {
    const pages = await Promise.all(
      Array.from({ length: Math.min(BATCH, pdf.numPages - i + 1) }, (_, k) => pdf.getPage(i + k)),
    );
    for (const p of pages) {
      pageList.push(p);
      const vp = p.getViewport({ scale: CSS_PER_PT });
      sizes.push({ w: vp.width, h: vp.height });
      baseRotation.push(p.rotate);
    }
  }
  return { sizes, baseRotation, pageList };
}

export async function openReaderDoc(id: string, pdf: PDFDocumentProxy, bytes: Uint8Array): Promise<ReaderDoc> {
  const { sizes, baseRotation, pageList } = await measure(pdf);
  let title: string | null = null;
  try {
    const meta = await pdf.getMetadata();
    const t = (meta.info as { Title?: unknown })?.Title;
    if (typeof t === 'string' && t.trim()) title = t.trim();
  } catch {
    /* metadata is optional */
  }
  const protection = await protectionOf(pdf);
  const d: ReaderDoc = { id, pdf, bytes, pages: pageList, pending: null, sizes, baseRotation, texts: sizes.map(() => null), textsReady: null, title, protection };
  docs.set(id, d);
  useReader.getState().init(id);
  return d;
}

/**
 * The document's file changed (pages deleted, unlocked, undo): show `pdf` (made from `bytes`,
 * possibly without the annotations the viewer draws) with fresh page sizes and text.
 */
export async function replaceContent(d: ReaderDoc, pdf: PDFDocumentProxy, bytes: Uint8Array): Promise<void> {
  const { sizes, baseRotation, pageList } = await measure(pdf);
  const old = d.pdf;
  Object.assign(d, { pdf, bytes, pages: pageList, sizes, baseRotation, pending: null, texts: sizes.map(() => null), textsReady: null, protection: await protectionOf(pdf) });
  useReader.getState().patch(d.id, (v) => ({
    rev: v.rev + 1,
    page: Math.min(v.page, sizes.length - 1),
    selPages: [],
    find: { ...v.find, matches: [], index: -1 },
  }));
  setTimeout(() => void old.loadingTask.destroy(), 1000);
}

/** Show different bytes for the same document (used to hide annotations the viewer draws itself). */
export async function replaceDisplay(d: ReaderDoc, pdf: PDFDocumentProxy): Promise<void> {
  const pages: PDFPageProxy[] = [];
  for (let i = 1; i <= pdf.numPages; i++) pages.push(await pdf.getPage(i));
  const old = d.pdf;
  d.pdf = pdf;
  d.pages = pages;
  useReader.getState().patch(d.id, (v) => ({ rev: v.rev + 1 }));
  setTimeout(() => void old.loadingTask.destroy(), 1000);
}

export function getReaderDoc(id: string | undefined): ReaderDoc | undefined {
  return id ? docs.get(id) : undefined;
}

export function activeReaderDoc(): ReaderDoc | undefined {
  const ws = useWorkspace.getState();
  return ws.module === 'reader' ? getReaderDoc(ws.activeByKind.reader) : undefined;
}

export function disposeReaderDoc(id: string): void {
  const d = docs.get(id);
  if (!d) return;
  docs.delete(id);
  void d.pdf.loadingTask.destroy();
  useReader.getState().drop(id);
}

export async function pageText(d: ReaderDoc, i: number): Promise<PageText> {
  const have = d.texts[i];
  if (have) return have;
  const page = await d.pdf.getPage(i + 1);
  const tc = await page.getTextContent();
  const t = buildPageText(tc.items.filter((x): x is { str: string; hasEOL: boolean } & typeof x => 'str' in x));
  d.texts[i] = t;
  return t;
}

/** Extract the text of every page (once), so the whole document can be searched. */
export function loadAllText(d: ReaderDoc): Promise<void> {
  d.textsReady ??= (async () => {
    for (let i = 0; i < d.sizes.length; i++) await pageText(d, i);
  })();
  return d.textsReady;
}

/** Display size of page i at the given zoom and extra rotation. */
export function pageBox(d: ReaderDoc, i: number, zoom: number, rotation: number): { w: number; h: number } {
  const s = d.sizes[i];
  const swap = rotation % 180 !== 0;
  return { w: (swap ? s.h : s.w) * zoom, h: (swap ? s.w : s.h) * zoom };
}

/** Top offset of each page in the scroll area, plus the total height. */
export function pageTops(d: ReaderDoc, zoom: number, rotation: number): { tops: number[]; total: number } {
  const tops: number[] = [];
  let y = PAGE_PAD;
  for (let i = 0; i < d.sizes.length; i++) {
    tops.push(y);
    y += pageBox(d, i, zoom, rotation).h + PAGE_GAP;
  }
  return { tops, total: y - PAGE_GAP + PAGE_PAD };
}

/** Index of the page shown at scroll position y (the page under the upper third of the view). */
export function pageAt(tops: number[], y: number): number {
  let lo = 0;
  let hi = tops.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (tops[mid] <= y) lo = mid;
    else hi = mid - 1;
  }
  return Math.max(0, lo);
}

export type Fit = 'width' | 'page' | null;

export interface FindState {
  open: boolean;
  query: string;
  opts: FindOptions;
  matches: Match[];
  index: number;
  busy: boolean;
}

export interface ReaderView {
  zoom: number;
  fit: Fit;
  /** Extra rotation chosen by the user (0, 90, 180, 270). */
  rotation: number;
  page: number;
  thumbs: boolean;
  /** Comments panel shown. */
  comments: boolean;
  /** Pages selected in the thumbnails (0-based), for deleting. */
  selPages: number[];
  find: FindState;
  /** Bumped when the displayed PDF is replaced, so pages render again. */
  rev: number;
  /** Requested scroll target; the viewer consumes it. */
  goto: { page: number; seq: number; match?: Match } | null;
}

const NEW_VIEW: ReaderView = {
  zoom: 1,
  fit: 'width',
  rotation: 0,
  page: 0,
  thumbs: true,
  comments: false,
  selPages: [],
  rev: 0,
  find: { open: false, query: '', opts: {}, matches: [], index: -1, busy: false },
  goto: null,
};

interface ReaderStore {
  views: Record<string, ReaderView>;
  init(id: string): void;
  drop(id: string): void;
  patch(id: string, p: Partial<ReaderView> | ((v: ReaderView) => Partial<ReaderView>)): void;
}

let seq = 0;

export const useReader = create<ReaderStore>((set) => ({
  views: {},
  init: (id) => set((s) => ({ views: { ...s.views, [id]: { ...NEW_VIEW, find: { ...NEW_VIEW.find } } } })),
  drop: (id) =>
    set((s) => {
      const views = { ...s.views };
      delete views[id];
      return { views };
    }),
  patch: (id, p) =>
    set((s) => {
      const v = s.views[id];
      if (!v) return s;
      return { views: { ...s.views, [id]: { ...v, ...(typeof p === 'function' ? p(v) : p) } } };
    }),
}));

export const viewOf = (id: string): ReaderView | undefined => useReader.getState().views[id];

export const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];

export function stepZoom(zoom: number, dir: 1 | -1): number {
  if (dir > 0) return ZOOM_STEPS.find((z) => z > zoom + 0.001) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1];
  return [...ZOOM_STEPS].reverse().find((z) => z < zoom - 0.001) ?? ZOOM_STEPS[0];
}

export function goToPage(id: string, page: number, match?: Match): void {
  const d = getReaderDoc(id);
  if (!d) return;
  const p = Math.max(0, Math.min(d.sizes.length - 1, page));
  useReader.getState().patch(id, { page: p, goto: { page: p, seq: ++seq, match } });
}

/** Run a search over the whole document and select the first result at or after the current page. */
export async function runFind(id: string, query: string, opts: FindOptions): Promise<void> {
  const d = getReaderDoc(id);
  if (!d) return;
  const patchFind = (f: Partial<FindState>) => useReader.getState().patch(id, (v) => ({ find: { ...v.find, ...f } }));
  patchFind({ query, opts, busy: true });
  await loadAllText(d);
  const v = viewOf(id);
  // A newer search started while the text was loading.
  if (!v || v.find.query !== query || v.find.opts !== opts) return;
  const matches = findInPages(d.texts, query, opts);
  let index = matches.findIndex((m) => m.page >= v.page);
  if (index < 0) index = matches.length ? 0 : -1;
  patchFind({ matches, index, busy: false });
  if (index >= 0) goToPage(id, matches[index].page, matches[index]);
}

export function stepFind(id: string, dir: 1 | -1): void {
  const v = viewOf(id);
  if (!v || !v.find.matches.length) return;
  const n = v.find.matches.length;
  const index = (v.find.index + dir + n) % n;
  useReader.getState().patch(id, { find: { ...v.find, index } });
  const m = v.find.matches[index];
  goToPage(id, m.page, m);
}
