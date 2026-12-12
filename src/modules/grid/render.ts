import type { Book } from './engine';
import { Axis, colAxis, rowAxis } from './layout';
import { type CellStyle, type Range, type Border, colName, inRange, intersects, norm, parseA1, MAX_COLS, MAX_ROWS } from './model';

export const HEADER_H = 22;
export const FONT_STACK = "Carlito, Calibri, 'Liberation Sans', Arial, sans-serif";
export const DEFAULT_FONT = 'Calibri';
export const DEFAULT_SIZE = 11;

/** Screen geometry of the visible part of a sheet. All public values are CSS pixels. */
export class Geo {
  cols: Axis;
  rows: Axis;
  /** Row-header width and column-header height (0 when headings are hidden). */
  hw: number;
  hh: number;
  fc: number;
  fr: number;
  fw: number;
  fh: number;
  constructor(
    public book: Book,
    public s: number,
    public z: number,
    public sx: number,
    public sy: number,
    public w: number,
    public h: number,
    headings: boolean,
    extentRows: number,
  ) {
    const m = book.sheets[s];
    this.cols = colAxis(m.colWidths, m.hiddenCols);
    const filtered = book.filteredRows(s);
    this.rows = rowAxis(m.rowHeights, filtered.size ? [...m.hiddenRows, ...filtered] : m.hiddenRows);
    this.hw = headings ? Math.max(36, String(extentRows).length * 7 + 18) * z : 0;
    this.hh = headings ? HEADER_H * z : 0;
    this.fc = m.freeze.cols;
    this.fr = m.freeze.rows;
    this.fw = this.cols.pos(this.fc) * z;
    this.fh = this.rows.pos(this.fr) * z;
  }
  x(c: number) {
    return c < this.fc ? this.hw + this.cols.pos(c) * this.z : this.hw + this.fw + (this.cols.pos(c) - this.cols.pos(this.fc)) * this.z - this.sx;
  }
  y(r: number) {
    return r < this.fr ? this.hh + this.rows.pos(r) * this.z : this.hh + this.fh + (this.rows.pos(r) - this.rows.pos(this.fr)) * this.z - this.sy;
  }
  cw(c: number) {
    return this.cols.sizeOf(c) * this.z;
  }
  rh(r: number) {
    return this.rows.sizeOf(r) * this.z;
  }
  colAt(px: number): number {
    const xx = px - this.hw;
    if (xx < this.fw) return this.cols.at(Math.max(0, xx) / this.z);
    return this.cols.at((xx - this.fw + this.sx) / this.z + this.cols.pos(this.fc));
  }
  rowAt(py: number): number {
    const yy = py - this.hh;
    if (yy < this.fh) return this.rows.at(Math.max(0, yy) / this.z);
    return this.rows.at((yy - this.fh + this.sy) / this.z + this.rows.pos(this.fr));
  }
  /** Visible scrolled columns / rows (frozen ones are separate). */
  scrolledCols(): number[] {
    const out: number[] = [];
    let c = Math.max(this.fc, this.colAt(this.hw + this.fw));
    while (c < MAX_COLS && this.x(c) < this.w) {
      if (this.cols.sizeOf(c)) out.push(c);
      c++;
    }
    return out;
  }
  scrolledRows(): number[] {
    const out: number[] = [];
    let r = Math.max(this.fr, this.rowAt(this.hh + this.fh));
    let guard = 0;
    while (r < MAX_ROWS && this.y(r) < this.h && guard++ < 5000) {
      if (this.rows.sizeOf(r)) out.push(r);
      r++;
    }
    return out;
  }
  frozenCols(): number[] {
    return Array.from({ length: this.fc }, (_, i) => i).filter((c) => this.cols.sizeOf(c));
  }
  frozenRows(): number[] {
    return Array.from({ length: this.fr }, (_, i) => i).filter((r) => this.rows.sizeOf(r));
  }
  /** Screen rectangle of a range (may extend off-screen). */
  rect(g: Range) {
    const x1 = this.x(g.c1);
    const y1 = this.y(g.r1);
    return { x: x1, y: y1, w: this.x(g.c2) + this.cw(g.c2) - x1, h: this.y(g.r2) + this.rh(g.r2) - y1 };
  }
}

