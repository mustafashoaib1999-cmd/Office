import type { Book, Raw } from './engine';
import { inputRaw, shiftFormula } from './engine';
import { type CellStyle, type Range, key, norm, rangeA1, parseRange, MAX_ROWS, MAX_COLS, a1, mergeAt } from './model';
import { parseCsv } from './csv';
import { rowAxis, colAxis } from './layout';
import { cssFont } from './render';
import { type GridSession, sel, setSel, selectCell, extendTo, useGridView, activeSession, cellSel, type Editing } from './session';
import { toast } from '../../state/ui';

// ---------------------------------------------------------------- editing

export function beginEdit(s: GridSession, text: string | null, mode: Editing['mode'], from: Editing['from'] = 'cell') {
  const cur = sel(s);
  const sheet = s.book.active;
  const orig = s.book.editText(sheet, cur.r, cur.c);
  const t = text ?? orig;
  // Typing over the sheet ends a pending cut/copy, as in desktop spreadsheets.
  if (useGridView.getState().clip?.cut) useGridView.getState().set({ clip: null });
  useGridView.getState().set({
    editing: { id: s.id, sheet, r: cur.r, c: cur.c, text: t, mode, from, ref: null, caret: t.length },
  });
  origText = orig;
}
let origText = '';

export function cancelEdit() {
  useGridView.getState().set({ editing: null });
}

/** Commit the cell being edited. `all` writes the text into every selected cell (Ctrl+Enter). */
export function commitEdit(all = false): boolean {
  const ed = useGridView.getState().editing;
  if (!ed) return false;
  const s = activeSession();
  useGridView.getState().set({ editing: null });
  if (!s || s.id !== ed.id) return false;
  let text = ed.text;
  // Close unbalanced parentheses in formulas, like desktop spreadsheets do.
  if (text.startsWith('=')) {
    let depth = 0;
    let inStr = false;
    for (const ch of text) {
      if (ch === '"') inStr = !inStr;
      else if (!inStr && ch === '(') depth++;
      else if (!inStr && ch === ')') depth--;
    }
    if (depth > 0 && !inStr) text += ')'.repeat(depth);
  }
  if (!all && text === origText) return true;
  const target = all ? sel(s).range : { r1: ed.r, c1: ed.c, r2: ed.r, c2: ed.c };
  try {
    s.book.setInput(ed.sheet, s.book.clipToUsed(ed.sheet, target), text);
    if (!all) widenForNumber(s, ed.sheet, ed.r, ed.c);
  } catch (e) {
    toast('error', "Couldn't enter that", e instanceof Error ? e.message : String(e));
  }
  return true;
}

/**
 * A number or date that does not fit shows as ####. Like desktop spreadsheets, typing one into a
 * column whose width was never set widens the column to fit.
 */
function widenForNumber(s: GridSession, sheet: number, r: number, c: number) {
  const m = s.book.sheets[sheet];
  if (m.colWidths.has(c) || m.merges.some((g) => c >= g.c1 && c <= g.c2 && r >= g.r1 && r <= g.r2)) return;
  if (typeof s.book.value(sheet, r, c) !== 'number') return;
  const ctx = mctx();
  if (!ctx) return;
  const st = s.book.style(sheet, r, c);
  ctx.font = cssFont(st, 1);
  const w = Math.ceil(ctx.measureText(s.book.view(sheet, r, c).text).width + 10);
  if (w > 72) {
    m.colWidths.set(c, Math.min(400, w));
    s.book.changed();
  }
}

// ---------------------------------------------------------------- navigation

function axes(s: GridSession) {
  const m = s.book.sheets[s.book.active];
  const filtered = s.book.filteredRows(s.book.active);
  return {
    rows: rowAxis(m.rowHeights, filtered.size ? [...m.hiddenRows, ...filtered] : m.hiddenRows),
    cols: colAxis(m.colWidths, m.hiddenCols),
  };
}

