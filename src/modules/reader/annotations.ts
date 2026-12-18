/**
 * PDF annotations: highlights and other text markups, sticky notes, and the annotations other
 * PDF tools make.
 *
 * They are kept as a simple list in memory and written into the PDF as standard annotations
 * (/Highlight, /Underline, /StrikeOut, /Squiggly, /Text) when the file is saved, so other PDF
 * readers show them too. Annotations made by other tools are read the same way, so they can be
 * edited, re-coloured and removed; kinds the viewer can't draw itself (drawings, shapes, stamps…)
 * are listed so they can be commented on or removed, and are otherwise left exactly as they are.
 *
 * Display: pdf.js would draw a file's existing highlights into the page image, and then they
 * could not be recoloured or deleted. So when a PDF is opened, its highlights and notes are
 * read into the list and removed from the copy that pdf.js displays; the viewer draws them
 * itself. Saving starts again from the original bytes, removes the old ones and writes the
 * current list.
 */
import type { PDFDocument, PDFDict, PDFRef } from 'pdf-lib';
import { create } from 'zustand';

export type MarkupStyle = 'Highlight' | 'Underline' | 'StrikeOut' | 'Squiggly';

export interface Annot {
  id: string;
  /** highlight: any text markup (see style); note: sticky note; other: made by another PDF tool (listed, not drawn here). */
  kind: 'highlight' | 'note' | 'other';
  /** Text markups: how the text is marked (default Highlight). */
  style?: MarkupStyle;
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
  /** Who made it (PDF /T); new annotations are signed "Qalam Office". */
  author?: string;
  subject?: string;
  /** The PDF's own id for it (/NM), kept when it is saved again. */
  nm?: string;
  /** Creation date as written in the PDF. */
  created?: string;
  /** Opacity from the PDF (/CA), when below 1. */
  opacity?: number;
  /** Id of the annotation this one replies to. */
  replyTo?: string;
  /** Review state of a reply ("Accepted", "Marked"…) and its model. */
  state?: string;
  stateModel?: string;
  /** Other annotations: PDF subtype, bounding box and object reference. */
  subtype?: string;
  rect?: number[];
  ref?: { num: number; gen: number };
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
type PdfLib = Awaited<ReturnType<typeof lib>>;

/** Text-markup kinds the viewer draws and edits itself. */
const MARKUP = ['Highlight', 'Underline', 'StrikeOut', 'Squiggly'] as const;
/**
 * Annotations from other PDF tools that are listed and can be commented on or deleted, but are
 * drawn by pdf.js from their own appearance (their shapes can't be re-coloured here).
 */
const OTHER = ['Ink', 'Square', 'Circle', 'Line', 'Polygon', 'PolyLine', 'FreeText', 'Stamp', 'Caret', 'FileAttachment', 'Sound', 'Redact'];
export const OTHER_LABELS: Record<string, string> = {
  Ink: 'Drawing',
  Square: 'Rectangle',
  Circle: 'Ellipse',
  Line: 'Line',
  Polygon: 'Polygon',
  PolyLine: 'Lines',
  FreeText: 'Text box',
  Stamp: 'Stamp',
  Caret: 'Insert mark',
  FileAttachment: 'Attachment',
  Sound: 'Sound',
  Redact: 'Redaction mark',
};
export const MARKUP_LABELS: Record<MarkupStyle, string> = { Highlight: 'Highlight', Underline: 'Underline', StrikeOut: 'Strikethrough', Squiggly: 'Squiggly underline' };

/** pdf.js id of an annotation object ("12R", or "12R1" for generation 1). */
export const refId = (r: { num: number; gen: number }) => (r.gen ? `${r.num}R${r.gen}` : `${r.num}R`);

function textIn(L: PdfLib, dict: PDFDict, key: string): string {
  const v = dict.lookup(L.PDFName.of(key));
  return v instanceof L.PDFString || v instanceof L.PDFHexString ? v.decodeText() : '';
}
function nameIn(L: PdfLib, dict: PDFDict, key: string): string | undefined {
  const v = dict.lookup(L.PDFName.of(key));
  return v instanceof L.PDFName ? v.decodeText() : undefined;
}
function rawDate(L: PdfLib, dict: PDFDict, key: string): string | undefined {
  const v = dict.lookup(L.PDFName.of(key));
  return v instanceof L.PDFString ? v.asString() : v instanceof L.PDFHexString ? v.decodeText() : undefined;
}

interface Found {
  page: number;
  ref: PDFRef | null;
  dict: PDFDict;
  /** What the viewer made of it: an editable annotation (managed), a listed one (other), or nothing. */
  annot: Annot | null;
  managed: boolean;
  popupOf?: PDFDict;
}

/** Every annotation on every page, classified. Ids are fresh per call. */
function scan(L: PdfLib, doc: PDFDocument): Found[] {
  const out: Found[] = [];
  const now = Date.now();
  doc.getPages().forEach((p, page) => {
    const arr = p.node.lookupMaybe(L.PDFName.of('Annots'), L.PDFArray);
    if (!arr) return;
    for (let i = 0; i < arr.size(); i++) {
      const raw = arr.get(i);
      const dict = doc.context.lookupMaybe(raw, L.PDFDict);
      if (!dict) continue;
      const ref = raw instanceof L.PDFRef ? raw : null;
      const st = nameIn(L, dict, 'Subtype') ?? '';
      const f: Found = { page, ref, dict, annot: null, managed: false };
      out.push(f);
      if (st === 'Popup') {
        f.popupOf = dict.lookupMaybe(L.PDFName.of('Parent'), L.PDFDict);
        continue;
      }
      const flags = dict.lookupMaybe(L.PDFName.of('F'), L.PDFNumber)?.asNumber() ?? 0;
      // Hidden annotations are left alone, except replies, which some tools hide because they
      // are shown in the thread of the annotation they answer.
      if (flags & 2 && !dict.has(L.PDFName.of('IRT'))) continue;
      const common = {
        id: newAnnotId(),
        page,
        text: textIn(L, dict, 'Contents'),
        author: textIn(L, dict, 'T') || undefined,
        subject: textIn(L, dict, 'Subj') || undefined,
        nm: textIn(L, dict, 'NM') || undefined,
        created: rawDate(L, dict, 'CreationDate'),
        modified: now,
      };
      const ca = dict.lookupMaybe(L.PDFName.of('CA'), L.PDFNumber)?.asNumber();
      const nums = (key: string) => {
        const a = dict.lookupMaybe(L.PDFName.of(key), L.PDFArray);
        if (!a) return [] as number[];
        const v: number[] = [];
        for (let k = 0; k < a.size(); k++) v.push(a.lookupMaybe(k, L.PDFNumber)?.asNumber() ?? 0);
        return v;
      };
      const C = nums('C');
      const rect = nums('Rect');
      const normRect = rect.length === 4 ? [Math.min(rect[0], rect[2]), Math.min(rect[1], rect[3]), Math.max(rect[0], rect[2]), Math.max(rect[1], rect[3])] : null;
      if ((MARKUP as readonly string[]).includes(st)) {
        let rects = quadsToRects(nums('QuadPoints'));
        if (!rects.length && normRect) rects = [normRect];
        if (!rects.length) continue; // nothing to show: left in the file untouched
        const color = C.length ? rgbToHex(C) : HIGHLIGHT_COLORS[0].value;
        f.annot = { ...common, kind: 'highlight', style: st as MarkupStyle, color, rects, opacity: ca != null && ca < 1 ? ca : undefined };
        f.managed = true;
      } else if (st === 'Text') {
        if (!normRect) continue;
        const color = C.length ? rgbToHex(C) : NOTE_COLOR;
        f.annot = {
          ...common,
          kind: 'note',
          color: color === '#000000' ? NOTE_COLOR : color,
          x: normRect[0],
          y: normRect[3],
          state: textIn(L, dict, 'State') || undefined,
          stateModel: textIn(L, dict, 'StateModel') || undefined,
        };
        f.managed = true;
      } else if (OTHER.includes(st) && ref && normRect) {
        f.annot = { ...common, kind: 'other', subtype: st, color: C.length ? rgbToHex(C) : '#888888', rect: normRect, ref: { num: ref.objectNumber, gen: ref.generationNumber } };
      }
    }
  });
  // Replies: /IRT points at the annotation being answered.
  const byDict = new Map(out.filter((f) => f.annot).map((f) => [f.dict, f.annot!]));
  for (const f of out) {
    if (!f.annot) continue;
    const parent = f.dict.lookupMaybe(L.PDFName.of('IRT'), L.PDFDict);
    const pa = parent && byDict.get(parent);
    if (pa) f.annot.replyTo = pa.id;
  }
  // Popups of annotations the viewer manages are replaced along with them.
  const managedDicts = new Set(out.filter((f) => f.managed).map((f) => f.dict));
  for (const f of out) if (f.popupOf && managedDicts.has(f.popupOf)) f.managed = true;
  return out;
}

/** Remove annotations from their pages (and the file). */
function removeFound(L: PdfLib, doc: PDFDocument, drop: Found[]): void {
  if (!drop.length) return;
  const dicts = new Set(drop.map((f) => f.dict));
  doc.getPages().forEach((p) => {
    const arr = p.node.lookupMaybe(L.PDFName.of('Annots'), L.PDFArray);
    if (!arr) return;
    const keep = [];
    let changed = false;
    for (let i = 0; i < arr.size(); i++) {
      const dict = doc.context.lookupMaybe(arr.get(i), L.PDFDict);
      if (dict && dicts.has(dict)) changed = true;
      else keep.push(arr.get(i));
    }
    if (changed) p.node.set(L.PDFName.of('Annots'), doc.context.obj(keep));
  });
  for (const f of drop) if (f.ref) doc.context.delete(f.ref);
}

/**
 * Delete objects nothing refers to any more (old appearance streams, removed pages), so files
 * don't grow each time they are saved.
 */
export function collectGarbage(L: PdfLib, doc: PDFDocument): number {
  const ctx = doc.context;
  const seen = new Set<string>();
  const stack: unknown[] = [ctx.trailerInfo.Root, ctx.trailerInfo.Info, ctx.trailerInfo.Encrypt];
  while (stack.length) {
    const o = stack.pop();
    if (!o) continue;
    if (o instanceof L.PDFRef) {
      const k = o.tag;
      if (seen.has(k)) continue;
      seen.add(k);
      stack.push(ctx.lookup(o));
    } else if (o instanceof L.PDFDict) {
      for (const [, v] of o.entries()) stack.push(v);
    } else if (o instanceof L.PDFArray) {
      for (let i = 0; i < o.size(); i++) stack.push(o.get(i));
    } else if (o instanceof L.PDFStream) {
      stack.push(o.dict);
    }
  }
  let n = 0;
  for (const [ref] of ctx.enumerateIndirectObjects()) {
    if (!seen.has(ref.tag)) {
      ctx.delete(ref);
      n++;
    }
  }
  return n;
}

export interface Extracted {
  /** Bytes for display (without the annotations the viewer draws itself). */
  display: Uint8Array;
  annots: Annot[];
  editable: boolean;
}

/**
 * Read a PDF's annotations. Highlights, underlines, strikethroughs, squiggles and notes (from any
 * PDF tool) become editable; other markups (drawings, shapes, stamps…) are listed so they can be
 * commented on or removed. Encrypted PDFs can be viewed but not changed (see Unlock).
 */
export async function extractAnnots(bytes: Uint8Array): Promise<Extracted> {
  const L = await lib();
  let doc: PDFDocument;
  try {
    doc = await L.PDFDocument.load(bytes, { updateMetadata: false });
  } catch {
    return { display: bytes, annots: [], editable: false };
  }
  const found = scan(L, doc);
  const annots = found.filter((f) => f.annot).map((f) => f.annot!);
  const managed = found.filter((f) => f.managed);
  if (!managed.length) return { display: bytes, annots, editable: true };
  removeFound(L, doc, managed);
  const display = await doc.save({ updateFieldAppearances: false });
  return { display, annots, editable: true };
}

const fmt = (v: number) => (Math.round(v * 1000) / 1000).toString();

/** Appearance stream operators for a text markup. */
function markupOps(style: MarkupStyle, rects: number[][], [r, g, b]: number[]): string {
  const c = `${fmt(r)} ${fmt(g)} ${fmt(b)}`;
  if (style === 'Highlight') return [`/GS0 gs ${c} rg`, ...rects.map(([ax, ay, bx, by]) => `${fmt(ax)} ${fmt(ay)} ${fmt(bx - ax)} ${fmt(by - ay)} re f`)].join('\n');
  const out = [`/GS0 gs ${c} RG`];
  for (const [ax, ay, bx, by] of rects) {
    const h = by - ay;
    const w = Math.max(0.5, h * 0.07);
    if (style === 'Squiggly') {
      const step = Math.max(1.5, h * 0.12);
      const y0 = ay + h * 0.06;
      let path = `${fmt(ax)} ${fmt(y0)} m`;
      for (let x = ax, up = true; x < bx; x += step, up = !up) path += ` ${fmt(Math.min(bx, x + step))} ${fmt(up ? y0 + step * 0.8 : y0)} l`;
      out.push(`${fmt(w)} w ${path} S`);
    } else {
      const y = style === 'Underline' ? ay + h * 0.08 : ay + h * 0.45;
      out.push(`${fmt(w)} w ${fmt(ax)} ${fmt(y)} m ${fmt(bx)} ${fmt(y)} l S`);
    }
  }
  return out.join('\n');
}

/**
 * The PDF with its annotations replaced by `annots`:
 * highlights/notes are written afresh (keeping author, dates and replies); annotations of other
 * kinds stay as they are unless they were removed (then they are deleted) or their comment
 * was changed.
 */
export async function writeAnnots(bytes: Uint8Array, annots: Annot[]): Promise<Uint8Array> {
  const L = await lib();
  const { PDFName, PDFHexString, PDFString, PDFRef } = L;
  const doc = await L.PDFDocument.load(bytes, { updateMetadata: false });
  const found = scan(L, doc);
  const ctx = doc.context;
  const now = PDFString.fromDate(new Date());

  // Other tools' annotations: delete the removed ones (with their pop-ups), update comments.
  const kept = new Map(annots.filter((a) => a.kind === 'other' && a.ref).map((a) => [refId(a.ref!), a]));
  const drop: Found[] = found.filter((f) => f.managed);
  for (const f of found) {
    if (f.annot?.kind !== 'other') continue;
    const a = kept.get(refId(f.annot.ref!));
    if (!a) {
      drop.push(f, ...found.filter((p) => p.popupOf === f.dict));
    } else if (a.text !== f.annot.text) {
      f.dict.set(PDFName.of('Contents'), PDFHexString.fromText(a.text));
      f.dict.delete(PDFName.of('RC')); // rich text would show the old comment in some readers
      f.dict.set(PDFName.of('M'), now);
    }
  }
  removeFound(L, doc, drop);

  const pages = doc.getPages();
  // References first, so replies can point at the annotation they answer.
  const refs = new Map<string, PDFRef>();
  for (const a of annots) if (a.kind !== 'other' && pages[a.page]) refs.set(a.id, ctx.nextRef());
  for (const a of annots) if (a.kind === 'other' && a.ref) refs.set(a.id, PDFRef.of(a.ref.num, a.ref.gen));

  for (const a of annots) {
    const page = pages[a.page];
    const ref = refs.get(a.id);
    if (!page || !ref || a.kind === 'other') continue;
    const rgb = hexToRgb(a.color);
    const common = {
      Type: 'Annot',
      C: rgb,
      M: now,
      NM: PDFString.of(a.nm ?? a.id),
      T: PDFHexString.fromText(a.author ?? 'Qalam Office'),
      CreationDate: a.created ? PDFString.of(a.created) : now,
    };
    let dict;
    if (a.kind === 'highlight' && a.rects?.length) {
      const style = a.style ?? 'Highlight';
      const rect = unionRect(a.rects);
      const pad = style === 'Highlight' ? 0 : 2;
      const bbox = [rect[0] - pad, rect[1] - pad, rect[2] + pad, rect[3] + pad];
      const opacity = a.opacity ?? 1;
      // Highlights blend by "multiply" like a marker pen; lines are drawn normally.
      const gs = { Type: 'ExtGState', BM: style === 'Highlight' ? 'Multiply' : 'Normal', CA: opacity, ca: opacity };
      const ap = ctx.register(ctx.stream(markupOps(style, a.rects, rgb), { Type: 'XObject', Subtype: 'Form', BBox: bbox, Resources: { ExtGState: { GS0: gs } } }));
      dict = ctx.obj({ ...common, Subtype: style, Rect: bbox, QuadPoints: rectsToQuads(a.rects), F: 4, AP: { N: ap }, ...(a.opacity != null ? { CA: a.opacity } : {}) });
      if (a.text) dict.set(PDFName.of('Contents'), PDFHexString.fromText(a.text));
    } else if (a.kind === 'note' && a.x != null && a.y != null) {
      const s = NOTE_SIZE;
      const [r, g, b] = rgb.map(fmt);
      // Appearance: a small speech-bubble note, for readers that don't draw their own icon.
      const ops = [`${r} ${g} ${b} rg 0.35 0.3 0.1 RG 0.8 w`, `1 4 18 15 re B`, `4 4 m 4 0 l 8 4 l f`, `0.35 0.3 0.1 RG 0.9 w 4 15 m 16 15 l S 4 11.5 m 16 11.5 l S 4 8 m 12 8 l S`].join('\n');
      const ap = ctx.register(ctx.stream(ops, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, s, s] }));
      dict = ctx.obj({ ...common, Subtype: 'Text', Rect: [a.x, a.y - s, a.x + s, a.y], F: 4 | 8 | 16, Name: 'Comment', Open: false, Contents: PDFHexString.fromText(a.text), AP: { N: ap } });
      if (a.state) dict.set(PDFName.of('State'), PDFHexString.fromText(a.state));
      if (a.stateModel) dict.set(PDFName.of('StateModel'), PDFHexString.fromText(a.stateModel));
    } else continue;
    const parent = a.replyTo ? refs.get(a.replyTo) : undefined;
    if (parent) dict.set(PDFName.of('IRT'), parent);
    ctx.assign(ref, dict);
    // Not page.node.addAnnot(): pdf-lib then "normalizes" the page, wrapping its content in
    // two more streams on every save, so the file would grow each time.
    const arr = page.node.lookupMaybe(PDFName.of('Annots'), L.PDFArray);
    if (arr) arr.push(ref);
    else page.node.set(PDFName.of('Annots'), ctx.obj([ref]));
  }
  collectGarbage(L, doc);
  return doc.save({ updateFieldAppearances: false });
}