export function cssFont(st: CellStyle | undefined, z: number) {
  const size = (st?.size ?? DEFAULT_SIZE) * (4 / 3) * z;
  const fam = st?.font && st.font !== DEFAULT_FONT ? `'${st.font.replace(/'/g, '')}', ${FONT_STACK}` : FONT_STACK;
  return `${st?.italic ? 'italic ' : ''}${st?.bold ? 'bold ' : ''}${size.toFixed(2)}px ${fam}`;
}

export interface Colors {
  headerBg: string;
  headerText: string;
  headerLine: string;
  headerSelBg: string;
  headerSelText: string;
  accent: string;
  grid: string;
}

export function readColors(el: Element): Colors {
  const cs = getComputedStyle(el);
  const v = (n: string, d: string) => cs.getPropertyValue(n).trim() || d;
  return {
    headerBg: v('--gh-bg', '#f3f3f3'),
    headerText: v('--gh-text', '#444'),
    headerLine: v('--gh-line', '#d4d4d4'),
    headerSelBg: v('--gh-sel-bg', '#d3e9dc'),
    headerSelText: v('--gh-sel-text', '#0e6b40'),
    accent: v('--gh-accent', '#18804f'),
    grid: '#dadce0',
  };
}

export const REF_COLORS = ['#1f6feb', '#d93025', '#7b3fe4', '#188038', '#e37400', '#c2185b', '#00838f'];

/** References (same sheet only) in a formula being typed, for colored outlines. */
export function formulaRefs(text: string): { range: Range; start: number; end: number }[] {
  if (!text.startsWith('=')) return [];
  const out: { range: Range; start: number; end: number }[] = [];
  const re = /(?<![A-Za-z0-9_!.'"])(\$?[A-Za-z]{1,3}\$?\d{1,7})(?::(\$?[A-Za-z]{1,3}\$?\d{1,7}))?(?![A-Za-z0-9_(!])/g;
  let inStr = false;
  let m: RegExpExecArray | null;
  const strMask = new Set<number>();
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') inStr = !inStr;
    if (inStr) strMask.add(i);
  }
  while ((m = re.exec(text))) {
    if (strMask.has(m.index)) continue;
    const a = parseA1(m[1].replace(/\$/g, ''));
    const b = m[2] ? parseA1(m[2].replace(/\$/g, '')) : a;
    if (!a || !b) continue;
    out.push({ range: norm({ r1: a.r, c1: a.c, r2: b.r, c2: b.c }), start: m.index, end: m.index + m[0].length });
  }
  return out;
}

export interface DrawState {
  sel: Range;
  active: { r: number; c: number };
  editing: boolean;
  /** Fill-handle drag preview. */
  fillTo: Range | null;
  clip: Range | null;
  refs: { range: Range; color: string }[];
  showFormulas: boolean;
  /** Resize guide (x or y in CSS px). */
  guide: { axis: 'x' | 'y'; at: number } | null;
}

function borderLine(ctx: CanvasRenderingContext2D, b: Border, x1: number, y1: number, x2: number, y2: number, z: number) {
  const width = b.style === 'medium' ? 2 : b.style === 'thick' ? 3 : 1;
  ctx.strokeStyle = b.color || '#000';
  ctx.lineWidth = width * Math.max(1, Math.round(z));
  ctx.setLineDash(b.style === 'dashed' ? [4 * z, 2 * z] : b.style === 'dotted' ? [1 * z, 2 * z] : []);
  const off = width % 2 ? 0.5 : 0;
  const vert = x1 === x2;
  const line = (d: number) => {
    ctx.beginPath();
    if (vert) {
      ctx.moveTo(Math.round(x1) + off + d, y1);
      ctx.lineTo(Math.round(x2) + off + d, y2);
    } else {
      ctx.moveTo(x1, Math.round(y1) + off + d);
      ctx.lineTo(x2, Math.round(y2) + off + d);
    }
    ctx.stroke();
  };
  if (b.style === 'double') {
    ctx.lineWidth = 1;
    line(-1);
    line(1);
  } else line(0);
  ctx.setLineDash([]);
}

/** Wrap text into lines that fit `width` using the context's current font. */
export function wrapLines(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    const words = para.split(/(\s+)/);
    let line = '';
    for (const w of words) {
      const next = line + w;
      if (line && ctx.measureText(next).width > width) {
        out.push(line.trimEnd());
        line = w.trimStart();
        // Break very long words.
        while (ctx.measureText(line).width > width && line.length > 1) {
          let k = line.length - 1;
          while (k > 1 && ctx.measureText(line.slice(0, k)).width > width) k--;
          out.push(line.slice(0, k));
          line = line.slice(k);
        }
      } else line = next;
    }
    out.push(line);
  }
  return out;
}