/** Ctrl+arrow: jump to the edge of the current data block. */
export function dataEdge(book: Book, sheet: number, r: number, c: number, dr: number, dc: number): { r: number; c: number } {
  const maxR = MAX_ROWS - 1;
  const maxC = MAX_COLS - 1;
  const empty = (rr: number, cc: number) => book.isEmpty(sheet, rr, cc);
  const u = book.used(sheet);
  const limitR = dr > 0 ? Math.max(u.rows, r) + 1 : 0;
  const limitC = dc > 0 ? Math.max(u.cols, c) + 1 : 0;
  let nr = r + dr;
  let nc = c + dc;
  const out = () => nr < 0 || nc < 0 || nr > maxR || nc > maxC;
  if (out()) return { r, c };
  const beyond = () => (dr > 0 && nr > limitR) || (dc > 0 && nc > limitC);
  if (!empty(r, c) && !empty(nr, nc)) {
    // Inside a block: go to its last filled cell.
    while (!out() && !empty(nr, nc)) {
      nr += dr;
      nc += dc;
    }
    return { r: nr - dr, c: nc - dc };
  }
  // Skip blanks to the next filled cell, or the sheet edge.
  while (!out() && empty(nr, nc)) {
    if (beyond()) return { r: dr > 0 ? maxR : dr < 0 ? 0 : r, c: dc > 0 ? maxC : dc < 0 ? 0 : c };
    nr += dr;
    nc += dc;
  }
  if (out()) return { r: Math.max(0, Math.min(maxR, nr - dr)), c: Math.max(0, Math.min(maxC, nc - dc)) };
  return { r: nr, c: nc };
}

/** Move the active cell (or extend the selection) by rows/cols, skipping hidden ones and merges. */
export function move(s: GridSession, dr: number, dc: number, opts: { extend?: boolean; jump?: boolean } = {}) {
  const cur = sel(s);
  const { rows, cols } = axes(s);
  const from = opts.extend ? cur.focus : { r: cur.r, c: cur.c };
  let r = from.r;
  let c = from.c;
  if (opts.jump) {
    const p = dataEdge(s.book, s.book.active, r, c, Math.sign(dr), Math.sign(dc));
    r = p.r;
    c = p.c;
  } else {
    // Step out of a merge from its far edge.
    const m = !opts.extend ? mergeAt(s.book.sheets[s.book.active], r, c) : undefined;
    if (m) {
      if (dr > 0) r = m.r2;
      if (dc > 0) c = m.c2;
    }
    if (dr) r = rows.step(r, dr);
    if (dc) c = cols.step(c, dc);
  }
  if (opts.extend) extendTo(s, r, c);
  else selectCell(s, r, c);
}

/** Enter/Tab inside a multi-cell selection cycle through it, like desktop spreadsheets. */
export const nav = { tabCol: null as number | null };

export function moveWithin(s: GridSession, dr: number, dc: number) {
  const cur = sel(s);
  const g = cur.range;
  const m = mergeAt(s.book.sheets[s.book.active], cur.r, cur.c);
  const single = (g.r1 === g.r2 && g.c1 === g.c2) || (!!m && m.r1 === g.r1 && m.r2 === g.r2 && m.c1 === g.c1 && m.c2 === g.c2);
  if (single) {
    // Tab across a row, then Enter returns to the column where the row was started.
    if (dc) {
      if (nav.tabCol === null) nav.tabCol = cur.c;
      return move(s, 0, dc);
    }
    if (dr > 0 && nav.tabCol !== null) {
      const c = nav.tabCol;
      nav.tabCol = null;
      const { rows } = axes(s);
      return selectCell(s, rows.step(m ? m.r2 : cur.r, 1), c);
    }
    nav.tabCol = null;
    return move(s, dr, dc);
  }
  let { r, c } = cur;
  if (dr) {
    r += dr;
    if (r > g.r2) {
      r = g.r1;
      c = c + 1 > g.c2 ? g.c1 : c + 1;
    } else if (r < g.r1) {
      r = g.r2;
      c = c - 1 < g.c1 ? g.c2 : c - 1;
    }
  } else {
    c += dc;
    if (c > g.c2) {
      c = g.c1;
      r = r + 1 > g.r2 ? g.r1 : r + 1;
    } else if (c < g.c1) {
      c = g.c2;
      r = r - 1 < g.r1 ? g.r2 : r - 1;
    }
  }
  setSel(s, { ...cur, r, c });
}

