/**
 * pdf.js set-up and the pure helpers the viewer is built on (page text, search).
 * pdf.js is Apache-2.0. PDF JavaScript is never run: only the display layer is used.
 */
import { getDocument, GlobalWorkerOptions, PasswordResponses, type PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = workerUrl;

/** Fonts, character maps and image decoders copied into the app by vite.config.ts. */
const ASSETS = `${import.meta.env.BASE_URL ?? '/'}pdfjs/`;

export class PdfPasswordCancelled extends Error {
  constructor() {
    super('This PDF is password protected. It was not opened because no password was entered.');
  }
}

/**
 * Parse a PDF. `askPassword` is called for protected files (again after a wrong password);
 * returning null cancels.
 */
export async function loadPdf(
  data: Uint8Array,
  askPassword: (retry: boolean) => Promise<string | null>,
): Promise<PDFDocumentProxy> {
  // pdf.js takes ownership of (transfers) the buffer it is given, so pass a copy.
  const task = getDocument({
    data: data.slice(),
    cMapUrl: `${ASSETS}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${ASSETS}standard_fonts/`,
    wasmUrl: `${ASSETS}wasm/`,
    iccUrl: `${ASSETS}iccs/`,
    enableXfa: false,
  });
  let cancelled = false;
  task.onPassword = (update: (pw: string) => void, reason: number) => {
    void askPassword(reason === PasswordResponses.INCORRECT_PASSWORD).then((pw) => {
      if (pw === null) {
        cancelled = true;
        void task.destroy();
      } else update(pw);
    });
  };
  try {
    return await task.promise;
  } catch (e) {
    if (cancelled) throw new PdfPasswordCancelled();
    const name = (e as { name?: string })?.name;
    if (name === 'InvalidPDFException') throw new Error('This file is damaged or is not a PDF.');
    throw e;
  }
}

/** Text of one page as pdf.js lays it out: items joined, line ends as "\n". */
export interface PageText {
  /** Concatenated text. */
  text: string;
  /** Start offset in `text` of each text item (items with empty strings included). */
  starts: number[];
  /** The item strings, in order. */
  items: string[];
}

export function buildPageText(items: { str: string; hasEOL?: boolean }[]): PageText {
  let text = '';
  const starts: number[] = [];
  const strs: string[] = [];
  for (const it of items) {
    starts.push(text.length);
    strs.push(it.str);
    text += it.str;
    if (it.hasEOL) text += '\n';
  }
  return { text, starts, items: strs };
}

export interface Match {
  page: number; // 0-based
  start: number; // offsets into PageText.text
  end: number;
}

export interface FindOptions {
  matchCase?: boolean;
  wholeWord?: boolean;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Find `query` in the pages. Whitespace in the query matches any run of whitespace (including
 * line ends), so a phrase that wraps onto the next line is still found.
 */
export function findInPages(pages: (PageText | null)[], query: string, opts: FindOptions = {}): Match[] {
  const q = query.trim();
  if (!q) return [];
  let src = q.split(/\s+/).map(escapeRe).join('\\s+');
  if (opts.wholeWord) src = `(?<![\\p{L}\\p{N}_])${src}(?![\\p{L}\\p{N}_])`;
  const re = new RegExp(src, opts.matchCase ? 'gu' : 'giu');
  const out: Match[] = [];
  pages.forEach((p, page) => {
    if (!p) return;
    for (const m of p.text.matchAll(re)) {
      if (!m[0].length) continue;
      out.push({ page, start: m.index!, end: m.index! + m[0].length });
      if (out.length >= 10000) return;
    }
  });
  return out;
}

/** Split a match into per-item pieces: [itemIndex, startInItem, endInItem]. */
export function matchPieces(p: PageText, m: Match): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 0; i < p.items.length; i++) {
    const a = p.starts[i];
    const b = a + p.items[i].length;
    if (b <= m.start || a >= m.end || a === b) continue;
    out.push([i, Math.max(m.start, a) - a, Math.min(m.end, b) - a]);
  }
  return out;
}

/** Zoom that fits a page into a box (CSS px). `pageW/H` are at scale 1 (CSS px). */
export function fitZoom(mode: 'width' | 'page', boxW: number, boxH: number, pageW: number, pageH: number): number {
  const pad = 32;
  const zw = (boxW - pad) / pageW;
  const z = mode === 'width' ? zw : Math.min(zw, (boxH - pad) / pageH);
  return Math.min(5, Math.max(0.1, z));
}