/**
 * The PDF without the given pages (0-based). Objects only those pages used are dropped, so the
 * file gets smaller. Links and bookmarks that pointed at a deleted page no longer lead anywhere.
 */
export async function removePages(bytes: Uint8Array, pages: number[]): Promise<Uint8Array> {
  const L = await lib();
  const doc = await L.PDFDocument.load(bytes, { updateMetadata: false });
  const n = doc.getPageCount();
  const drop = [...new Set(pages)].filter((p) => p >= 0 && p < n).sort((a, b) => b - a);
  if (drop.length >= n) throw new Error('A PDF must keep at least one page.');
  for (const p of drop) doc.removePage(p);
  collectGarbage(L, doc);
  return doc.save({ updateFieldAppearances: false });
}

/** Move annotations to the page numbers they have after `deleted` pages are removed; drop those on deleted pages. */
export function remapAfterDelete(list: Annot[], deleted: number[]): Annot[] {
  const del = new Set(deleted);
  const gone = new Set(list.filter((a) => del.has(a.page)).map((a) => a.id));
  // Replies to annotations on deleted pages go too.
  for (let grew = true; grew; ) {
    grew = false;
    for (const a of list) if (a.replyTo && gone.has(a.replyTo) && !gone.has(a.id)) gone.add(a.id), (grew = true);
  }
  return list.filter((a) => !gone.has(a.id)).map((a) => ({ ...a, page: a.page - deleted.filter((d) => d < a.page).length }));
}