export function goTo(s: GridSession, ref: string): boolean {
  const t = ref.trim();
  const bang = t.lastIndexOf('!');
  let sheetName: string | null = null;
  let addr = t;
  if (bang > 0) {
    sheetName = t.slice(0, bang).replace(/^'|'$/g, '').replace(/''/g, "'");
    addr = t.slice(bang + 1);
  }
  if (sheetName !== null) {
    const i = s.book.sheets.findIndex((m) => m.name.toLowerCase() === sheetName!.toLowerCase());
    if (i < 0) return false;
    s.book.setActive(i);
  }
  const g = parseRange(addr);
  if (!g) return false;
  setSel(s, { r: g.r1, c: g.c1, range: g, focus: { r: g.r2, c: g.c2 } });
  return true;
}

export function selectAll(s: GridSession) {
  const cur = sel(s);
  const region = s.book.currentRegion(s.book.active, cur.r, cur.c);
  const single = region.r1 === region.r2 && region.c1 === region.c2;
  const same = cur.range.r1 === region.r1 && cur.range.r2 === region.r2 && cur.range.c1 === region.c1 && cur.range.c2 === region.c2;
  if (!single && !same) setSel(s, { ...cur, range: region, focus: { r: region.r2, c: region.c2 } });
  else setSel(s, { ...cur, range: { r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: MAX_COLS - 1 }, focus: { r: MAX_ROWS - 1, c: MAX_COLS - 1 } });
}

export function selectColumns(s: GridSession) {
  const cur = sel(s);
  setSel(s, { ...cur, range: { r1: 0, r2: MAX_ROWS - 1, c1: cur.range.c1, c2: cur.range.c2 } });
}
export function selectRows(s: GridSession) {
  const cur = sel(s);
  setSel(s, { ...cur, range: { c1: 0, c2: MAX_COLS - 1, r1: cur.range.r1, r2: cur.range.r2 } });
}

export const isWholeCols = (g: Range) => g.r1 === 0 && g.r2 === MAX_ROWS - 1;
export const isWholeRows = (g: Range) => g.c1 === 0 && g.c2 === MAX_COLS - 1;

// ---------------------------------------------------------------- clipboard

let lastCopyText: string | null = null;

