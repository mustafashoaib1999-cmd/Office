/**
 * PDF highlights and sticky notes.
 *
 * They are kept as a simple list in memory and written into the PDF as standard annotations
 * (/Highlight and /Text) when the file is saved, so other PDF readers show them too.
 *
 * Display: pdf.js would draw a file's existing highlights into the page image, and then they
 * could not be recoloured or deleted. So when a PDF is opened, its highlights and notes are
 * read into the list and removed from the copy that pdf.js displays; the viewer draws them
 * itself. Saving starts again from the original bytes, removes the old ones and writes the
 * current list.
 */
import type { PDFDocument, PDFDict, PDFRef } from 'pdf-lib';
import { create } from 'zustand';

export interface Annot {
  id: string;
  kind: 'highlight' | 'note';
  /** 0-based page index. */
  page: number;
  /** Hex colour, e.g. "#ffe34d". */
  color: string;
  /** Note text (for highlights: an optional comment). */
  text: string;
  /** Highlights: rectangles [x1, y1, x2, y2] in PDF page units (origin bottom-left). */
  rects?: number[][];
  /** Notes: top-left corner of the icon, in PDF page units. */
  x?: number;
  y?: number;
  modified: number;
}

export const HIGHLIGHT_COLORS = [
  { name: 'Yellow', value: '#ffe34d' },
  { name: 'Green', value: '#7ee081' },
  { name: 'Blue', value: '#7cc4ff' },
  { name: 'Pink', value: '#ff8fc7' },
  { name: 'Orange', value: '#ffb15c' },
  { name: 'Purple', value: '#c3a6ff' },
];
export const NOTE_COLOR = '#ffd84d';
/** Size of a note icon in PDF units (points). */
export const NOTE_SIZE = 20;

let n = 0;
export const newAnnotId = () => `qa-${Date.now().toString(36)}-${(n++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// ------------------------------------------------------------------ colour helpers
export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const v = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}
export function rgbToHex(c: number[]): string {
  const to = (x: number) => Math.round(Math.min(1, Math.max(0, x || 0)) * 255).toString(16).padStart(2, '0');
  if (c.length === 1) return `#${to(c[0])}${to(c[0])}${to(c[0])}`;
  if (c.length === 4) {
    const [C, M, Y, K] = c;
    return `#${to((1 - C) * (1 - K))}${to((1 - M) * (1 - K))}${to((1 - Y) * (1 - K))}`;
  }
  return `#${to(c[0])}${to(c[1])}${to(c[2])}`;
}