function fitGeneral(ctx: CanvasRenderingContext2D, v: number, width: number): string {
  for (let p = 11; p >= 1; p--) {
    const t = String(Number(v.toPrecision(p)));
    if (ctx.measureText(t).width <= width) return t;
    const [mant, ex] = v.toExponential(Math.max(0, p - 5)).split('e');
    const e = `${mant}E${ex.startsWith('-') ? '-' : '+'}${ex.replace(/[+-]/, '').padStart(2, '0')}`;
    if (ctx.measureText(e).width <= width) return e;
  }
  return '#';
}

export function drawSheet(ctx: CanvasRenderingContext2D, g: Geo, st: DrawState, col: Colors) {
  const { book, s } = g;
  const meta = book.sheets[s];
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, g.w, g.h);

  const fcols = g.frozenCols();
  const frows = g.frozenRows();
  const scols = g.scrolledCols();
  const srows = g.scrolledRows();
  const cx = g.hw + g.fw;
  const cy = g.hh + g.fh;
  const regions: [number[], number[], number, number, number, number][] = [
    [srows, scols, cx, cy, g.w - cx, g.h - cy],
    [frows, scols, cx, g.hh, g.w - cx, g.fh],
    [srows, fcols, g.hw, cy, g.fw, g.h - cy],
    [frows, fcols, g.hw, g.hh, g.fw, g.fh],
  ];
  for (const [rows, cols, x, y, w, h] of regions) {
    if (!rows.length || !cols.length || w <= 0 || h <= 0) continue;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    drawRegion(ctx, g, rows, cols, st);
    ctx.restore();
  }

  // Overlays clipped to the cell area.
  ctx.save();
  ctx.beginPath();
  ctx.rect(g.hw, g.hh, g.w - g.hw, g.h - g.hh);
  ctx.clip();
  drawSelection(ctx, g, st, col);
  if (g.fc || g.fr) {
    ctx.strokeStyle = '#9aa0a6';
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (g.fr) {
      ctx.moveTo(g.hw, Math.round(cy) - 0.5);
      ctx.lineTo(g.w, Math.round(cy) - 0.5);
    }
    if (g.fc) {
      ctx.moveTo(Math.round(cx) - 0.5, g.hh);
      ctx.lineTo(Math.round(cx) - 0.5, g.h);
    }
    ctx.stroke();
  }
  ctx.restore();

  if (g.hh) drawHeaders(ctx, g, st, col, [...fcols, ...scols], [...frows, ...srows]);
  if (st.guide) {
    ctx.strokeStyle = col.accent;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    if (st.guide.axis === 'x') {
      ctx.moveTo(Math.round(st.guide.at) + 0.5, 0);
      ctx.lineTo(Math.round(st.guide.at) + 0.5, g.h);
    } else {
      ctx.moveTo(0, Math.round(st.guide.at) + 0.5);
      ctx.lineTo(g.w, Math.round(st.guide.at) + 0.5);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }
  void meta;
  ctx.restore();
}

