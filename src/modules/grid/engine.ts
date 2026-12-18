import { HyperFormula, DetailedCellError, type RawCellContent } from 'hyperformula';
import { addBooleanNames, registerExtraFunctions } from './extraFunctions';
import {
  type CellStyle, type Range, type SheetMeta, type PageSetup, DEFAULT_PAGE, key, unkey, newSheet, cloneSheet, norm, inRange, intersects, MAX_ROWS, MAX_COLS, colIndex,
} from './model';
import { formatValue, isDateFormat, dateToSerial, serialToDate, type Formatted } from './format';

/** Raw cell contents as HyperFormula stores them: number, boolean, string ("'" prefix = forced text), "=formula" or null. */
export type Raw = RawCellContent;

export interface ParsedInput {
  raw: Raw;
  /** Number format implied by what was typed (e.g. "10%" → 0%). */
  fmt?: string;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Recognise dates and times the way a spreadsheet does when typing into a cell. */
export function parseDateTime(t: string): { serial: number; fmt: string } | null {
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(t);
  if (m) {
    const [y, mo, d] = [+m[1], +m[2], +m[3]];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    const s = dateToSerial(y, mo, d, +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0));
    return { serial: s, fmt: m[4] ? 'yyyy-mm-dd hh:mm' : 'yyyy-mm-dd' };
  }
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(t);
  if (m) {
    const [mo, d] = [+m[1], +m[2]];
    let y = +m[3];
    if (m[3].length === 2) y += y < 30 ? 2000 : 1900;
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return { serial: dateToSerial(y, mo, d), fmt: 'm/d/yyyy' };
  }
  m = /^(\d{1,2})[- ]([A-Za-z]{3,9})[- ,]*(\d{2}|\d{4})$/.exec(t);
  if (m && MONTHS.includes(m[2].slice(0, 3).toLowerCase())) {
    let y = +m[3];
    if (m[3].length === 2) y += y < 30 ? 2000 : 1900;
    return { serial: dateToSerial(y, MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1, +m[1]), fmt: 'd-mmm-yyyy' };
  }
  m = /^([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})$/.exec(t);
  if (m && MONTHS.includes(m[1].slice(0, 3).toLowerCase())) {
    return { serial: dateToSerial(+m[3], MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1, +m[2]), fmt: 'mmmm d, yyyy' };
  }
  m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm|a|p)?$/i.exec(t);
  if (m) {
    let h = +m[1];
    const ap = m[4]?.toLowerCase();
    if (ap) {
      if (h < 1 || h > 12) return null;
      h = (h % 12) + (ap.startsWith('p') ? 12 : 0);
    }
    if (h > 23 || +m[2] > 59 || +(m[3] ?? 0) > 59) return null;
    return { serial: (h * 3600 + +m[2] * 60 + +(m[3] ?? 0)) / 86400, fmt: ap ? 'h:mm AM/PM' : m[3] ? 'h:mm:ss' : 'h:mm' };
  }
  return null;
}

/** Turn typed text into cell contents, inferring a number format like a desktop spreadsheet. */
export function parseInput(text: string, currentFmt?: string): ParsedInput {
  const t = text.trim() === '' ? '' : text;
  if (t === '') return { raw: null };
  if (currentFmt === '@') return { raw: `'${t}` };
  if (t.startsWith('=') && t.length > 1) return { raw: t };
  if (t.startsWith("'")) return { raw: t };
  const s = t.trim();
  if (/^(true|false)$/i.test(s)) return { raw: s.toLowerCase() === 'true' };
  const num = /^([+-])?(\$|€|£)?([+-])?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?|\.\d+)(?:[eE]([+-]?\d+))?(%)?$/.exec(s);
  if (num) {
    const sign = num[1] === '-' || num[3] === '-' ? -1 : 1;
    const digits = num[4].replace(/,/g, '');
    let v = sign * Number(digits) * (num[5] ? Math.pow(10, Number(num[5])) : 1);
    const decimals = digits.includes('.') ? digits.split('.')[1].length : 0;
    const dec = decimals ? '.' + '0'.repeat(Math.min(decimals, 10)) : '';
    let fmt: string | undefined;
    if (num[6]) {
      v /= 100;
      fmt = `0${dec}%`;
    } else if (num[2]) fmt = `"${num[2]}"#,##0${decimals ? '.00' : ''}`;
    else if (num[4].includes(',')) fmt = `#,##0${dec}`;
    else if (num[5]) fmt = '0.00E+00';
    if (!isFinite(v)) return { raw: `'${t}` };
    // Keep an existing number format when typing a plain number into a formatted cell.
    if (!fmt && currentFmt && !isDateFormat(currentFmt)) fmt = undefined;
    return { raw: v, fmt };
  }
  const dt = parseDateTime(s);
  if (dt) return { raw: dt.serial, fmt: currentFmt && isDateFormat(currentFmt) ? undefined : dt.fmt };
  return { raw: t };
}

/** parseInput plus text quoting: the exact contents to store for typed or pasted text. */
export function inputRaw(text: string, currentFmt?: string): ParsedInput {
  const p = parseInput(text, currentFmt);
  const raw = typeof p.raw === 'string' && !p.raw.startsWith('=') && !p.raw.startsWith("'") ? rawText(p.raw) : p.raw;
  return { raw, fmt: p.fmt };
}

