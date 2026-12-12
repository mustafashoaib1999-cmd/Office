import ExcelJS from 'exceljs';
import { DetailedCellError } from 'hyperformula';
import { Book, type BookSnapshot, type Raw, serializeMeta, parseDateTime } from './engine';
import { type Border, type BorderStyle, type CellStyle, key, newSheet, parseRange, rangeA1 } from './model';

/** Default Office theme colours (indices as used by theme colour references). */
const THEME = ['FFFFFF', '000000', 'E7E6E6', '44546A', '4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47'];

function tint(hex: string, t: number): string {
  const n = parseInt(hex, 16);
  let [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const f = (c: number) => Math.round(t < 0 ? c * (1 + t) : c + (255 - c) * t);
  [r, g, b] = [f(r), f(g), f(b)];
  return ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1).toUpperCase();
}

function color(c: Partial<ExcelJS.Color> & { theme?: number; tint?: number; indexed?: number } | undefined): string | undefined {
  if (!c) return undefined;
  if (c.argb && /^[0-9A-Fa-f]{8}$/.test(c.argb)) return `#${c.argb.slice(2).toUpperCase()}`;
  if (typeof c.theme === 'number' && THEME[c.theme]) return `#${tint(THEME[c.theme], c.tint ?? 0)}`;
  if (c.indexed === 64 || c.indexed === 65) return undefined; // system foreground/background
  return undefined;
}

const BORDER_IN: Record<string, BorderStyle> = {
  thin: 'thin', hair: 'thin', medium: 'medium', thick: 'thick', dashed: 'dashed', dotted: 'dotted', double: 'double',
  mediumDashed: 'dashed', dashDot: 'dashed', mediumDashDot: 'dashed', dashDotDot: 'dashed', mediumDashDotDot: 'dashed', slantDashDot: 'dashed',
};

function border(b: Partial<ExcelJS.Border> | undefined): Border | undefined {
  if (!b?.style) return undefined;
  return { style: BORDER_IN[b.style] ?? 'thin', color: color(b.color) ?? '#000000' };
}

function styleOf(cell: ExcelJS.Cell): CellStyle | undefined {
  const st: CellStyle = {};
  const f = cell.font;
  if (f) {
    if (f.bold) st.bold = true;
    if (f.italic) st.italic = true;
    if (f.underline) st.underline = true;
    if (f.strike) st.strike = true;
    if (f.name && f.name !== 'Calibri') st.font = f.name;
    if (f.size && f.size !== 11) st.size = f.size;
    const c = color(f.color);
    if (c && c !== '#000000') st.color = c;
  }
  const fill = cell.fill as ExcelJS.FillPattern | undefined;
  if (fill?.type === 'pattern' && fill.pattern === 'solid') {
    const c = color(fill.fgColor);
    if (c) st.fill = c;
  }
  const a = cell.alignment;
  if (a) {
    if (a.horizontal === 'left' || a.horizontal === 'center' || a.horizontal === 'right') st.h = a.horizontal;
    else if (a.horizontal === 'centerContinuous') st.h = 'center';
    if (a.vertical === 'top' || a.vertical === 'middle' || a.vertical === 'bottom') st.v = a.vertical;
    if (a.wrapText) st.wrap = true;
  }
  if (cell.numFmt && cell.numFmt !== 'General') st.numFmt = cell.numFmt;
  const b = cell.border;
  if (b) {
    const t = border(b.top);
    const r = border(b.right);
    const bt = border(b.bottom);
    const l = border(b.left);
    if (t) st.bt = t;
    if (r) st.br = r;
    if (bt) st.bb = bt;
    if (l) st.bl = l;
  }
  return Object.keys(st).length ? st : undefined;
}

const dateToSerial = (d: Date) => d.getTime() / 86400000 + 25569;