/** Parse "1, 3-5" (1-based) into sorted 0-based page indices; null when invalid. */
export function parsePageList(text: string, count: number): number[] | null {
  const out = new Set<number>();
  for (const part of text.replace(/\s*[-–]\s*/g, '-').split(/[,;\s]+/).filter(Boolean)) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(part);
    if (!m) return null;
    const a = +m[1];
    const b = m[2] ? +m[2] : a;
    if (a < 1 || b < 1 || a > count || b > count) return null;
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) out.add(i - 1);
  }
  return out.size ? [...out].sort((x, y) => x - y) : null;
}

// ------------------------------------------------------------------ drawing (print)
/** Draw highlights and notes onto a rendered page (used when printing). `toView` maps PDF to canvas units. */
export function drawAnnots(ctx: CanvasRenderingContext2D, list: Annot[], toView: (r: number[]) => number[]): void {
  ctx.save();
  for (const a of list) {
    if (a.kind === 'highlight' && a.rects) {
      const style = a.style ?? 'Highlight';
      ctx.globalCompositeOperation = style === 'Highlight' ? 'multiply' : 'source-over';
      ctx.globalAlpha = a.opacity ?? 1;
      ctx.fillStyle = a.color;
      for (const r of a.rects) {
        const [x1, y1, x2, y2] = toView(r);
        const x = Math.min(x1, x2), y = Math.min(y1, y2), w = Math.abs(x2 - x1), h = Math.abs(y2 - y1);
        if (style === 'Highlight') ctx.fillRect(x, y, w, h);
        else ctx.fillRect(x, style === 'StrikeOut' ? y + h * 0.5 : y + h * 0.88, w, Math.max(1, h * 0.07));
      }
      ctx.globalAlpha = 1;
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