/** Text that HyperFormula would otherwise interpret is stored with the "'" text prefix. */
function rawText(t: string): Raw {
  return /^[=+\-@']/.test(t) || isFinite(Number(t)) || parseDateTime(t.trim()) ? `'${t}` : t;
}

export interface CellView extends Formatted {
  align: 'left' | 'center' | 'right';
  isError: boolean;
}

type Snapshot = { data: Raw[][]; meta: SheetMeta };
type UndoRec =
  | { type: 'cells'; sheet: number; range: Range; before: Raw[][]; after: Raw[][]; sBefore: [string, CellStyle | undefined][]; sAfter: [string, CellStyle | undefined][]; label: string }
  | { type: 'sheet'; sheet: number; before: Snapshot; after: Snapshot; label: string }
  | { type: 'book'; before: BookSnapshot; after: BookSnapshot; label: string };

export interface BookSnapshot {
  tessera: 1;
  kind: 'grid';
  active: number;
  sheets: { name: string; data: Raw[][]; meta: ReturnType<typeof serializeMeta> }[];
}

export function serializeMeta(m: SheetMeta) {
  return {
    colWidths: [...m.colWidths],
    rowHeights: [...m.rowHeights],
    hiddenRows: [...m.hiddenRows],
    hiddenCols: [...m.hiddenCols],
    styles: [...m.styles],
    merges: m.merges,
    freeze: m.freeze,
    showGrid: m.showGrid,
    filter: m.filter,
    page: m.page,
  };
}

export function deserializeMeta(name: string, j: Partial<ReturnType<typeof serializeMeta>>): SheetMeta {
  const m = newSheet(name);
  m.colWidths = new Map(j.colWidths ?? []);
  m.rowHeights = new Map(j.rowHeights ?? []);
  m.hiddenRows = new Set(j.hiddenRows ?? []);
  m.hiddenCols = new Set(j.hiddenCols ?? []);
  m.styles = new Map(j.styles ?? []);
  m.merges = j.merges ?? [];
  m.freeze = j.freeze ?? { rows: 0, cols: 0 };
  m.showGrid = j.showGrid ?? true;
  m.filter = j.filter ?? null;
  m.page = { ...DEFAULT_PAGE, ...(j.page ?? {}) };
  return m;
}

const EMPTY_SET: Set<number> = new Set();

/** A workbook: HyperFormula holds contents and computes; we hold names, styles and layout. */
export class Book {
  hf: HyperFormula;
  sheets: SheetMeta[] = [];
  private ids: number[] = [];
  active = 0;
  version = 0;
  private undoStack: UndoRec[] = [];
  private redoStack: UndoRec[] = [];
  private listeners = new Set<(edited: boolean) => void>();

  constructor(snapshot?: BookSnapshot) {
    registerExtraFunctions();
    this.hf = HyperFormula.buildEmpty({ licenseKey: 'gpl-v3', undoLimit: 0, maxRows: MAX_ROWS, maxColumns: MAX_COLS });
    addBooleanNames(this.hf);
    if (snapshot) this.restoreBook(snapshot);
    else this.addSheetRaw('Sheet1');
  }

  // ---------------------------------------------------------------- events
  subscribe(fn: (edited: boolean) => void) {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }
  /** Notify listeners; `edited` is false for view-only changes such as switching sheets. */
  changed(edited = true) {
    this.version++;
    for (const l of this.listeners) l(edited);
  }
  destroy() {
    this.hf.destroy();
    this.listeners.clear();
  }

  // ---------------------------------------------------------------- sheets
  sid(i: number) {
    return this.ids[i];
  }
  private addSheetRaw(name: string, at = this.sheets.length) {
    const real = this.hf.addSheet(name);
    const id = this.hf.getSheetId(real)!;
    this.sheets.splice(at, 0, newSheet(real));
    this.ids.splice(at, 0, id);
    return at;
  }
  uniqueSheetName(base = 'Sheet'): string {
    for (let n = this.sheets.length + 1; ; n++) {
      const name = `${base}${n}`;
      if (!this.sheets.some((s) => s.name.toLowerCase() === name.toLowerCase())) return name;
    }
  }
  validSheetName(name: string, except = -1): string | null {
    const n = name.trim();
    if (!n) return 'A sheet name cannot be empty.';
    if (n.length > 31) return 'Sheet names can be at most 31 characters.';
    if (/[\\/?*[\]:]/.test(n) || n.startsWith("'") || n.endsWith("'")) return 'Sheet names cannot contain \\ / ? * [ ] : or start/end with an apostrophe.';
    if (this.sheets.some((s, i) => i !== except && s.name.toLowerCase() === n.toLowerCase())) return 'That name is already used by another sheet.';
    return null;
  }
  addSheet(name = this.uniqueSheetName()) {
    this.bookOp('Insert sheet', () => {
      this.active = this.addSheetRaw(name, this.active + 1);
    });
  }
  renameSheet(i: number, name: string) {
    const err = this.validSheetName(name, i);
    if (err) throw new Error(err);
    this.bookOp('Rename sheet', () => {
      this.hf.renameSheet(this.ids[i], name.trim());
      this.sheets[i].name = name.trim();
    });
  }
  deleteSheet(i: number) {
    if (this.sheets.length <= 1) throw new Error('A workbook must contain at least one sheet.');
    this.bookOp('Delete sheet', () => {
      this.hf.removeSheet(this.ids[i]);
      this.sheets.splice(i, 1);
      this.ids.splice(i, 1);
      this.active = Math.min(this.active, this.sheets.length - 1);
    });
  }
  moveSheet(from: number, to: number) {
    if (from === to) return;
    this.bookOp('Move sheet', () => {
      const snap = this.bookSnapshot();
      const [s] = snap.sheets.splice(from, 1);
      snap.sheets.splice(to, 0, s);
      snap.active = to;
      this.restoreBook(snap);
    });
  }
  duplicateSheet(i: number) {
    this.bookOp('Duplicate sheet', () => {
      const name = this.uniqueSheetName(`${this.sheets[i].name.slice(0, 25)} (`).replace(/\($/, '');
      const base = `${this.sheets[i].name.slice(0, 24)} (2)`;
      const finalName = this.validSheetName(base) ? name : base;
      const at = this.addSheetRaw(finalName, i + 1);
      this.hf.setSheetContent(this.ids[at], this.hf.getSheetSerialized(this.ids[i]));
      const meta = cloneSheet(this.sheets[i]);
      meta.name = this.sheets[at].name;
      this.sheets[at] = meta;
      this.active = at;
    });
  }
  setActive(i: number) {
    this.active = Math.max(0, Math.min(i, this.sheets.length - 1));
    this.changed(false);
  }

  // ---------------------------------------------------------------- reading
  addr(s: number, r: number, c: number) {
    return { sheet: this.ids[s], row: r, col: c };
  }
  raw(s: number, r: number, c: number): Raw {
    return this.hf.getCellSerialized(this.addr(s, r, c)) as Raw;
  }
  value(s: number, r: number, c: number): unknown {
    return this.hf.getCellValue(this.addr(s, r, c));
  }
  style(s: number, r: number, c: number): CellStyle | undefined {
    return this.sheets[s].styles.get(key(r, c));
  }
  /** Text shown in the formula bar / cell editor. */
  editText(s: number, r: number, c: number): string {
    const raw = this.raw(s, r, c);
    if (raw === null || raw === undefined) return '';
    if (typeof raw === 'boolean') return raw ? 'TRUE' : 'FALSE';
    if (typeof raw === 'number') {
      const fmt = this.style(s, r, c)?.numFmt;
      if (fmt && isDateFormat(fmt)) {
        const d = serialToDate(raw);
        const time = d.h || d.mi || d.s ? ` ${d.h}:${String(d.mi).padStart(2, '0')}${d.s ? ':' + String(d.s).padStart(2, '0') : ''}` : '';
        return raw < 1 && raw >= 0 ? time.trim() : `${d.m}/${d.d}/${d.y}${time}`;
      }
      if (fmt && fmt.includes('%')) return `${Number((raw * 100).toPrecision(15))}%`;
      return String(Number(raw.toPrecision(15)));
    }
    return String(raw);
  }
  view(s: number, r: number, c: number): CellView {
    const v = this.value(s, r, c);
    const st = this.style(s, r, c);
    if (v instanceof DetailedCellError) return { text: v.value, align: st?.h ?? 'center', isError: true };
    const f = formatValue(v, st?.numFmt);
    const align = st?.h ?? (typeof v === 'number' ? 'right' : typeof v === 'boolean' ? 'center' : 'left');
    return { ...f, align, isError: false };
  }
  isFormula(s: number, r: number, c: number) {
    return this.hf.doesCellHaveFormula(this.addr(s, r, c));
  }
  /** Last used row/column (contents or styles); -1 when empty. */
  used(s: number): { rows: number; cols: number } {
    const d = this.hf.getSheetDimensions(this.ids[s]);
    let rows = d.height - 1;
    let cols = d.width - 1;
    for (const k of this.sheets[s].styles.keys()) {
      const [r, c] = unkey(k);
      rows = Math.max(rows, r);
      cols = Math.max(cols, c);
    }
    for (const m of this.sheets[s].merges) {
      rows = Math.max(rows, m.r2);
      cols = Math.max(cols, m.c2);
    }
    return { rows, cols };
  }
  isEmpty(s: number, r: number, c: number) {
    const v = this.raw(s, r, c);
    return v === null || v === undefined || v === '';
  }

  // ---------------------------------------------------------------- undo
  get canUndo() {
    return this.undoStack.length > 0;
  }
  get canRedo() {
    return this.redoStack.length > 0;
  }
  undoLabel() {
    return this.undoStack[this.undoStack.length - 1]?.label;
  }
  private push(rec: UndoRec) {
    this.undoStack.push(rec);
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
    this.changed();
  }
  undo() {
    const rec = this.undoStack.pop();
    if (!rec) return;
    this.apply(rec, 'before');
    this.redoStack.push(rec);
    this.changed();
  }
  redo() {
    const rec = this.redoStack.pop();
    if (!rec) return;
    this.apply(rec, 'after');
    this.undoStack.push(rec);
    this.changed();
  }
  private apply(rec: UndoRec, which: 'before' | 'after') {
    if (rec.type === 'cells') {
      this.writeGrid(rec.sheet, rec.range, which === 'before' ? rec.before : rec.after);
      const styles = which === 'before' ? rec.sBefore : rec.sAfter;
      const m = this.sheets[rec.sheet].styles;
      for (const [k, v] of styles) v ? m.set(k, { ...v }) : m.delete(k);
      this.active = rec.sheet;
    } else if (rec.type === 'sheet') {
      this.restoreSheet(rec.sheet, which === 'before' ? rec.before : rec.after);
      this.active = rec.sheet;
    } else {
      this.restoreBook(which === 'before' ? rec.before : rec.after);
    }
  }

  private readGrid(s: number, g: Range): Raw[][] {
    return this.hf.getRangeSerialized({ start: this.addr(s, g.r1, g.c1), end: this.addr(s, g.r2, g.c2) }) as Raw[][];
  }
  private writeGrid(s: number, g: Range, data: Raw[][]) {
    this.hf.setCellContents(this.addr(s, g.r1, g.c1), data);
  }
  private stylesIn(s: number, g: Range): [string, CellStyle | undefined][] {
    const out: [string, CellStyle | undefined][] = [];
    for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) {
      const st = this.sheets[s].styles.get(key(r, c));
      out.push([key(r, c), st ? { ...st } : undefined]);
    }
    return out;
  }

  /** Run a change to cells inside `range` as one undoable step. */
  cellsOp(s: number, range: Range, label: string, fn: () => void) {
    const g = norm(range);
    const area = (g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1);
    if (area > 2_000_000) throw new Error('That range is too large to change in one step. Select a smaller range.');
    const before = this.readGrid(s, g);
    const sBefore = this.stylesIn(s, g);
    this.hf.batch(fn);
    this.push({ type: 'cells', sheet: s, range: g, before, after: this.readGrid(s, g), sBefore, sAfter: this.stylesIn(s, g), label });
  }

  sheetSnapshot(s: number): Snapshot {
    return { data: this.hf.getSheetSerialized(this.ids[s]) as Raw[][], meta: cloneSheet(this.sheets[s]) };
  }
  private restoreSheet(s: number, snap: Snapshot) {
    this.hf.setSheetContent(this.ids[s], snap.data);
    this.sheets[s] = cloneSheet(snap.meta);
  }
  sheetOp(s: number, label: string, fn: () => void) {
    const before = this.sheetSnapshot(s);
    fn();
    this.push({ type: 'sheet', sheet: s, before, after: this.sheetSnapshot(s), label });
  }
  bookSnapshot(): BookSnapshot {
    return {
      tessera: 1,
      kind: 'grid',
      active: this.active,
      sheets: this.sheets.map((m, i) => ({ name: m.name, data: this.hf.getSheetSerialized(this.ids[i]) as Raw[][], meta: serializeMeta(m) })),
    };
  }
  restoreBook(b: BookSnapshot) {
    for (const id of [...this.ids]) this.hf.removeSheet(id);
    this.sheets = [];
    this.ids = [];
    this.hf.batch(() => {
      for (const sh of b.sheets) this.addSheetRaw(sh.name);
      // Contents after all sheets exist so cross-sheet formulas resolve.
      b.sheets.forEach((sh, i) => {
        this.hf.setSheetContent(this.ids[i], sh.data);
        this.sheets[i] = deserializeMeta(this.sheets[i].name, sh.meta);
      });
    });
    if (!this.sheets.length) this.addSheetRaw('Sheet1');
    this.active = Math.min(Math.max(0, b.active), this.sheets.length - 1);
  }
  private bookOp(label: string, fn: () => void) {
    const before = this.bookSnapshot();
    fn();
    this.push({ type: 'book', before, after: this.bookSnapshot(), label });
  }

  // ---------------------------------------------------------------- editing
  /** Commit typed text into a cell (or every cell of a range for Ctrl+Enter). */
  setInput(s: number, g: Range, text: string) {
    const r = norm(g);
    this.cellsOp(s, r, 'Typing', () => {
      for (let row = r.r1; row <= r.r2; row++) for (let col = r.c1; col <= r.c2; col++) {
        const st = this.style(s, row, col);
        const p = parseInput(text, st?.numFmt);
        const raw = typeof p.raw === 'string' && !p.raw.startsWith('=') && !p.raw.startsWith("'") ? rawText(p.raw) : p.raw;
        this.hf.setCellContents(this.addr(s, row, col), [[raw]]);
        const fmt = p.fmt ?? (typeof raw === 'string' && raw.startsWith('=') && !st?.numFmt ? this.inferFormulaFormat(s, raw) : undefined);
        if (fmt) this.sheets[s].styles.set(key(row, col), { ...(st ?? {}), numFmt: fmt });
      }
    });
  }
  /**
   * Like desktop spreadsheets, a formula built on a date, currency or percentage cell shows its
   * result in that format (=A1+1 on a date is a date). Subtracting two dates gives a plain number.
   */
  inferFormulaFormat(s: number, formula: string): string | undefined {
    const body = formula.slice(1).replace(/"[^"]*"/g, '""');
    const lead = /^[\s(+-]*(?:(SUM|AVERAGE|MIN|MAX|ROUND|ROUNDUP|ROUNDDOWN|ABS|MEDIAN|SUMIF|SUMIFS|AVERAGEIF|AVERAGEIFS|IF|EDATE|EOMONTH|WORKDAY)\s*\()?/i.exec(body)!;
    const refRe = /(?:(?:'((?:[^']|'')+)'|([A-Za-z_][\w.]*))!)?\$?([A-Za-z]{1,3})\$?(\d{1,7})(?![\w(])/g;
    const rest = body.slice(lead[0].length);
    const refs = [...rest.matchAll(refRe)];
    // Only when the formula starts with a reference (or one of the functions above).
    if (!refs.length || (!lead[1] && refs[0].index !== 0)) return undefined;
    const fmtOf = (m: RegExpMatchArray) => {
      const sheetName = (m[1] ?? m[2])?.replace(/''/g, "'");
      const si = sheetName ? this.sheets.findIndex((x) => x.name.toLowerCase() === sheetName.toLowerCase()) : s;
      if (si < 0) return undefined;
      const c = colIndex(m[3]);
      const r = Number(m[4]) - 1;
      return this.style(si, r, c)?.numFmt;
    };
    const f = fmtOf(refs[0]);
    if (!f) return undefined;
    if (isDateFormat(f)) {
      // =B1-A1 with two dates is a number of days.
      const second = refs[1];
      if (!lead[1] && second && /^\s*-\s*$/.test(rest.slice(refs[0].index! + refs[0][0].length, second.index)) && isDateFormat(fmtOf(second) ?? '')) return undefined;
      return f;
    }
    return /[$€£%]/.test(f) ? f : undefined;
  }

  /** Write a block of already-parsed contents (paste, fill, import). */
  setRaws(s: number, top: number, left: number, data: Raw[][], label = 'Paste') {
    const rows = data.length;
    const cols = Math.max(1, ...data.map((r) => r.length));
    const g = { r1: top, c1: left, r2: Math.min(MAX_ROWS - 1, top + rows - 1), c2: Math.min(MAX_COLS - 1, left + cols - 1) };
    const padded = data.slice(0, g.r2 - g.r1 + 1).map((r) => Array.from({ length: g.c2 - g.c1 + 1 }, (_, i) => (r[i] === undefined ? null : r[i])));
    this.cellsOp(s, g, label, () => this.writeGrid(s, g, padded));
  }
  setStyle(s: number, g: Range, patch: Partial<CellStyle> | ((st: CellStyle) => CellStyle), label = 'Format cells') {
    const r = this.clipToUsed(s, g);
    this.cellsOp(s, r, label, () => {
      for (let row = r.r1; row <= r.r2; row++) for (let col = r.c1; col <= r.c2; col++) {
        const cur = this.sheets[s].styles.get(key(row, col)) ?? {};
        const next = typeof patch === 'function' ? patch({ ...cur }) : { ...cur, ...patch };
        for (const k of Object.keys(next) as (keyof CellStyle)[]) if (next[k] === undefined || next[k] === null || next[k] === false) delete next[k];
        if (Object.keys(next).length) this.sheets[s].styles.set(key(row, col), next);
        else this.sheets[s].styles.delete(key(row, col));
      }
    });
  }
  /** Whole-row / whole-column selections only touch the used area (plus the visible first screen). */
  clipToUsed(s: number, g: Range): Range {
    const r = norm(g);
    const u = this.used(s);
    const maxR = Math.max(u.rows, 200);
    const maxC = Math.max(u.cols, 30);
    return { r1: r.r1, c1: r.c1, r2: Math.min(r.r2, Math.max(r.r1, maxR)), c2: Math.min(r.c2, Math.max(r.c1, maxC)) };
  }
  clear(s: number, g: Range, what: 'all' | 'contents' | 'formats') {
    const r = this.clipToUsed(s, g);
    this.cellsOp(s, r, what === 'formats' ? 'Clear formats' : 'Clear', () => {
      if (what !== 'formats') this.writeGrid(s, r, Array.from({ length: r.r2 - r.r1 + 1 }, () => Array(r.c2 - r.c1 + 1).fill(null)));
      if (what !== 'contents') for (let row = r.r1; row <= r.r2; row++) for (let col = r.c1; col <= r.c2; col++) this.sheets[s].styles.delete(key(row, col));
    });
  }

  // ---------------------------------------------------------------- rows & columns
  private shiftMeta(s: number, axis: 'row' | 'col', at: number, delta: number) {
    const m = this.sheets[s];
    const move = (i: number) => (i >= at ? i + delta : i);
    const gone = (i: number) => delta < 0 && i >= at && i < at - delta;
    const styles = new Map<string, CellStyle>();
    for (const [k, v] of m.styles) {
      const [r, c] = unkey(k);
      const i = axis === 'row' ? r : c;
      if (gone(i)) continue;
      styles.set(axis === 'row' ? key(move(r), c) : key(r, move(c)), v);
    }
    m.styles = styles;
    const sizes = axis === 'row' ? m.rowHeights : m.colWidths;
    const next = new Map<number, number>();
    for (const [i, v] of sizes) if (!gone(i)) next.set(move(i), v);
    if (axis === 'row') m.rowHeights = next;
    else m.colWidths = next;
    const hidden = axis === 'row' ? m.hiddenRows : m.hiddenCols;
    const nh = new Set([...hidden].filter((i) => !gone(i)).map(move));
    if (axis === 'row') m.hiddenRows = nh;
    else m.hiddenCols = nh;
    m.merges = m.merges
      .map((g) => {
        const [a, b] = axis === 'row' ? [g.r1, g.r2] : [g.c1, g.c2];
        let na = a;
        let nb = b;
        if (delta > 0) {
          if (a >= at) na += delta;
          if (b >= at) nb += delta;
        } else {
          const end = at - delta;
          const shrink = (i: number) => (i >= end ? i + delta : i >= at ? at : i);
          na = shrink(a);
          nb = b >= end ? b + delta : b >= at ? at - 1 : b;
          if (nb < na) return null;
        }
        return axis === 'row' ? { ...g, r1: na, r2: nb } : { ...g, c1: na, c2: nb };
      })
      .filter((g): g is Range => !!g && (g.r1 !== g.r2 || g.c1 !== g.c2));
    m.filter = null;
  }
  insertRows(s: number, at: number, n = 1) {
    this.sheetOp(s, 'Insert rows', () => {
      this.hf.addRows(this.ids[s], [at, n]);
      this.shiftMeta(s, 'row', at, n);
    });
  }
  deleteRows(s: number, at: number, n = 1) {
    this.sheetOp(s, 'Delete rows', () => {
      this.hf.removeRows(this.ids[s], [at, n]);
      this.shiftMeta(s, 'row', at, -n);
    });
  }
  insertCols(s: number, at: number, n = 1) {
    this.sheetOp(s, 'Insert columns', () => {
      this.hf.addColumns(this.ids[s], [at, n]);
      this.shiftMeta(s, 'col', at, n);
    });
  }
  deleteCols(s: number, at: number, n = 1) {
    this.sheetOp(s, 'Delete columns', () => {
      this.hf.removeColumns(this.ids[s], [at, n]);
      this.shiftMeta(s, 'col', at, -n);
    });
  }
  setColWidth(s: number, cols: number[], w: number) {
    this.sheetOp(s, 'Column width', () => {
      for (const c of cols) this.sheets[s].colWidths.set(c, Math.max(0, Math.round(w)));
    });
  }
  setRowHeight(s: number, rows: number[], h: number) {
    this.sheetOp(s, 'Row height', () => {
      for (const r of rows) this.sheets[s].rowHeights.set(r, Math.max(0, Math.round(h)));
    });
  }
  setHidden(s: number, axis: 'row' | 'col', idx: number[], hidden: boolean) {
    this.sheetOp(s, hidden ? 'Hide' : 'Unhide', () => {
      const set = axis === 'row' ? this.sheets[s].hiddenRows : this.sheets[s].hiddenCols;
      for (const i of idx) hidden ? set.add(i) : set.delete(i);
    });
  }
  setFreeze(s: number, rows: number, cols: number) {
    this.sheetOp(s, 'Freeze panes', () => {
      this.sheets[s].freeze = { rows, cols };
    });
  }
  setPage(s: number, patch: Partial<PageSetup>) {
    this.sheetOp(s, 'Page setup', () => {
      this.sheets[s].page = { ...this.sheets[s].page, ...patch };
    });
  }
  setGridlines(s: number, on: boolean) {
    this.sheetOp(s, 'Gridlines', () => {
      this.sheets[s].showGrid = on;
    });
  }

  // ---------------------------------------------------------------- merge
  merge(s: number, g: Range, center = true) {
    const r = norm(g);
    if (r.r1 === r.r2 && r.c1 === r.c2) return;
    this.sheetOp(s, 'Merge cells', () => {
      const m = this.sheets[s];
      m.merges = m.merges.filter((x) => !intersects(x, r));
      // Keep the top-left value only, like desktop spreadsheets.
      const data = this.readGrid(s, r).map((row, i) => row.map((v, j) => (i === 0 && j === 0 ? v : null)));
      this.writeGrid(s, r, data);
      m.merges.push(r);
      if (center) m.styles.set(key(r.r1, r.c1), { ...(m.styles.get(key(r.r1, r.c1)) ?? {}), h: 'center', v: 'middle' });
    });
  }
  unmerge(s: number, g: Range) {
    this.sheetOp(s, 'Unmerge cells', () => {
      const m = this.sheets[s];
      m.merges = m.merges.filter((x) => !intersects(x, norm(g)));
    });
  }

  // ---------------------------------------------------------------- sort
  /** Sort rows of `g` by column `byCol`. Formulas move with their rows (references are rewritten by HyperFormula on paste). */
  sort(s: number, g: Range, byCol: number, asc: boolean, hasHeader: boolean) {
    const r = norm(g);
    const top = hasHeader ? r.r1 + 1 : r.r1;
    if (top > r.r2) return;
    this.sheetOp(s, 'Sort', () => {
      const body = { ...r, r1: top };
      const data = this.readGrid(s, body);
      const styles = Array.from({ length: body.r2 - body.r1 + 1 }, (_, i) =>
        Array.from({ length: body.c2 - body.c1 + 1 }, (_, j) => this.sheets[s].styles.get(key(body.r1 + i, body.c1 + j))),
      );
      const vals = data.map((_, i) => this.value(s, body.r1 + i, byCol));
      const order = data.map((_, i) => i);
      const rank = (v: unknown) => (typeof v === 'number' ? 0 : typeof v === 'string' && v !== '' ? 1 : typeof v === 'boolean' ? 2 : v instanceof DetailedCellError ? 3 : 4);
      order.sort((a, b) => {
        const va = vals[a];
        const vb = vals[b];
        const ra = rank(va);
        const rb = rank(vb);
        // Blanks always last, regardless of direction.
        if (ra === 4 || rb === 4) return ra === rb ? a - b : ra === 4 ? 1 : -1;
        let d = ra - rb;
        if (!d) {
          if (typeof va === 'number') d = va - (vb as number);
          else if (typeof va === 'string') d = va.localeCompare(vb as string, undefined, { numeric: true, sensitivity: 'base' });
          else if (typeof va === 'boolean') d = Number(va) - Number(vb);
        }
        return (asc ? d : -d) || a - b;
      });
      // Formulas move with their row; relative row references are shifted to the new position.
      const out: Raw[][] = order.map((src, dst) => this.shiftRowFormulas(data[src], dst - src));
      this.writeGrid(s, body, out);
      order.forEach((src, dst) => {
        styles[src].forEach((st, j) => {
          const k = key(body.r1 + dst, body.c1 + j);
          st ? this.sheets[s].styles.set(k, { ...st }) : this.sheets[s].styles.delete(k);
        });
      });
    });
  }
  /** Shift relative row references in formulas by `dr` rows (A1 → A3 for dr=2); $-anchored rows stay. */
  shiftRowFormulas(row: Raw[], dr: number): Raw[] {
    if (!dr) return row;
    return row.map((v) => (typeof v === 'string' && v.startsWith('=') ? shiftFormula(v, dr, 0) : v));
  }

  // ---------------------------------------------------------------- fill
  /** Fill `target` from `source` (drag the fill handle / Ctrl+D / Ctrl+R): series for numbers & dates, copies otherwise. */
  fill(s: number, source: Range, target: Range) {
    const src = norm(source);
    const tgt = norm(target);
    const all = { r1: Math.min(src.r1, tgt.r1), c1: Math.min(src.c1, tgt.c1), r2: Math.max(src.r2, tgt.r2), c2: Math.max(src.c2, tgt.c2) };
    // Compute every write first: HyperFormula cannot be read while a batch is open.
    const writes: { r: number; c: number; v: Raw; st?: CellStyle }[] = [];
    const vertical = tgt.c1 >= src.c1 && tgt.c2 <= src.c2;
    const lines = vertical ? src.c2 - src.c1 + 1 : src.r2 - src.r1 + 1;
    const n = vertical ? src.r2 - src.r1 + 1 : src.c2 - src.c1 + 1;
    for (let L = 0; L < lines; L++) {
      const at = (i: number) => (vertical ? { r: src.r1 + i, c: src.c1 + L } : { r: src.r1 + L, c: src.c1 + i });
      const raws = Array.from({ length: n }, (_, i) => this.raw(s, at(i).r, at(i).c));
      const sts = Array.from({ length: n }, (_, i) => this.style(s, at(i).r, at(i).c));
      const nums = raws.every((v) => typeof v === 'number');
      const step = nums ? (n === 1 ? (sts[0]?.numFmt && isDateFormat(sts[0].numFmt) ? 1 : 0) : ((raws[n - 1] as number) - (raws[0] as number)) / (n - 1)) : 0;
      const textSeries = n === 1 && typeof raws[0] === 'string' && /\d+$/.test(raws[0]) && !raws[0].startsWith('=');
      const span = vertical ? [tgt.r1, tgt.r2] : [tgt.c1, tgt.c2];
      const start = vertical ? src.r1 : src.c1;
      for (let p = span[0]; p <= span[1]; p++) {
        if (p >= start && p < start + n) continue;
        const off = p - start;
        const k = ((off % n) + n) % n;
        let v: Raw = raws[k];
        if (nums && (n > 1 || step)) v = (raws[0] as number) + step * off;
        else if (textSeries) v = (raws[0] as string).replace(/\d+$/, (d) => String(Number(d) + off).padStart(d.length, '0'));
        else if (typeof v === 'string' && v.startsWith('=')) {
          const d = off - k;
          v = vertical ? shiftFormula(v, d, 0) : shiftFormula(v, 0, d);
        }
        const pos = vertical ? { r: p, c: src.c1 + L } : { r: src.r1 + L, c: p };
        writes.push({ ...pos, v, st: sts[k] });
      }
    }
    this.cellsOp(s, all, 'Fill', () => {
      for (const w of writes) {
        this.hf.setCellContents(this.addr(s, w.r, w.c), [[w.v]]);
        w.st ? this.sheets[s].styles.set(key(w.r, w.c), { ...w.st }) : this.sheets[s].styles.delete(key(w.r, w.c));
      }
    });
  }

  // ---------------------------------------------------------------- regions, filter, find
  /** The block of non-empty cells around (r, c), like Ctrl+A / Ctrl+* in desktop spreadsheets. */
  currentRegion(s: number, r: number, c: number): Range {
    const g = { r1: r, c1: c, r2: r, c2: c };
    const filled = (row: number, col: number) => row >= 0 && col >= 0 && !this.isEmpty(s, row, col);
    let grew = true;
    let guard = 0;
    while (grew && guard++ < 10_000) {
      grew = false;
      const rowHas = (row: number) => { for (let col = Math.max(0, g.c1 - 1); col <= g.c2 + 1; col++) if (filled(row, col)) return true; return false; };
      const colHas = (col: number) => { for (let row = Math.max(0, g.r1 - 1); row <= g.r2 + 1; row++) if (filled(row, col)) return true; return false; };
      if (g.r1 > 0 && rowHas(g.r1 - 1)) { g.r1--; grew = true; }
      if (g.r2 < MAX_ROWS - 1 && rowHas(g.r2 + 1)) { g.r2++; grew = true; }
      if (g.c1 > 0 && colHas(g.c1 - 1)) { g.c1--; grew = true; }
      if (g.c2 < MAX_COLS - 1 && colHas(g.c2 + 1)) { g.c2++; grew = true; }
    }
    return g;
  }

  private filterCache: { version: number; sheet: number; rows: Set<number> } | null = null;
  /** Rows hidden by the AutoFilter (in addition to manually hidden rows). */
  filteredRows(s: number): Set<number> {
    const f = this.sheets[s]?.filter;
    if (!f || !Object.values(f.hidden).some((v) => v.length)) return EMPTY_SET;
    if (this.filterCache && this.filterCache.version === this.version && this.filterCache.sheet === s) return this.filterCache.rows;
    const rows = new Set<number>();
    for (let r = f.range.r1 + 1; r <= f.range.r2; r++) {
      for (const [col, vals] of Object.entries(f.hidden)) {
        if (vals.length && vals.includes(this.view(s, r, Number(col)).text)) {
          rows.add(r);
          break;
        }
      }
    }
    this.filterCache = { version: this.version, sheet: s, rows };
    return rows;
  }
  /** Distinct displayed values in a filter column, sorted, with "(Blanks)" as "". */
  filterValues(s: number, col: number): string[] {
    const f = this.sheets[s].filter;
    if (!f) return [];
    const set = new Set<string>();
    for (let r = f.range.r1 + 1; r <= f.range.r2; r++) set.add(this.view(s, r, col).text);
    return [...set].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b, undefined, { numeric: true })));
  }
  setFilter(s: number, range: Range | null) {
    this.sheetOp(s, range ? 'Filter' : 'Remove filter', () => {
      this.sheets[s].filter = range ? { range: norm(range), hidden: {} } : null;
    });
  }
  setFilterHidden(s: number, col: number, hidden: string[]) {
    const f = this.sheets[s].filter;
    if (!f) return;
    this.sheetOp(s, 'Filter', () => {
      const h = { ...this.sheets[s].filter!.hidden };
      if (hidden.length) h[col] = hidden;
      else delete h[col];
      this.sheets[s].filter = { range: { ...f.range }, hidden: h };
    });
  }
  clearFilterCriteria(s: number) {
    const f = this.sheets[s].filter;
    if (!f) return;
    this.sheetOp(s, 'Clear filter', () => {
      this.sheets[s].filter = { range: { ...f.range }, hidden: {} };
    });
  }

  /** Cells whose edit text (formulas as typed) or displayed value contains the query. Row-major order. */
  find(s: number, q: string, opts: { matchCase?: boolean; wholeCell?: boolean; inFormulas?: boolean } = {}): { r: number; c: number }[] {
    if (!q) return [];
    const u = this.used(s);
    const out: { r: number; c: number }[] = [];
    const needle = opts.matchCase ? q : q.toLowerCase();
    for (let r = 0; r <= u.rows; r++) for (let c = 0; c <= u.cols; c++) {
      if (this.isEmpty(s, r, c)) continue;
      let t = opts.inFormulas === false ? this.view(s, r, c).text : this.editText(s, r, c);
      if (!opts.matchCase) t = t.toLowerCase();
      if (opts.wholeCell ? t === needle : t.includes(needle)) out.push({ r, c });
    }
    return out;
  }
  /** Replace text inside cell contents (formulas included). Returns the number of cells changed. */
  replace(s: number, cells: { r: number; c: number }[], q: string, rep: string, matchCase = false): number {
    if (!cells.length || !q) return 0;
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), matchCase ? 'g' : 'gi');
    const writes: { r: number; c: number; v: Raw; fmt?: string }[] = [];
    for (const { r, c } of cells) {
      const cur = this.editText(s, r, c);
      const next = cur.replace(re, () => rep);
      if (next === cur) continue;
      const p = parseInput(next, this.style(s, r, c)?.numFmt);
      const raw = typeof p.raw === 'string' && !p.raw.startsWith('=') && !p.raw.startsWith("'") ? rawText(p.raw) : p.raw;
      writes.push({ r, c, v: raw, fmt: p.fmt });
    }
    if (!writes.length) return 0;
    const g = writes.reduce((a, w) => ({ r1: Math.min(a.r1, w.r), c1: Math.min(a.c1, w.c), r2: Math.max(a.r2, w.r), c2: Math.max(a.c2, w.c) }), { r1: writes[0].r, c1: writes[0].c, r2: writes[0].r, c2: writes[0].c });
    this.cellsOp(s, g, 'Replace', () => {
      for (const w of writes) {
        this.hf.setCellContents(this.addr(s, w.r, w.c), [[w.v]]);
        if (w.fmt) this.sheets[s].styles.set(key(w.r, w.c), { ...(this.sheets[s].styles.get(key(w.r, w.c)) ?? {}), numFmt: w.fmt });
      }
    });
    return writes.length;
  }

  /** Remove rows whose values (in the range's columns) repeat an earlier row. Returns how many were removed. */
  removeDuplicates(s: number, g: Range, hasHeader: boolean): number {
    const r = norm(g);
    const top = hasHeader ? r.r1 + 1 : r.r1;
    if (top > r.r2) return 0;
    const body = { ...r, r1: top };
    const data = this.readGrid(s, body);
    const seen = new Set<string>();
    const keep: Raw[][] = [];
    data.forEach((row, i) => {
      const k = JSON.stringify(row.map((_, j) => this.view(s, top + i, r.c1 + j).text.toLowerCase()));
      if (seen.has(k)) return;
      seen.add(k);
      keep.push(row);
    });
    const removed = data.length - keep.length;
    if (!removed) return 0;
    const out = [...keep, ...Array.from({ length: removed }, () => Array(r.c2 - r.c1 + 1).fill(null))];
    this.cellsOp(s, body, 'Remove duplicates', () => this.writeGrid(s, body, out));
    return removed;
  }
}

/** Shift relative references in a formula by rows/cols. Leaves strings, sheet names and $-anchors alone. */
export function shiftFormula(f: string, dr: number, dc: number): string {
  let out = '';
  let i = 0;
  while (i < f.length) {
    const ch = f[i];
    if (ch === '"') {
      const j = f.indexOf('"', i + 1);
      out += f.slice(i, j < 0 ? f.length : j + 1);
      i = j < 0 ? f.length : j + 1;
      continue;
    }
    if (ch === "'") {
      const j = f.indexOf("'", i + 1);
      out += f.slice(i, j < 0 ? f.length : j + 1);
      i = j < 0 ? f.length : j + 1;
      continue;
    }
    const m = /^(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7})(?![A-Za-z0-9_(])/.exec(f.slice(i));
    const prev = f[i - 1] ?? '';
    if (m && !/[A-Za-z0-9_.]/.test(prev)) {
      const col = m[1] ? m[2] : shiftCol(m[2], dc);
      const row = m[3] ? m[4] : String(Math.max(1, Number(m[4]) + dr));
      out += `${m[1]}${col}${m[3]}${row}`;
      i += m[0].length;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function shiftCol(name: string, dc: number): string {
  if (!dc) return name;
  let n = 0;
  for (const ch of name.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  n = Math.max(1, n + dc);
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export { inRange };