/** Bounding box of quad points (8 numbers per quad) as rectangles. */
export function quadsToRects(q: number[]): number[][] {
  const out: number[][] = [];
  for (let i = 0; i + 7 < q.length; i += 8) {
    const xs = [q[i], q[i + 2], q[i + 4], q[i + 6]];
    const ys = [q[i + 1], q[i + 3], q[i + 5], q[i + 7]];
    out.push([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
  }
  return out;
}
/** Quad points in the order PDF readers expect: upper-left, upper-right, lower-left, lower-right. */
export function rectsToQuads(rects: number[][]): number[] {
  return rects.flatMap(([x1, y1, x2, y2]) => [x1, y2, x2, y2, x1, y1, x2, y1]);
}
export function unionRect(rects: number[][]): number[] {
  return [
    Math.min(...rects.map((r) => r[0])),
    Math.min(...rects.map((r) => r[1])),
    Math.max(...rects.map((r) => r[2])),
    Math.max(...rects.map((r) => r[3])),
  ];
}

/**
 * Join the many small rectangles a text selection is made of into one per line
 * (in screen space: y grows downwards; rects are [left, top, right, bottom]).
 */
export function mergeLineRects(rects: number[][]): number[][] {
  const rs = rects.filter((r) => r[2] - r[0] > 0.5 && r[3] - r[1] > 0.5).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const out: number[][] = [];
  for (const r of rs) {
    const h = r[3] - r[1];
    const last = out.find((o) => Math.abs(o[1] - r[1]) < h * 0.5 && Math.abs(o[3] - r[3]) < h * 0.5 && r[0] <= o[2] + h * 0.6 && r[2] >= o[0] - h * 0.6);
    if (last) {
      last[0] = Math.min(last[0], r[0]);
      last[1] = Math.min(last[1], r[1]);
      last[2] = Math.max(last[2], r[2]);
      last[3] = Math.max(last[3], r[3]);
    } else out.push([...r]);
  }
  return out;
}

// ------------------------------------------------------------------ store
interface AnnotState {
  byDoc: Record<string, Annot[]>;
  /** Whether the document can be annotated (false for password-protected PDFs). */
  editable: Record<string, boolean | 'pending'>;
  set(doc: string, list: Annot[]): void;
  setEditable(doc: string, v: boolean | 'pending'): void;
  drop(doc: string): void;
}
export const useAnnots = create<AnnotState>((set) => ({
  byDoc: {},
  editable: {},
  set: (doc, list) => set((s) => ({ byDoc: { ...s.byDoc, [doc]: list } })),
  setEditable: (doc, v) => set((s) => ({ editable: { ...s.editable, [doc]: v } })),
  drop: (doc) =>
    set((s) => {
      const byDoc = { ...s.byDoc };
      const editable = { ...s.editable };
      delete byDoc[doc];
      delete editable[doc];
      return { byDoc, editable };
    }),
}));
export const annotsOf = (doc: string): Annot[] => useAnnots.getState().byDoc[doc] ?? [];

// ------------------------------------------------------------------ reading and writing PDFs
const lib = () => import('pdf-lib');

async function managed(doc: PDFDocument): Promise<{ page: number; ref: PDFRef | null; dict: PDFDict; type: 'highlight' | 'note' | 'popup' }[]> {
  const { PDFName, PDFDict, PDFArray, PDFRef } = await lib();
  const out: { page: number; ref: PDFRef | null; dict: PDFDict; type: 'highlight' | 'note' | 'popup' }[] = [];
  doc.getPages().forEach((p, page) => {
    const arr = p.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    if (!arr) return;
    for (let i = 0; i < arr.size(); i++) {
      const raw = arr.get(i);
      const dict = doc.context.lookupMaybe(raw, PDFDict);
      if (!dict) continue;
      const st = dict.get(PDFName.of('Subtype'));
      const type = st === PDFName.of('Highlight') ? 'highlight' : st === PDFName.of('Text') ? 'note' : st === PDFName.of('Popup') ? 'popup' : null;
      if (type) out.push({ page, ref: raw instanceof PDFRef ? raw : null, dict, type });
    }
  });
  return out;
}

async function numbers(dict: PDFDict, key: string): Promise<number[]> {
  const { PDFName, PDFArray, PDFNumber } = await lib();
  const a = dict.lookupMaybe(PDFName.of(key), PDFArray);
  if (!a) return [];
  const out: number[] = [];
  for (let i = 0; i < a.size(); i++) {
    const v = a.lookupMaybe(i, PDFNumber);
    out.push(v ? v.asNumber() : 0);
  }
  return out;
}

async function textOf(dict: PDFDict, key: string): Promise<string> {
  const { PDFName, PDFString, PDFHexString } = await lib();
  const v = dict.get(PDFName.of(key));
  return v instanceof PDFString || v instanceof PDFHexString ? v.decodeText() : '';
}

/** Remove highlights, notes and their pop-ups from every page. */
async function strip(doc: PDFDocument): Promise<number> {
  const { PDFName, PDFArray, PDFDict } = await lib();
  const found = await managed(doc);
  if (!found.length) return 0;
  const drop = new Set(found.map((f) => f.dict));
  doc.getPages().forEach((p) => {
    const arr = p.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    if (!arr) return;
    const keep = [];
    for (let i = 0; i < arr.size(); i++) {
      const dict = doc.context.lookupMaybe(arr.get(i), PDFDict);
      if (!dict || !drop.has(dict)) keep.push(arr.get(i));
    }
    p.node.set(PDFName.of('Annots'), doc.context.obj(keep));
  });
  for (const f of found) if (f.ref) doc.context.delete(f.ref);
  return found.length;
}

export interface Extracted {
  /** Bytes for display (without the highlights and notes, which the viewer draws itself). */
  display: Uint8Array;
  annots: Annot[];
  editable: boolean;
}

/** Read a PDF's highlights and notes. Password-protected PDFs can be viewed but not annotated. */
export async function extractAnnots(bytes: Uint8Array): Promise<Extracted> {
  const { PDFDocument } = await lib();
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch {
    return { display: bytes, annots: [], editable: false };
  }
  const found = await managed(doc);
  const annots: Annot[] = [];
  for (const f of found) {
    if (f.type === 'popup') continue;
    const color = rgbToHex(await numbers(f.dict, 'C'));
    const text = await textOf(f.dict, 'Contents');
    if (f.type === 'highlight') {
      let rects = quadsToRects(await numbers(f.dict, 'QuadPoints'));
      if (!rects.length) {
        const r = await numbers(f.dict, 'Rect');
        if (r.length === 4) rects = [[Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])]];
      }
      if (rects.length) annots.push({ id: newAnnotId(), kind: 'highlight', page: f.page, color: color === '#000000' ? HIGHLIGHT_COLORS[0].value : color, text, rects, modified: Date.now() });
    } else {
      const r = await numbers(f.dict, 'Rect');
      if (r.length === 4) annots.push({ id: newAnnotId(), kind: 'note', page: f.page, color: color === '#000000' ? NOTE_COLOR : color, text, x: Math.min(r[0], r[2]), y: Math.max(r[1], r[3]), modified: Date.now() });
    }
  }
  if (!found.length) return { display: bytes, annots, editable: true };
  await strip(doc);
  const display = await doc.save({ updateFieldAppearances: false });
  return { display, annots, editable: true };
}