/** Text placed on the clipboard for a range: displayed values as TSV (quoted when needed). */
export function rangeToTsv(book: Book, sheet: number, g: Range): string {
  const r = book.clipToUsed(sheet, g);
  const out: string[] = [];
  for (let row = r.r1; row <= r.r2; row++) {
    const cells: string[] = [];
    for (let col = r.c1; col <= r.c2; col++) {
      const t = book.view(sheet, row, col).text;
      cells.push(/[\t\n"]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t);
    }
    out.push(cells.join('\t'));
  }
  return out.join('\n');
}

function escapeHtml(t: string) {
  return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function rangeToHtml(book: Book, sheet: number, g: Range): string {
  const r = book.clipToUsed(sheet, g);
  let h = '<table>';
  for (let row = r.r1; row <= r.r2; row++) {
    h += '<tr>';
    for (let col = r.c1; col <= r.c2; col++) {
      const st = book.style(sheet, row, col);
      const css = [st?.bold ? 'font-weight:bold' : '', st?.italic ? 'font-style:italic' : '', st?.color ? `color:${st.color}` : '', st?.fill ? `background:${st.fill}` : '']
        .filter(Boolean)
        .join(';');
      h += `<td${css ? ` style="${css}"` : ''}>${escapeHtml(book.view(sheet, row, col).text)}</td>`;
    }
    h += '</tr>';
  }
  return h + '</table>';
}

export function copySelection(s: GridSession, cut: boolean): { text: string; html: string } {
  const g = sel(s).range;
  const text = rangeToTsv(s.book, s.book.active, g);
  lastCopyText = text;
  useGridView.getState().set({ clip: { id: s.id, sheet: s.book.active, range: s.book.clipToUsed(s.book.active, g), cut } });
  return { text, html: rangeToHtml(s.book, s.book.active, g) };
}

export type PasteMode = 'all' | 'values' | 'formats' | 'formulas' | 'transpose';

/** Paste: our own copy when the clipboard still holds it (formulas and formats), otherwise plain text. */
export function pasteText(s: GridSession, text: string, mode: PasteMode = 'all') {
  const clip = useGridView.getState().clip;
  const norm2 = (t: string) => t.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  if (clip && lastCopyText !== null && norm2(text) === norm2(lastCopyText)) {
    return pasteInternal(s, mode);
  }
  if (!text) return;
  const rows = parseCsv(text.replace(/\r\n?/g, '\n').replace(/\n$/, ''), '\t');
  const cur = sel(s);
  const sheet = s.book.active;
  const top = cur.range.r1;
  const left = cur.range.c1;
  const data: Raw[][] = [];
  const fmts: [number, number, string][] = [];
  const grid = mode === 'transpose' ? rows[0].map((_, j) => rows.map((r) => r[j] ?? '')) : rows;
  grid.forEach((row, i) =>
    data.push(
      row.map((t, j) => {
        const p = inputRaw(t, s.book.style(sheet, top + i, left + j)?.numFmt);
        if (p.fmt) fmts.push([top + i, left + j, p.fmt]);
        return p.raw;
      }),
    ),
  );
  const g = { r1: top, c1: left, r2: Math.min(MAX_ROWS - 1, top + data.length - 1), c2: Math.min(MAX_COLS - 1, left + Math.max(...data.map((r) => r.length)) - 1) };
  s.book.cellsOp(sheet, g, 'Paste', () => {
    s.book.hf.setCellContents(s.book.addr(sheet, top, left), data.map((r) => Array.from({ length: g.c2 - g.c1 + 1 }, (_, j) => r[j] ?? null)));
    for (const [r, c, f] of fmts) s.book.sheets[sheet].styles.set(key(r, c), { ...(s.book.sheets[sheet].styles.get(key(r, c)) ?? {}), numFmt: f });
  });
  setSel(s, { ...cur, range: g, focus: { r: g.r2, c: g.c2 } });
}

function pasteInternal(s: GridSession, mode: PasteMode) {
  const clip = useGridView.getState().clip!;
  const src = getSrcBook(clip.id);
  if (!src) return;
  const book = s.book;
  const dstSheet = book.active;
  const cur = sel(s);
  const g = clip.range;
  const h = g.r2 - g.r1 + 1;
  const w = g.c2 - g.c1 + 1;
  const transpose = mode === 'transpose';
  const outH = transpose ? w : h;
  const outW = transpose ? h : w;
  // Repeat the copied block when the selection is a whole multiple of it.
  const selH = cur.range.r2 - cur.range.r1 + 1;
  const selW = cur.range.c2 - cur.range.c1 + 1;
  const tileR = !clip.cut && selH % outH === 0 && selH > outH ? selH / outH : 1;
  const tileC = !clip.cut && selW % outW === 0 && selW > outW ? selW / outW : 1;
  const top = cur.range.r1;
  const left = cur.range.c1;
  const writes: { r: number; c: number; v: Raw; st: CellStyle | undefined }[] = [];
  for (let tr = 0; tr < tileR; tr++)
    for (let tc = 0; tc < tileC; tc++)
      for (let i = 0; i < h; i++)
        for (let j = 0; j < w; j++) {
          const sr = g.r1 + i;
          const sc = g.c1 + j;
          const di = transpose ? j : i;
          const dj = transpose ? i : j;
          const r = top + tr * outH + di;
          const c = left + tc * outW + dj;
          if (r >= MAX_ROWS || c >= MAX_COLS) continue;
          let v = src.book.raw(clip.sheet, sr, sc);
          if (mode === 'values') {
            const val = src.book.value(clip.sheet, sr, sc);
            v = typeof val === 'object' && val !== null ? null : (val as Raw);
            if (typeof v === 'string' && /^[=']/.test(v)) v = "'" + v;
          } else if (typeof v === 'string' && v.startsWith('=') && !clip.cut) v = shiftFormula(v, r - sr, c - sc);
          writes.push({ r, c, v, st: src.book.style(clip.sheet, sr, sc) });
        }
  const dst = { r1: top, c1: left, r2: Math.min(MAX_ROWS - 1, top + outH * tileR - 1), c2: Math.min(MAX_COLS - 1, left + outW * tileC - 1) };
  const apply = () => {
    for (const wr of writes) {
      if (mode !== 'formats') book.hf.setCellContents(book.addr(dstSheet, wr.r, wr.c), [[wr.v]]);
      if (mode === 'all' || mode === 'formats' || mode === 'transpose') {
        const k = key(wr.r, wr.c);
        wr.st ? book.sheets[dstSheet].styles.set(k, { ...wr.st }) : book.sheets[dstSheet].styles.delete(k);
      } else if (mode === 'values' && wr.st?.numFmt) {
        const k = key(wr.r, wr.c);
        book.sheets[dstSheet].styles.set(k, { ...(book.sheets[dstSheet].styles.get(k) ?? {}), numFmt: wr.st.numFmt });
      }
    }
  };
  if (clip.cut && src.book === book) {
    // Move: clear the source, then write, as one undo step on the sheet.
    book.sheetOp(dstSheet, 'Move cells', () => {
      book.hf.batch(() => {
        for (let r = g.r1; r <= g.r2; r++)
          for (let c = g.c1; c <= g.c2; c++) {
            book.hf.setCellContents(book.addr(clip.sheet, r, c), [[null]]);
            book.sheets[clip.sheet].styles.delete(key(r, c));
          }
        apply();
      });
    });
    useGridView.getState().set({ clip: null });
    lastCopyText = null;
  } else {
    book.cellsOp(dstSheet, dst, 'Paste', () => {
      apply();
    });
  }
  setSel(s, { ...cur, range: dst, focus: { r: dst.r2, c: dst.c2 } });
}

let sessionLookup: (id: string) => GridSession | undefined = () => undefined;
export function setSessionLookup(fn: (id: string) => GridSession | undefined) {
  sessionLookup = fn;
}
function getSrcBook(id: string) {
  return sessionLookup(id);
}

// ---------------------------------------------------------------- formulas

/** AutoSum: below a column of numbers (or right of a row), insert =FN(range). */
export function autoSum(s: GridSession, fn = 'SUM') {
  const cur = sel(s);
  const sheet = s.book.active;
  const g = cur.range;
  const isNum = (r: number, c: number) => typeof s.book.value(sheet, r, c) === 'number';
  if (g.r1 !== g.r2 || g.c1 !== g.c2) {
    // Range selected: write totals in the row below each column.
    const row = g.r2 + 1;
    const writes = [] as { c: number; f: string }[];
    for (let c = g.c1; c <= g.c2; c++) writes.push({ c, f: `=${fn}(${a1(g.r1, c)}:${a1(g.r2, c)})` });
    s.book.cellsOp(sheet, { r1: row, c1: g.c1, r2: row, c2: g.c2 }, `AutoSum`, () => {
      for (const w of writes) s.book.hf.setCellContents(s.book.addr(sheet, row, w.c), [[w.f]]);
    });
    return;
  }
  const { r, c } = cur;
  let top = r - 1;
  while (top >= 0 && isNum(top, c)) top--;
  let left = c - 1;
  while (left >= 0 && isNum(r, left)) left--;
  let ref = '';
  if (top < r - 1) ref = rangeA1({ r1: top + 1, c1: c, r2: r - 1, c2: c });
  else if (left < c - 1) ref = rangeA1({ r1: r, c1: left + 1, r2: r, c2: c - 1 });
  const text = `=${fn}(${ref})`;
  beginEdit(s, text, 'enter');
  const ed = useGridView.getState().editing!;
  useGridView.getState().set({ editing: { ...ed, caret: text.length - 1 } });
}

export function insertNow(s: GridSession, what: 'date' | 'time') {
  const d = new Date();
  const text = what === 'date' ? `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}` : `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  const cur = sel(s);
  s.book.setInput(s.book.active, { r1: cur.r, c1: cur.c, r2: cur.r, c2: cur.c }, text);
}

/** Fill down / right from the first row / column of the selection. */
export function fillDir(s: GridSession, dir: 'down' | 'right') {
  const g = sel(s).range;
  const sheet = s.book.active;
  if (dir === 'down') {
    if (g.r1 === 0 && g.r1 === g.r2) return;
    const src = g.r1 === g.r2 ? { ...g, r1: g.r1 - 1, r2: g.r1 - 1 } : { ...g, r2: g.r1 };
    s.book.fill(sheet, src, s.book.clipToUsed(sheet, { ...g, r1: src.r1 }));
  } else {
    if (g.c1 === 0 && g.c1 === g.c2) return;
    const src = g.c1 === g.c2 ? { ...g, c1: g.c1 - 1, c2: g.c1 - 1 } : { ...g, c2: g.c1 };
    s.book.fill(sheet, src, s.book.clipToUsed(sheet, { ...g, c1: src.c1 }));
  }
}

// ---------------------------------------------------------------- formatting helpers

export function styleOf(s: GridSession): CellStyle {
  const cur = sel(s);
  return s.book.style(s.book.active, cur.r, cur.c) ?? {};
}

export function applyStyle(s: GridSession, patch: Partial<CellStyle> | ((st: CellStyle) => CellStyle), label?: string) {
  s.book.setStyle(s.book.active, sel(s).range, patch, label);
}

type Edge = 'bt' | 'br' | 'bb' | 'bl';
export type BorderPreset = 'all' | 'outside' | 'thickOutside' | 'none' | 'top' | 'bottom' | 'left' | 'right' | 'doubleBottom' | 'thickBottom' | 'inside';

export function applyBorders(s: GridSession, preset: BorderPreset, color = '#000000') {
  const g = s.book.clipToUsed(s.book.active, sel(s).range);
  const sheet = s.book.active;
  const thin = { style: 'thin' as const, color };
  s.book.cellsOp(sheet, { r1: Math.max(0, g.r1 - 1), c1: Math.max(0, g.c1 - 1), r2: Math.min(MAX_ROWS - 1, g.r2 + 1), c2: Math.min(MAX_COLS - 1, g.c2 + 1) }, 'Borders', () => {
    const styles = s.book.sheets[sheet].styles;
    const set = (r: number, c: number, e: Edge, b: CellStyle['bt'] | undefined) => {
      const k = key(r, c);
      const cur = { ...(styles.get(k) ?? {}) };
      if (b) cur[e] = b;
      else delete cur[e];
      Object.keys(cur).length ? styles.set(k, cur) : styles.delete(k);
    };
    for (let r = g.r1; r <= g.r2; r++)
      for (let c = g.c1; c <= g.c2; c++) {
        const top = r === g.r1;
        const bottom = r === g.r2;
        const left = c === g.c1;
        const right = c === g.c2;
        switch (preset) {
          case 'none':
            (['bt', 'br', 'bb', 'bl'] as Edge[]).forEach((e) => set(r, c, e, undefined));
            // Also clear the neighbours' facing edges so the line disappears.
            if (top && r > 0) set(r - 1, c, 'bb', undefined);
            if (left && c > 0) set(r, c - 1, 'br', undefined);
            if (bottom) set(r + 1, c, 'bt', undefined);
            if (right) set(r, c + 1, 'bl', undefined);
            break;
          case 'all':
            (['bt', 'br', 'bb', 'bl'] as Edge[]).forEach((e) => set(r, c, e, thin));
            break;
          case 'inside':
            if (!bottom) set(r, c, 'bb', thin);
            if (!right) set(r, c, 'br', thin);
            break;
          case 'outside':
          case 'thickOutside': {
            const b = preset === 'outside' ? thin : { style: 'thick' as const, color };
            if (top) set(r, c, 'bt', b);
            if (bottom) set(r, c, 'bb', b);
            if (left) set(r, c, 'bl', b);
            if (right) set(r, c, 'br', b);
            break;
          }
          case 'top':
            if (top) set(r, c, 'bt', thin);
            break;
          case 'bottom':
            if (bottom) set(r, c, 'bb', thin);
            break;
          case 'left':
            if (left) set(r, c, 'bl', thin);
            break;
          case 'right':
            if (right) set(r, c, 'br', thin);
            break;
          case 'doubleBottom':
            if (bottom) set(r, c, 'bb', { style: 'double', color });
            break;
          case 'thickBottom':
            if (bottom) set(r, c, 'bb', { style: 'thick', color });
            break;
        }
      }
  });
}

// ---------------------------------------------------------------- sizing

let measureCtx: CanvasRenderingContext2D | null = null;
function mctx() {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  return measureCtx;
}

/** Best-fit widths for columns from the displayed text of their used cells. */
export function autofitCols(s: GridSession, cols: number[], cssFont: (st: CellStyle | undefined) => string) {
  const sheet = s.book.active;
  const u = s.book.used(sheet);
  const ctx = mctx();
  if (!ctx) return;
  const widths = new Map<number, number>();
  for (const c of cols) {
    let w = 0;
    for (let r = 0; r <= Math.min(u.rows, 20000); r++) {
      if (s.book.isEmpty(sheet, r, c)) continue;
      if (s.book.sheets[sheet].merges.some((m) => m.c1 !== m.c2 && c >= m.c1 && c <= m.c2 && r >= m.r1 && r <= m.r2)) continue;
      const st = s.book.style(sheet, r, c);
      ctx.font = cssFont(st);
      const text = s.book.view(sheet, r, c).text;
      for (const line of text.split('\n')) w = Math.max(w, ctx.measureText(line).width);
    }
    widths.set(c, w ? Math.ceil(w + 10) : 72);
  }
  s.book.sheetOp(sheet, 'AutoFit column width', () => {
    for (const [c, w] of widths) s.book.sheets[sheet].colWidths.set(c, Math.min(800, w));
  });
}

export function autofitRows(s: GridSession, rows: number[]) {
  const sheet = s.book.active;
  const u = s.book.used(sheet);
  const heights = new Map<number, number>();
  const cols = colAxis(s.book.sheets[sheet].colWidths, s.book.sheets[sheet].hiddenCols);
  const ctx = mctx();
  for (const r of rows) {
    let h = 0;
    for (let c = 0; c <= Math.min(u.cols, 500); c++) {
      if (s.book.isEmpty(sheet, r, c)) continue;
      const st = s.book.style(sheet, r, c);
      const px = (st?.size ?? 11) * (4 / 3);
      let lines = s.book.view(sheet, r, c).text.split('\n').length;
      if (st?.wrap && ctx) {
        ctx.font = `${st.bold ? 'bold ' : ''}${px}px Carlito, Calibri, Arial, sans-serif`;
        const w = cols.sizeOf(c) - 6;
        lines = 0;
        for (const para of s.book.view(sheet, r, c).text.split('\n')) lines += Math.max(1, Math.ceil(ctx.measureText(para).width / Math.max(8, w)));
      }
      h = Math.max(h, lines * px * 1.2 + 6);
    }
    heights.set(r, Math.max(22, Math.ceil(h)));
  }
  s.book.sheetOp(sheet, 'AutoFit row height', () => {
    for (const [r, h] of heights) {
      if (h === 22) s.book.sheets[sheet].rowHeights.delete(r);
      else s.book.sheets[sheet].rowHeights.set(r, h);
    }
  });
}

export { cellSel, norm };