function drawRegion(ctx: CanvasRenderingContext2D, g: Geo, rows: number[], cols: number[], st: DrawState) {
  const { book, s, z } = g;
  const meta = book.sheets[s];
  const area = { r1: rows[0], r2: rows[rows.length - 1], c1: cols[0], c2: cols[cols.length - 1] };
  const merges = meta.merges.filter((m) => intersects(m, area));
  const inMerge = (r: number, c: number) => merges.length > 0 && merges.some((m) => inRange(m, r, c));
  const lastC = cols[cols.length - 1];
  const filter = meta.filter;

  // 1. Fills.
  for (const r of rows) {
    const y = g.y(r);
    const h = g.rh(r);
    for (const c of cols) {
      const fill = meta.styles.get(`${r},${c}`)?.fill;
      if (fill && !inMerge(r, c)) {
        ctx.fillStyle = fill;
        ctx.fillRect(g.x(c), y, g.cw(c), h);
      }
    }
  }
  // 2. Gridlines (under fills' edges, like Excel's: filled cells hide them).
  if (meta.showGrid) {
    ctx.strokeStyle = '#dadce0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const top = g.y(rows[0]);
    const bottom = g.y(area.r2) + g.rh(area.r2);
    const left = g.x(cols[0]);
    const right = g.x(lastC) + g.cw(lastC);
    for (const c of cols) {
      const x = Math.round(g.x(c) + g.cw(c)) - 0.5;
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
    }
    for (const r of rows) {
      const y = Math.round(g.y(r) + g.rh(r)) - 0.5;
      ctx.moveTo(left, y);
      ctx.lineTo(right, y);
    }
    ctx.stroke();
  }
  // 3. Merged areas: blank out gridlines, then fill.
  for (const m of merges) {
    const R = g.rect(m);
    const fill = meta.styles.get(`${m.r1},${m.c1}`)?.fill;
    ctx.fillStyle = fill ?? '#ffffff';
    ctx.fillRect(R.x, R.y, R.w - 1, R.h - 1);
  }
  // 4. Text.
  for (const r of rows) {
    for (const c of cols) {
      if (inMerge(r, c)) continue;
      drawText(ctx, g, r, c, g.x(c), g.y(r), g.cw(c), g.rh(r), st, cols);
    }
  }
  for (const m of merges) {
    const R = g.rect(m);
    drawText(ctx, g, m.r1, m.c1, R.x, R.y, R.w, R.h, st, null);
  }
  // 5. Borders.
  for (const r of rows) {
    for (const c of cols) {
      const cs = meta.styles.get(`${r},${c}`);
      if (!cs || !(cs.bt || cs.br || cs.bb || cs.bl)) continue;
      const m = inMerge(r, c) ? merges.find((mm) => inRange(mm, r, c)) : undefined;
      const x = g.x(c);
      const y = g.y(r);
      const w = g.cw(c);
      const h = g.rh(r);
      if (cs.bt && (!m || r === m.r1)) borderLine(ctx, cs.bt, x, y - 0.5, x + w, y - 0.5, z);
      if (cs.bb && (!m || r === m.r2)) borderLine(ctx, cs.bb, x, y + h - 1, x + w, y + h - 1, z);
      if (cs.bl && (!m || c === m.c1)) borderLine(ctx, cs.bl, x - 0.5, y, x - 0.5, y + h, z);
      if (cs.br && (!m || c === m.c2)) borderLine(ctx, cs.br, x + w - 1, y, x + w - 1, y + h, z);
    }
  }
  // 6. AutoFilter buttons.
  if (filter && rows.includes(filter.range.r1)) {
    const r = filter.range.r1;
    for (const c of cols) {
      if (c < filter.range.c1 || c > filter.range.c2) continue;
      const b = filterButtonRect(g, r, c);
      const on = (filter.hidden[c] ?? []).length > 0;
      ctx.fillStyle = on ? '#e6f4ea' : '#f8f9fa';
      ctx.strokeStyle = '#9aa0a6';
      ctx.lineWidth = 1;
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1);
      ctx.fillStyle = on ? '#188038' : '#444';
      ctx.beginPath();
      const mx = b.x + b.w / 2;
      const my = b.y + b.h / 2;
      if (on) {
        // Funnel.
        ctx.moveTo(mx - 4 * z, my - 3 * z);
        ctx.lineTo(mx + 4 * z, my - 3 * z);
        ctx.lineTo(mx + 1 * z, my + 1 * z);
        ctx.lineTo(mx + 1 * z, my + 4 * z);
        ctx.lineTo(mx - 1 * z, my + 4 * z);
        ctx.lineTo(mx - 1 * z, my + 1 * z);
      } else {
        ctx.moveTo(mx - 3.5 * z, my - 1.5 * z);
        ctx.lineTo(mx + 3.5 * z, my - 1.5 * z);
        ctx.lineTo(mx, my + 2.5 * z);
      }
      ctx.closePath();
      ctx.fill();
    }
  }
}

export function filterButtonRect(g: Geo, r: number, c: number) {
  const size = Math.min(16 * g.z, g.rh(r) - 2);
  return { x: g.x(c) + g.cw(c) - size - 2, y: g.y(r) + g.rh(r) - size - 2, w: size, h: size };
}