/** The original PDF with its highlights and notes replaced by `annots`. */
export async function writeAnnots(bytes: Uint8Array, annots: Annot[]): Promise<Uint8Array> {
  const { PDFDocument, PDFName, PDFHexString, PDFString } = await lib();
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  await strip(doc);
  const pages = doc.getPages();
  const ctx = doc.context;
  const now = PDFString.fromDate(new Date());
  for (const a of annots) {
    const page = pages[a.page];
    if (!page) continue;
    const [r, g, b] = hexToRgb(a.color);
    const c = (v: number) => v.toFixed(4);
    if (a.kind === 'highlight' && a.rects?.length) {
      const rect = unionRect(a.rects);
      const [x0, y0, x1, y1] = rect;
      // Appearance: the rectangles filled with the colour, blended by "multiply" like a marker pen.
      const ops = [`/GS0 gs ${c(r)} ${c(g)} ${c(b)} rg`, ...a.rects.map(([ax, ay, bx, by]) => `${c(ax)} ${c(ay)} ${c(bx - ax)} ${c(by - ay)} re f`)].join('\n');
      const ap = ctx.register(
        ctx.stream(ops, {
          Type: 'XObject',
          Subtype: 'Form',
          BBox: [x0, y0, x1, y1],
          Resources: { ExtGState: { GS0: { Type: 'ExtGState', BM: 'Multiply', CA: 1, ca: 1 } } },
        }),
      );
      const dict = ctx.obj({
        Type: 'Annot',
        Subtype: 'Highlight',
        Rect: rect,
        QuadPoints: rectsToQuads(a.rects),
        C: [r, g, b],
        F: 4,
        M: now,
        NM: PDFString.of(a.id),
        T: PDFHexString.fromText('Qalam Office'),
        AP: { N: ap },
      });
      if (a.text) dict.set(PDFName.of('Contents'), PDFHexString.fromText(a.text));
      page.node.addAnnot(ctx.register(dict));
    } else if (a.kind === 'note' && a.x != null && a.y != null) {
      const s = NOTE_SIZE;
      const rect = [a.x, a.y - s, a.x + s, a.y];
      // Appearance: a small speech-bubble note, for readers that don't draw their own icon.
      const ops = [
        `${c(r)} ${c(g)} ${c(b)} rg 0.35 0.3 0.1 RG 0.8 w`,
        `1 4 18 15 re B`,
        `4 4 m 4 0 l 8 4 l f`,
        `0.35 0.3 0.1 RG 0.9 w 4 15 m 16 15 l S 4 11.5 m 16 11.5 l S 4 8 m 12 8 l S`,
      ].join('\n');
      const ap = ctx.register(ctx.stream(ops, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, s, s] }));
      const dict = ctx.obj({
        Type: 'Annot',
        Subtype: 'Text',
        Rect: rect,
        C: [r, g, b],
        F: 4 | 8 | 16,
        Name: 'Comment',
        Open: false,
        M: now,
        NM: PDFString.of(a.id),
        T: PDFHexString.fromText('Qalam Office'),
        Contents: PDFHexString.fromText(a.text),
        AP: { N: ap },
      });
      page.node.addAnnot(ctx.register(dict));
    }
  }
  return doc.save({ updateFieldAppearances: false });
}

// ------------------------------------------------------------------ drawing (print)
/** Draw highlights and notes onto a rendered page (used when printing). `toView` maps PDF to canvas units. */
export function drawAnnots(ctx: CanvasRenderingContext2D, list: Annot[], toView: (r: number[]) => number[]): void {
  ctx.save();
  for (const a of list) {
    if (a.kind === 'highlight' && a.rects) {
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = a.color;
      for (const r of a.rects) {
        const [x1, y1, x2, y2] = toView(r);
        ctx.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
      }
    } else if (a.kind === 'note' && a.x != null && a.y != null) {
      ctx.globalCompositeOperation = 'source-over';
      const [x1, y1, x2, y2] = toView([a.x, a.y - NOTE_SIZE, a.x + NOTE_SIZE, a.y]);
      ctx.fillStyle = a.color;
      ctx.strokeStyle = '#594d1a';
      ctx.lineWidth = 1;
      const x = Math.min(x1, x2), y = Math.min(y1, y2), w = Math.abs(x2 - x1), h = Math.abs(y2 - y1);
      ctx.fillRect(x, y, w, h * 0.8);
      ctx.strokeRect(x, y, w, h * 0.8);
    }
  }
  ctx.restore();
}
