/** Reader document model: page order/rotation and annotations added in this session. Coordinates are PDF user space. */

export interface PageEntry {
  /** Stable id (survives reordering) used by annotations. */
  id: string;
  /** Source file: 0 = the opened PDF, 1+ = PDFs inserted later. */
  file: number;
  /** Page index inside the source file. */
  index: number;
  /** Extra clockwise rotation added in Tessera (0, 90, 180, 270). */
  rotate: number;
}

export type Rect = [number, number, number, number]; // x1, y1, x2, y2 (PDF units, y up)

export type Annot =
  | { id: string; page: string; kind: 'highlight'; color: string; rects: Rect[]; text?: string }
  | { id: string; page: string; kind: 'note'; color: string; at: [number, number]; text: string }
  | { id: string; page: string; kind: 'ink'; color: string; width: number; paths: [number, number][][] };

export interface ReaderState {
  pages: PageEntry[];
  annots: Annot[];
}

let n = 0;
export const uid = (p: string) => `${p}${Date.now().toString(36)}${(n++).toString(36)}`;

export function initialState(pageCount: number): ReaderState {
  return { pages: Array.from({ length: pageCount }, (_, i) => ({ id: `p${i}`, file: 0, index: i, rotate: 0 })), annots: [] };
}

/** True when saving would produce exactly the opened file. */
export function isPristine(s: ReaderState, pageCount: number): boolean {
  return (
    s.annots.length === 0 &&
    s.pages.length === pageCount &&
    s.pages.every((p, i) => p.file === 0 && p.index === i && p.rotate % 360 === 0)
  );
}

export function rotatePages(s: ReaderState, ids: string[], by: number): ReaderState {
  return { ...s, pages: s.pages.map((p) => (ids.includes(p.id) ? { ...p, rotate: (((p.rotate + by) % 360) + 360) % 360 } : p)) };
}

export function deletePages(s: ReaderState, ids: string[]): ReaderState {
  if (ids.length >= s.pages.length) throw new Error('A PDF must keep at least one page.');
  return { pages: s.pages.filter((p) => !ids.includes(p.id)), annots: s.annots.filter((a) => !ids.includes(a.page)) };
}

/** Move pages (keeping their relative order) so the first lands at `to`. */
export function movePages(s: ReaderState, ids: string[], to: number): ReaderState {
  const moving = s.pages.filter((p) => ids.includes(p.id));
  const rest = s.pages.filter((p) => !ids.includes(p.id));
  const at = Math.max(0, Math.min(to, rest.length));
  return { ...s, pages: [...rest.slice(0, at), ...moving, ...rest.slice(at)] };
}

export function insertFile(s: ReaderState, file: number, pageCount: number, at: number): ReaderState {
  const add = Array.from({ length: pageCount }, (_, i) => ({ id: uid('f'), file, index: i, rotate: 0 }));
  return { ...s, pages: [...s.pages.slice(0, at), ...add, ...s.pages.slice(at)] };
}

export function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  const v = m ? parseInt(m[1], 16) : 0xffeb3b;
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

/** Merge per-line rectangles from a text selection into one rect per line. */
export function mergeLineRects(rects: Rect[]): Rect[] {
  const sorted = [...rects].filter((r) => r[2] - r[0] > 0.5 && r[3] - r[1] > 0.5).sort((a, b) => b[3] - a[3] || a[0] - b[0]);
  const out: Rect[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    const h = r[3] - r[1];
    if (last && Math.abs(last[1] - r[1]) < h * 0.5 && Math.abs(last[3] - r[3]) < h * 0.5 && r[0] <= last[2] + h) {
      last[0] = Math.min(last[0], r[0]);
      last[1] = Math.min(last[1], r[1]);
      last[2] = Math.max(last[2], r[2]);
      last[3] = Math.max(last[3], r[3]);
    } else out.push([...r] as Rect);
  }
  return out;
}
