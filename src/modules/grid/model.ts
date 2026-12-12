/** Spreadsheet data model shared by the engine, renderer and file formats. All indexes are 0-based. */

export const MAX_ROWS = 1_048_576;
export const MAX_COLS = 16_384;
export const DEFAULT_COL_W = 72;
export const DEFAULT_ROW_H = 22;

export type BorderStyle = 'thin' | 'medium' | 'thick' | 'dashed' | 'dotted' | 'double';
export interface Border {
  style: BorderStyle;
  color: string;
}

export interface CellStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  font?: string;
  size?: number; // pt
  color?: string; // #RRGGBB
  fill?: string; // #RRGGBB
  h?: 'left' | 'center' | 'right';
  v?: 'top' | 'middle' | 'bottom';
  wrap?: boolean;
  numFmt?: string; // Excel format code, e.g. "0.00", "#,##0", "0%", "yyyy-mm-dd"
  bt?: Border;
  br?: Border;
  bb?: Border;
  bl?: Border;
}

export interface Range {
  r1: number;
  c1: number;
  r2: number;
  c2: number;
}

export interface SheetMeta {
  name: string;
  colWidths: Map<number, number>;
  rowHeights: Map<number, number>;
  hiddenRows: Set<number>;
  hiddenCols: Set<number>;
  styles: Map<string, CellStyle>; // key "r,c"
  merges: Range[];
  freeze: { rows: number; cols: number };
  showGrid: boolean;
  /** AutoFilter range (header row is r1) and hidden values per column. */
  filter: { range: Range; hidden: Record<number, string[]> } | null;
  /** Print setup. */
  page: PageSetup;
}

export interface PageSetup {
  orientation: 'portrait' | 'landscape';
  paper: 'letter' | 'a4' | 'legal';
  /** Margins in inches: normal 0.75/0.7, narrow 0.25, wide 1. */
  margins: 'normal' | 'narrow' | 'wide';
  printGrid: boolean;
  printHeadings: boolean;
}

export const DEFAULT_PAGE: PageSetup = { orientation: 'portrait', paper: 'letter', margins: 'normal', printGrid: false, printHeadings: false };

export const key = (r: number, c: number) => `${r},${c}`;
export const unkey = (k: string) => k.split(',').map(Number) as [number, number];

export function newSheet(name: string): SheetMeta {
  return {
    name,
    colWidths: new Map(),
    rowHeights: new Map(),
    hiddenRows: new Set(),
    hiddenCols: new Set(),
    styles: new Map(),
    merges: [],
    freeze: { rows: 0, cols: 0 },
    showGrid: true,
    filter: null,
    page: { ...DEFAULT_PAGE },
  };
}

// ---------------------------------------------------------------- A1 references

export function colName(c: number): string {
  let s = '';
  c += 1;
  while (c > 0) {
    const m = (c - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    c = Math.floor((c - 1) / 26);
  }
  return s;
}

export function colIndex(name: string): number {
  let n = 0;
  for (const ch of name.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export const a1 = (r: number, c: number) => `${colName(c)}${r + 1}`;

export function parseA1(ref: string): { r: number; c: number } | null {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d{1,7})$/.exec(ref.trim());
  if (!m) return null;
  const c = colIndex(m[1]);
  const r = Number(m[2]) - 1;
  if (r < 0 || r >= MAX_ROWS || c < 0 || c >= MAX_COLS) return null;
  return { r, c };
}

/** "A1", "A1:C3", "B:B", "3:5" → range (whole columns/rows clipped to the sheet). */
export function parseRange(ref: string): Range | null {
  const t = ref.trim();
  const [a, b] = t.split(':');
  if (b === undefined) {
    const p = parseA1(a);
    return p ? { r1: p.r, c1: p.c, r2: p.r, c2: p.c } : null;
  }
  if (/^\$?[A-Za-z]{1,3}$/.test(a) && /^\$?[A-Za-z]{1,3}$/.test(b)) {
    const c1 = colIndex(a.replace(/\$/g, ''));
    const c2 = colIndex(b.replace(/\$/g, ''));
    return { r1: 0, c1: Math.min(c1, c2), r2: MAX_ROWS - 1, c2: Math.max(c1, c2) };
  }
  if (/^\$?\d+$/.test(a) && /^\$?\d+$/.test(b)) {
    const r1 = Number(a.replace('$', '')) - 1;
    const r2 = Number(b.replace('$', '')) - 1;
    return { r1: Math.min(r1, r2), c1: 0, r2: Math.max(r1, r2), c2: MAX_COLS - 1 };
  }
  const p = parseA1(a);
  const q = parseA1(b);
  if (!p || !q) return null;
  return norm({ r1: p.r, c1: p.c, r2: q.r, c2: q.c });
}

export const norm = (r: Range): Range => ({
  r1: Math.min(r.r1, r.r2),
  c1: Math.min(r.c1, r.c2),
  r2: Math.max(r.r1, r.r2),
  c2: Math.max(r.c1, r.c2),
});

export function rangeA1(r: Range): string {
  if (r.r1 === 0 && r.r2 === MAX_ROWS - 1) return `${colName(r.c1)}:${colName(r.c2)}`;
  if (r.c1 === 0 && r.c2 === MAX_COLS - 1) return `${r.r1 + 1}:${r.r2 + 1}`;
  return r.r1 === r.r2 && r.c1 === r.c2 ? a1(r.r1, r.c1) : `${a1(r.r1, r.c1)}:${a1(r.r2, r.c2)}`;
}

export const inRange = (g: Range, r: number, c: number) => r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2;
export const intersects = (a: Range, b: Range) => a.r1 <= b.r2 && b.r1 <= a.r2 && a.c1 <= b.c2 && b.c1 <= a.c2;

/** Merge containing the cell, if any. */
export function mergeAt(s: SheetMeta, r: number, c: number): Range | undefined {
  return s.merges.find((m) => inRange(m, r, c));
}

/** Expand a range so it fully contains any merge it touches. */
export function expandForMerges(s: SheetMeta, g: Range): Range {
  let out = { ...g };
  let changed = true;
  while (changed) {
    changed = false;
    for (const m of s.merges) {
      if (intersects(m, out) && !(m.r1 >= out.r1 && m.r2 <= out.r2 && m.c1 >= out.c1 && m.c2 <= out.c2)) {
        out = { r1: Math.min(out.r1, m.r1), c1: Math.min(out.c1, m.c1), r2: Math.max(out.r2, m.r2), c2: Math.max(out.c2, m.c2) };
        changed = true;
      }
    }
  }
  return out;
}

export function cloneSheet(s: SheetMeta): SheetMeta {
  return {
    name: s.name,
    colWidths: new Map(s.colWidths),
    rowHeights: new Map(s.rowHeights),
    hiddenRows: new Set(s.hiddenRows),
    hiddenCols: new Set(s.hiddenCols),
    styles: new Map([...s.styles].map(([k, v]) => [k, { ...v }])),
    merges: s.merges.map((m) => ({ ...m })),
    freeze: { ...s.freeze },
    showGrid: s.showGrid,
    filter: s.filter ? { range: { ...s.filter.range }, hidden: JSON.parse(JSON.stringify(s.filter.hidden)) } : null,
    page: { ...s.page },
  };
}