function rawOf(cell: ExcelJS.Cell): Raw {
  const v = cell.value as ExcelJS.CellValue;
  if (v === null || v === undefined) return null;
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  if (typeof v === 'string') return /^[=+\-@']/.test(v) || isFinite(Number(v)) || parseDateTime(v.trim()) ? `'${v}` : v;
  if (v instanceof Date) return dateToSerial(v);
  if (typeof v === 'object') {
    const o = v as unknown as Record<string, unknown>;
    if ('formula' in o || 'sharedFormula' in o) {
      const f = cell.formula;
      if (f) return `=${f}`;
      const res = o.result;
      return res instanceof Date ? dateToSerial(res) : typeof res === 'number' || typeof res === 'boolean' ? res : res == null ? null : String(res);
    }
    if ('richText' in o) return (o.richText as { text: string }[]).map((t) => t.text).join('');
    if ('text' in o) return String(o.text);
    if ('error' in o) return String(o.error);
  }
  return String(v);
}

export interface XlsxReadResult {
  snapshot: BookSnapshot;
  dropped: string[];
}

export async function readXlsx(data: Uint8Array): Promise<XlsxReadResult> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer);
  } catch (e) {
    throw new Error(`This file is not a valid Excel workbook (.xlsx). ${e instanceof Error ? e.message : ''}`.trim());
  }
  const dropped = new Set<string>();
  const sheets: BookSnapshot['sheets'] = [];
  wb.eachSheet((ws) => {
    const meta = newSheet(ws.name);
    const rows: Raw[][] = [];
    ws.eachRow({ includeEmpty: false }, (row, rn) => {
      const r = rn - 1;
      if (row.height && Math.abs(row.height - 15) > 0.1) meta.rowHeights.set(r, Math.round((row.height * 4) / 3));
      if (row.hidden) meta.hiddenRows.add(r);
      row.eachCell({ includeEmpty: true }, (cell, cn) => {
        const c = cn - 1;
        if (cell.isMerged && cell.master !== cell) return;
        const raw = rawOf(cell);
        if (raw !== null) {
          (rows[r] ??= [])[c] = raw;
        }
        const st = styleOf(cell);
        if (st) meta.styles.set(key(r, c), st);
        if (cell.note) dropped.add('cell comments');
      });
    });
    (ws.columns ?? []).forEach((col, i) => {
      if (col.width && Math.abs(col.width - 8.43) > 0.05) meta.colWidths.set(i, Math.round(col.width * 7 + 5));
      if (col.hidden) meta.hiddenCols.add(i);
    });
    for (const m of ((ws.model as unknown as { merges?: string[] }).merges ?? [])) {
      const g = parseRange(m);
      if (g) meta.merges.push(g);
    }
    const view = ws.views?.[0] as Partial<ExcelJS.WorksheetViewFrozen> & { showGridLines?: boolean } | undefined;
    if (view?.state === 'frozen') meta.freeze = { rows: view.ySplit ?? 0, cols: view.xSplit ?? 0 };
    if (view?.showGridLines === false) meta.showGrid = false;
    const af = ws.autoFilter as string | { from: string; to: string } | undefined;
    const afRange = typeof af === 'string' ? parseRange(af) : af ? parseRange(`${af.from}:${af.to}`) : null;
    if (afRange) meta.filter = { range: afRange, hidden: {} };
    const ps = ws.pageSetup ?? {};
    meta.page = {
      orientation: ps.orientation === 'landscape' ? 'landscape' : 'portrait',
      paper: ps.paperSize === 9 ? 'a4' : ps.paperSize === 5 ? 'legal' : 'letter',
      margins: (ps.margins?.left ?? 0.7) <= 0.3 ? 'narrow' : (ps.margins?.left ?? 0.7) >= 0.95 ? 'wide' : 'normal',
      printGrid: !!ps.showGridLines,
      printHeadings: !!ps.showRowColHeaders,
    };
    const wsAny = ws as unknown as Record<string, unknown>;
    if ((wsAny.getImages as (() => unknown[]) | undefined)?.call(ws)?.length) dropped.add('pictures');
    if (Array.isArray(wsAny.conditionalFormattings) && wsAny.conditionalFormattings.length) dropped.add('conditional formatting');
    if (ws.state && ws.state !== 'visible') dropped.add('hidden sheet state (hidden sheets are shown)');
    const dense = Array.from({ length: rows.length }, (_, i) => Array.from({ length: rows[i]?.length ?? 0 }, (_, j) => rows[i]?.[j] ?? null));
    sheets.push({ name: ws.name, data: dense, meta: serializeMeta(meta) });
  });
  if (!sheets.length) sheets.push({ name: 'Sheet1', data: [], meta: serializeMeta(newSheet('Sheet1')) });
  const active = Math.max(0, (wb.views?.[0] as { activeTab?: number } | undefined)?.activeTab ?? 0);
  return { snapshot: { tessera: 1, kind: 'grid', active: Math.min(active, sheets.length - 1), sheets }, dropped: [...dropped] };
}

const BORDER_OUT: Record<BorderStyle, ExcelJS.BorderStyle> = { thin: 'thin', medium: 'medium', thick: 'thick', dashed: 'dashed', dotted: 'dotted', double: 'double' };
const argb = (hex: string) => `FF${hex.replace('#', '').toUpperCase()}`;

function applyStyle(cell: ExcelJS.Cell, st: CellStyle) {
  const font: Partial<ExcelJS.Font> = {};
  if (st.bold) font.bold = true;
  if (st.italic) font.italic = true;
  if (st.underline) font.underline = true;
  if (st.strike) font.strike = true;
  if (st.font) font.name = st.font;
  if (st.size) font.size = st.size;
  if (st.color) font.color = { argb: argb(st.color) };
  if (Object.keys(font).length) cell.font = { name: 'Calibri', size: 11, ...font };
  if (st.fill) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: argb(st.fill) } };
  if (st.h || st.v || st.wrap) cell.alignment = { horizontal: st.h, vertical: st.v, wrapText: st.wrap || undefined };
  if (st.numFmt) cell.numFmt = st.numFmt;
  const b = (x?: Border) => (x ? { style: BORDER_OUT[x.style], color: { argb: argb(x.color) } } : undefined);
  if (st.bt || st.br || st.bb || st.bl) cell.border = { top: b(st.bt), right: b(st.br), bottom: b(st.bb), left: b(st.bl) } as Partial<ExcelJS.Borders>;
}

export async function writeXlsx(book: Book): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Tessera Office';
  wb.created = new Date();
  book.sheets.forEach((meta, s) => {
    const ws = wb.addWorksheet(meta.name, {
      views: [
        meta.freeze.rows || meta.freeze.cols
          ? { state: 'frozen', xSplit: meta.freeze.cols, ySplit: meta.freeze.rows, showGridLines: meta.showGrid }
          : { state: 'normal', showGridLines: meta.showGrid },
      ],
    });
    const u = book.used(s);
    for (let r = 0; r <= u.rows; r++) {
      for (let c = 0; c <= u.cols; c++) {
        const raw = book.raw(s, r, c);
        const st = meta.styles.get(key(r, c));
        if ((raw === null || raw === undefined) && !st) continue;
        const cell = ws.getCell(r + 1, c + 1);
        if (typeof raw === 'string' && raw.startsWith('=')) {
          const v = book.value(s, r, c);
          const result = v instanceof DetailedCellError ? { error: v.value } : (v as number | string | boolean | null);
          cell.value = { formula: raw.slice(1), result } as ExcelJS.CellFormulaValue;
        } else if (typeof raw === 'string') cell.value = raw.startsWith("'") ? raw.slice(1) : raw;
        else if (raw !== null && raw !== undefined) cell.value = raw as number | boolean;
        if (st) applyStyle(cell, st);
      }
    }
    for (const [c, w] of meta.colWidths) ws.getColumn(c + 1).width = Math.max(0, (w - 5) / 7);
    for (const c of meta.hiddenCols) ws.getColumn(c + 1).hidden = true;
    for (const [r, h] of meta.rowHeights) ws.getRow(r + 1).height = (h * 3) / 4;
    for (const r of meta.hiddenRows) ws.getRow(r + 1).hidden = true;
    for (const m of meta.merges) ws.mergeCells(m.r1 + 1, m.c1 + 1, m.r2 + 1, m.c2 + 1);
    if (meta.filter) ws.autoFilter = rangeA1(meta.filter.range);
    const mg = meta.page.margins === 'narrow' ? [0.25, 0.75] : meta.page.margins === 'wide' ? [1, 1] : [0.7, 0.75];
    ws.pageSetup = {
      ...ws.pageSetup,
      orientation: meta.page.orientation,
      paperSize: meta.page.paper === 'a4' ? 9 : meta.page.paper === 'legal' ? 5 : 1,
      showGridLines: meta.page.printGrid,
      showRowColHeaders: meta.page.printHeadings,
      margins: { left: mg[0], right: mg[0], top: mg[1], bottom: mg[1], header: 0.3, footer: 0.3 },
    } as ExcelJS.PageSetup;
  });
  wb.views = [{ x: 0, y: 0, width: 20000, height: 12000, firstSheet: 0, activeTab: book.active, visibility: 'visible' }];
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