function drawText(
  ctx: CanvasRenderingContext2D,
  g: Geo,
  r: number,
  c: number,
  x: number,
  y: number,
  w: number,
  h: number,
  st: DrawState,
  spillCols: number[] | null,
) {
  const { book, s, z } = g;
  if (st.editing && st.active.r === r && st.active.c === c) return;
  const cs = book.sheets[s].styles.get(`${r},${c}`);
  let text: string;
  let color: string | undefined;
  let align: 'left' | 'center' | 'right';
  let isNumber = false;
  if (st.showFormulas) {
    text = book.editText(s, r, c);
    if (!text) return;
    align = cs?.h ?? 'left';
  } else {
    const v = book.value(s, r, c);
    if (v === null || v === undefined || v === '') return;
    const view = book.view(s, r, c);
    text = view.text;
    color = view.color;
    align = view.align;
    isNumber = typeof v === 'number';
    if (!text) return;
  }
  ctx.font = cssFont(cs, z);
  ctx.fillStyle = color ?? cs?.color ?? '#000000';
  const pad = 3 * z;
  let tw = ctx.measureText(text).width;
  const avail = w - pad * 2 - (book.sheets[s].filter?.range.r1 === r ? 16 * z : 0);
  if (isNumber && !cs?.wrap && tw > avail) {
    const fmt = cs?.numFmt;
    const v = book.value(s, r, c) as number;
    text = !fmt || /^general$/i.test(fmt) ? fitGeneral(ctx, v, avail) : '#';
    if (text === '#' || ctx.measureText(text).width > avail) {
      const hw = ctx.measureText('#').width || 1;
      text = '#'.repeat(Math.max(1, Math.floor(avail / hw)));
    }
    tw = ctx.measureText(text).width;
  }
  const lineH = (cs?.size ?? DEFAULT_SIZE) * (4 / 3) * z * 1.2;
  if (cs?.wrap) {
    const lines = wrapLines(ctx, text, Math.max(4, w - pad * 2));
    const total = lines.length * lineH;
    let ty = cs.v === 'top' ? y + 2 * z : cs.v === 'middle' ? y + (h - total) / 2 : y + h - total - 2 * z;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.textBaseline = 'top';
    for (const line of lines) {
      const lw = ctx.measureText(line).width;
      const tx = align === 'center' ? x + (w - lw) / 2 : align === 'right' ? x + w - pad - lw : x + pad;
      ctx.fillText(line, tx, ty + lineH * 0.1);
      decorate(ctx, cs, tx, ty + lineH * 0.1, lw, lineH / 1.2, z);
      ty += lineH;
    }
    ctx.restore();
    return;
  }
  // Single line; text may spill into empty neighbours.
  let left = x;
  let right = x + w;
  const lines = text.includes('\n') ? text.split('\n') : null;
  if (lines) text = lines[0];
  if (!isNumber && spillCols && tw > w - pad * 2) {
    const idx = spillCols.indexOf(c);
    if (align === 'left' || align === 'center') {
      for (let k = idx + 1; k < spillCols.length && right - x < tw + pad * 2; k++) {
        const nc = spillCols[k];
        if (!book.isEmpty(s, r, nc) || book.sheets[s].merges.some((m) => inRange(m, r, nc))) break;
        const nx = g.x(nc);
        ctx.fillStyle = book.sheets[s].styles.get(`${r},${nc}`)?.fill ?? '#ffffff';
        ctx.fillRect(nx - 1, y, g.cw(nc), h - 1);
        right = nx + g.cw(nc);
      }
    }
    if (align === 'right' || align === 'center') {
      for (let k = idx - 1; k >= 0 && right - left < tw + pad * 2; k--) {
        const nc = spillCols[k];
        if (!book.isEmpty(s, r, nc) || book.sheets[s].merges.some((m) => inRange(m, r, nc))) break;
        const nx = g.x(nc);
        ctx.fillStyle = book.sheets[s].styles.get(`${r},${nc}`)?.fill ?? '#ffffff';
        ctx.fillRect(nx, y, g.cw(nc), h - 1);
        left = nx;
      }
    }
    ctx.fillStyle = color ?? cs?.color ?? '#000000';
  }
  let tx: number;
  if (align === 'center') tx = x + (w - tw) / 2;
  else if (align === 'right') tx = x + w - pad - tw - (book.sheets[s].filter?.range.r1 === r ? 16 * z : 0);
  else tx = x + pad;
  let ty: number;
  const fontPx = (cs?.size ?? DEFAULT_SIZE) * (4 / 3) * z;
  if (cs?.v === 'top') {
    ctx.textBaseline = 'top';
    ty = y + 2 * z;
  } else if (cs?.v === 'middle') {
    ctx.textBaseline = 'middle';
    ty = y + h / 2;
  } else {
    ctx.textBaseline = 'alphabetic';
    ty = y + h - 4 * z;
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, y, right - left, h);
  ctx.clip();
  ctx.fillText(text, tx, ty);
  const top = ctx.textBaseline === 'top' ? ty : ctx.textBaseline === 'middle' ? ty - fontPx / 2 : ty - fontPx * 0.8;
  decorate(ctx, cs, tx, top, tw, fontPx, z);
  ctx.restore();
}

function decorate(ctx: CanvasRenderingContext2D, cs: CellStyle | undefined, x: number, top: number, w: number, fontPx: number, z: number) {
  if (!cs?.underline && !cs?.strike) return;
  ctx.strokeStyle = ctx.fillStyle as string;
  ctx.lineWidth = Math.max(1, z);
  ctx.beginPath();
  if (cs.underline) {
    const uy = Math.round(top + fontPx * 0.95) + 0.5;
    ctx.moveTo(x, uy);
    ctx.lineTo(x + w, uy);
  }
  if (cs.strike) {
    const sy = Math.round(top + fontPx * 0.5) + 0.5;
    ctx.moveTo(x, sy);
    ctx.lineTo(x + w, sy);
  }
  ctx.stroke();
}

function drawSelection(ctx: CanvasRenderingContext2D, g: Geo, st: DrawState, col: Colors) {
  const z = g.z;
  // Formula references while typing.
  for (const ref of st.refs) {
    const R = g.rect(ref.range);
    ctx.fillStyle = ref.color + '1f';
    ctx.fillRect(R.x, R.y, R.w, R.h);
    ctx.strokeStyle = ref.color;
    ctx.lineWidth = 2;
    ctx.strokeRect(R.x + 0.5, R.y + 0.5, R.w - 1, R.h - 1);
  }
  const R = g.rect(st.sel);
  const multi = st.sel.r1 !== st.sel.r2 || st.sel.c1 !== st.sel.c2;
  if (multi) {
    // Shade the range except the active cell, which stays clear like in desktop spreadsheets.
    const m = g.book.sheets[g.s].merges.find((mm) => inRange(mm, st.active.r, st.active.c));
    const A = g.rect(m ?? { r1: st.active.r, c1: st.active.c, r2: st.active.r, c2: st.active.c });
    ctx.fillStyle = 'rgba(24, 128, 79, 0.12)';
    ctx.beginPath();
    ctx.rect(R.x, R.y, R.w, R.h);
    ctx.rect(A.x, A.y, A.w, A.h);
    ctx.fill('evenodd');
  }
  if (st.fillTo) {
    const F = g.rect(st.fillTo);
    ctx.setLineDash([3, 2]);
    ctx.strokeStyle = '#5f6368';
    ctx.lineWidth = 1;
    ctx.strokeRect(F.x + 0.5, F.y + 0.5, F.w - 1, F.h - 1);
    ctx.setLineDash([]);
  }
  if (st.clip) {
    const C = g.rect(st.clip);
    ctx.setLineDash([5, 3]);
    ctx.strokeStyle = col.accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(C.x + 1, C.y + 1, C.w - 2, C.h - 2);
    ctx.setLineDash([]);
  }
  ctx.strokeStyle = col.accent;
  ctx.lineWidth = 2;
  ctx.strokeRect(Math.round(R.x) + 0.5, Math.round(R.y) + 0.5, Math.round(R.w) - 1, Math.round(R.h) - 1);
  if (!st.editing) {
    const hs = 6 * Math.min(1.5, Math.max(0.8, z));
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(R.x + R.w - hs / 2 - 2, R.y + R.h - hs / 2 - 2, hs + 2, hs + 2);
    ctx.fillStyle = col.accent;
    ctx.fillRect(R.x + R.w - hs / 2 - 1, R.y + R.h - hs / 2 - 1, hs, hs);
  }
}

/** The fill handle's hit box (CSS px). */
export function fillHandleRect(g: Geo, sel: Range) {
  const R = g.rect(sel);
  const hs = 8 * Math.min(1.5, Math.max(0.8, g.z));
  return { x: R.x + R.w - hs / 2 - 1, y: R.y + R.h - hs / 2 - 1, w: hs + 2, h: hs + 2 };
}

function drawHeaders(ctx: CanvasRenderingContext2D, g: Geo, st: DrawState, col: Colors, cols: number[], rows: number[]) {
  const z = g.z;
  const sel = st.sel;
  ctx.font = `${(11 * z).toFixed(1)}px 'Segoe UI', Inter, Ubuntu, 'Noto Sans', sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  const whole = (axis: 'r' | 'c') => (axis === 'c' ? sel.r1 === 0 && sel.r2 === MAX_ROWS - 1 : sel.c1 === 0 && sel.c2 === MAX_COLS - 1);

  // Column header band.
  ctx.save();
  ctx.beginPath();
  ctx.rect(g.hw, 0, g.w - g.hw, g.hh);
  ctx.clip();
  ctx.fillStyle = col.headerBg;
  ctx.fillRect(g.hw, 0, g.w - g.hw, g.hh);
  for (const c of cols) {
    const x = g.x(c);
    const w = g.cw(c);
    const on = c >= sel.c1 && c <= sel.c2;
    if (on) {
      ctx.fillStyle = whole('c') ? col.accent : col.headerSelBg;
      ctx.fillRect(x, 0, w, g.hh);
      ctx.fillStyle = col.accent;
      ctx.fillRect(x, g.hh - 2, w, 2);
    }
    ctx.fillStyle = on ? (whole('c') ? '#fff' : col.headerSelText) : col.headerText;
    if (w > 8) ctx.fillText(colName(c), x + w / 2, g.hh / 2 + 0.5);
    ctx.fillStyle = col.headerLine;
    ctx.fillRect(Math.round(x + w) - 1, 0, 1, g.hh);
  }
  ctx.fillStyle = col.headerLine;
  ctx.fillRect(g.hw, g.hh - 1, g.w - g.hw, 1);
  ctx.restore();

  // Row header band.
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, g.hh, g.hw, g.h - g.hh);
  ctx.clip();
  ctx.fillStyle = col.headerBg;
  ctx.fillRect(0, g.hh, g.hw, g.h - g.hh);
  const filtered = g.book.filteredRows(g.s);
  for (const r of rows) {
    const y = g.y(r);
    const h = g.rh(r);
    const on = r >= sel.r1 && r <= sel.r2;
    if (on) {
      ctx.fillStyle = whole('r') ? col.accent : col.headerSelBg;
      ctx.fillRect(0, y, g.hw, h);
      ctx.fillStyle = col.accent;
      ctx.fillRect(g.hw - 2, y, 2, h);
    }
    const isFilteredView = filtered.size > 0 && g.book.sheets[g.s].filter && r > g.book.sheets[g.s].filter!.range.r1 && r <= g.book.sheets[g.s].filter!.range.r2;
    ctx.fillStyle = on ? (whole('r') ? '#fff' : col.headerSelText) : isFilteredView ? '#1a73e8' : col.headerText;
    if (h > 8) ctx.fillText(String(r + 1), g.hw / 2, y + h / 2 + 0.5);
    ctx.fillStyle = col.headerLine;
    ctx.fillRect(0, Math.round(y + h) - 1, g.hw, 1);
  }
  ctx.fillStyle = col.headerLine;
  ctx.fillRect(g.hw - 1, g.hh, 1, g.h - g.hh);
  ctx.restore();

  // Corner (select all).
  ctx.fillStyle = col.headerBg;
  ctx.fillRect(0, 0, g.hw, g.hh);
  ctx.fillStyle = col.headerLine;
  ctx.fillRect(g.hw - 1, 0, 1, g.hh);
  ctx.fillRect(0, g.hh - 1, g.hw, 1);
  ctx.fillStyle = '#b0b0b0';
  ctx.beginPath();
  ctx.moveTo(g.hw - 4, g.hh - 4 - 9 * z);
  ctx.lineTo(g.hw - 4, g.hh - 4);
  ctx.lineTo(g.hw - 4 - 9 * z, g.hh - 4);
  ctx.closePath();
  ctx.fill();
  ctx.textAlign = 'left';
}
