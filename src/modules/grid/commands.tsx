import { useState } from 'react';
import { zoomStep, zoomTo } from '../../services/zoom';
import {
  Undo2, Redo2, Scissors, Copy, ClipboardPaste, Bold, Italic, Underline, Strikethrough, AArrowUp, AArrowDown, AlignLeft, AlignCenter, AlignRight,
  AlignVerticalJustifyStart, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, WrapText, TableCellsMerge, TableCellsSplit, DollarSign, Percent,
  MoveLeft, MoveRight, BetweenHorizontalStart, BetweenVerticalStart, Trash2, Sigma, ArrowDown, ArrowRight, Eraser, ArrowDownAZ, ArrowUpAZ,
  ArrowUpDown, Filter, FilterX, Search, Replace, Crosshair, CalendarDays, Clock, SquareFunction, Snowflake, Grid3x3, PanelTop, ZoomIn, ZoomOut, Scan,
  Paintbrush, MoveHorizontal, MoveVertical, EyeOff, Eye, FileSpreadsheet, Sheet as SheetIcon, PenLine, CopyX, Rows3, Columns3, Hash, Baseline, PaintBucket,
  SquareDashed, Printer, Code, SlidersHorizontal,
} from 'lucide-react';
import { registerCommands, type Command } from '../../services/commands';
import { useWorkspace } from '../../state/workspace';
import { confirmDialog, promptDialog, showDialog, toast, errorMessage } from '../../state/ui';
import { activeSession, getSession, sel, setSel, useGridView, type GridSession } from './session';
import {
  applyBorders, applyStyle, autoSum, autofitCols, autofitRows, copySelection, fillDir, goTo, insertNow, isWholeCols, isWholeRows, pasteText, styleOf,
  setSessionLookup, commitEdit, rangeToTsv, type BorderPreset, type PasteMode,
} from './actions';
import { newDocument } from '../../services/documents';
import { colName, MAX_COLS, MAX_ROWS, a1 } from './model';
import { bumpDecimals, NUMBER_FORMATS, formatValue } from './format';
import { cssFont } from './render';
import { FUNCTIONS, FN_CATEGORIES } from './functions';

setSessionLookup((id) => getSession(id));

const S = () => activeSession();
const readOnly = () => {
  const s = S();
  return !s || !!useWorkspace.getState().docs.find((d) => d.id === s.id)?.readOnly;
};
const writable = () => !!S() && !readOnly();

function cmd(
  id: string,
  label: string,
  icon: Command['icon'],
  run: (s: GridSession) => unknown,
  { keepEditing, ...extra }: Partial<Command> & { keepEditing?: boolean } = {},
): Command {
  return {
    id,
    label,
    icon,
    category: 'Grid',
    modules: ['grid'],
    enabled: writable,
    run: () => {
      const s = S();
      if (!s) return;
      // Formatting commands apply after the cell being typed is committed.
      if (useGridView.getState().editing && !keepEditing) commitEdit();
      try {
        return run(s);
      } catch (e) {
        toast('warning', label.replace(/…$/, ''), errorMessage(e));
      }
    },
    ...extra,
  };
}

const sheetIdx = (s: GridSession) => s.book.active;
const range = (s: GridSession) => sel(s).range;
/** Rows / columns an insert or delete applies to (a whole-column selection means just the active row, and vice versa). */
const rowsOf = (s: GridSession) => {
  const g = range(s);
  return isWholeCols(g) && !isWholeRows(g) ? { at: sel(s).r, n: 1 } : { at: g.r1, n: g.r2 - g.r1 + 1 };
};
const colsOf = (s: GridSession) => {
  const g = range(s);
  return isWholeRows(g) && !isWholeCols(g) ? { at: sel(s).c, n: 1 } : { at: g.c1, n: g.c2 - g.c1 + 1 };
};
const list = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const toggle = (k: 'bold' | 'italic' | 'underline' | 'strike' | 'wrap') => (s: GridSession) => {
  const on = !styleOf(s)[k];
  applyStyle(s, { [k]: on });
};
const isOn = (k: 'bold' | 'italic' | 'underline' | 'strike' | 'wrap') => () => {
  const s = S();
  return !!s && !!styleOf(s)[k];
};
const alignIs = (axis: 'h' | 'v', v: string) => () => {
  const s = S();
  return !!s && styleOf(s)[axis] === v;
};

async function clipboardWrite(text: string, html: string) {
  try {
    if ('ClipboardItem' in window && navigator.clipboard?.write) {
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([text], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' }) })]);
    } else await navigator.clipboard.writeText(text);
  } catch {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      toast('info', 'Use Ctrl+C', 'This system blocked clipboard access from the button. The keyboard shortcut works.');
    }
  }
}

async function pasteFromClipboard(mode: PasteMode) {
  const s = S();
  if (!s) return;
  let text: string | null = null;
  try {
    text = await navigator.clipboard.readText();
  } catch {
    // Our own copy can still be pasted without reading the system clipboard.
    if (useGridView.getState().clip) text = null;
    else {
      toast('info', 'Use Ctrl+V', 'This system blocked clipboard access from the button. The keyboard shortcut works.');
      return;
    }
  }
  if (text === null) {
    const clip = useGridView.getState().clip!;
    const src = getSession(clip.id);
    if (!src) return;
    text = rangeToTsv(src.book, clip.sheet, clip.range);
  }
  pasteText(s, text, mode);
}

// ---------------------------------------------------------------- dialogs

function SortForm({ s, state }: { s: GridSession; state: { col: number; asc: boolean; header: boolean } }) {
  const g = s.book.clipToUsed(s.book.active, range(s));
  const [, force] = useState(0);
  const set = (p: Partial<typeof state>) => {
    Object.assign(state, p);
    force((n) => n + 1);
  };
  const label = (c: number) => (state.header ? s.book.view(s.book.active, g.r1, c).text || `Column ${colName(c)}` : `Column ${colName(c)}`);
  return (
    <div className="form-grid">
      <label>
        Sort by
        <select className="input" value={state.col} onChange={(e) => set({ col: Number(e.target.value) })} aria-label="Sort by column">
          {list(g.c1, g.c2).map((c) => (
            <option key={c} value={c}>
              {label(c)}
            </option>
          ))}
        </select>
      </label>
      <label>
        Order
        <select className="input" value={state.asc ? 'asc' : 'desc'} onChange={(e) => set({ asc: e.target.value === 'asc' })} aria-label="Order">
          <option value="asc">A to Z / smallest to largest</option>
          <option value="desc">Z to A / largest to smallest</option>
        </select>
      </label>
      <label className="check">
        <input type="checkbox" checked={state.header} onChange={(e) => set({ header: e.target.checked })} /> My data has headers
      </label>
    </div>
  );
}

/** Sort range: the selection, or the data block around the active cell. */
function sortRange(s: GridSession) {
  const g = range(s);
  const single = g.r1 === g.r2 && g.c1 === g.c2;
  return single ? s.book.currentRegion(sheetIdx(s), g.r1, g.c1) : s.book.clipToUsed(sheetIdx(s), g);
}
/** A header row is assumed when the first row is text and the second row has a number/date. */
function looksLikeHeader(s: GridSession, g: { r1: number; c1: number; c2: number; r2: number }) {
  if (g.r2 <= g.r1) return false;
  let textTop = 0;
  let numBelow = 0;
  for (let c = g.c1; c <= g.c2; c++) {
    if (typeof s.book.value(sheetIdx(s), g.r1, c) === 'string') textTop++;
    if (typeof s.book.value(sheetIdx(s), g.r1 + 1, c) === 'number') numBelow++;
  }
  return textTop === g.c2 - g.c1 + 1 || (textTop > 0 && numBelow > 0);
}

function quickSort(s: GridSession, asc: boolean) {
  const g = sortRange(s);
  if (g.r1 === g.r2) return toast('info', 'Nothing to sort', 'Select a range with more than one row.');
  const cur = sel(s);
  const f = s.book.sheets[sheetIdx(s)].filter;
  const header = f && f.range.r1 === g.r1 ? true : looksLikeHeader(s, g);
  s.book.sort(sheetIdx(s), g, Math.min(Math.max(cur.c, g.c1), g.c2), asc, header);
}

async function customSort(s: GridSession) {
  const g = sortRange(s);
  const state = { col: Math.min(Math.max(sel(s).c, g.c1), g.c2), asc: true, header: looksLikeHeader(s, g) };
  const r = await showDialog({
    title: 'Sort',
    message: <SortForm s={s} state={state} />,
    buttons: [
      { label: 'Cancel', value: 'cancel' },
      { label: 'Sort', value: 'ok', primary: true },
    ],
  });
  if (r.button === 'ok') {
    s.book.sort(sheetIdx(s), g, state.col, state.asc, state.header);
    setSel(s, { ...sel(s), range: g });
  }
}

function FunctionPicker({ state }: { state: { name: string } }) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string>('All');
  const [pick, setPick] = useState(state.name);
  const shown = FUNCTIONS.filter((f) => (cat === 'All' || f.cat === cat) && (f.name + ' ' + f.desc).toLowerCase().includes(q.toLowerCase()));
  const info = FUNCTIONS.find((f) => f.name === pick);
  return (
    <div className="fn-picker">
      <div className="fn-top">
        <input className="input" placeholder="Search for a function" aria-label="Search for a function" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        <select className="input" value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category">
          <option>All</option>
          {FN_CATEGORIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </div>
      <div className="fn-list" role="listbox" aria-label="Functions">
        {shown.map((f) => (
          <button
            key={f.name}
            role="option"
            aria-selected={f.name === pick}
            className={`fn-item${f.name === pick ? ' selected' : ''}`}
            onClick={() => {
              setPick(f.name);
              state.name = f.name;
            }}
            onDoubleClick={() => {
              state.name = f.name;
              (document.querySelector('.modal .btn-primary') as HTMLButtonElement | null)?.click();
            }}
          >
            {f.name}
          </button>
        ))}
      </div>
      {info && (
        <div className="fn-info">
          <b>
            {info.name}({info.args})
          </b>
          <div className="muted">{info.desc}</div>
        </div>
      )}
    </div>
  );
}

/** Start typing =FN( in the active cell, keeping any formula already being typed. */
export function insertFunction(s: GridSession, name: string) {
  const ed = useGridView.getState().editing;
  if (ed && ed.id === s.id) {
    const ins = (ed.text ? '' : '=') + `${name}(`;
    const text = ed.text.slice(0, ed.caret) + ins + ed.text.slice(ed.caret);
    useGridView.getState().set({ editing: { ...ed, text, caret: ed.caret + ins.length, ref: null } });
    return;
  }
  const text = `=${name}()`;
  const cur = sel(s);
  useGridView.getState().set({
    editing: { id: s.id, sheet: s.book.active, r: cur.r, c: cur.c, text, mode: 'enter', from: 'cell', ref: null, caret: text.length - 1 },
  });
}

async function insertFunctionDialog(s: GridSession) {
  const state = { name: 'SUM' };
  const r = await showDialog({
    title: 'Insert function',
    message: <FunctionPicker state={state} />,
    buttons: [
      { label: 'Cancel', value: 'cancel' },
      { label: 'Insert', value: 'ok', primary: true },
    ],
  });
  if (r.button === 'ok') insertFunction(s, state.name);
}

function FormatForm({ s, state }: { s: GridSession; state: { code: string } }) {
  const [code, setCode] = useState(state.code);
  const cur = sel(s);
  const sample = s.book.value(s.book.active, cur.r, cur.c);
  const preview = (() => {
    try {
      return formatValue(typeof sample === 'number' || typeof sample === 'string' ? sample : 1234.5678, code).text;
    } catch {
      return '';
    }
  })();
  const set = (c: string) => {
    setCode(c);
    state.code = c;
  };
  return (
    <div className="form-grid">
      <div className="fmt-list" role="listbox" aria-label="Number formats">
        {NUMBER_FORMATS.map((f) => (
          <button key={f.id} role="option" aria-selected={code === f.code} className={`fn-item${code === f.code ? ' selected' : ''}`} onClick={() => set(f.code)}>
            {f.label}
          </button>
        ))}
        {['0', '0.00', '#,##0', '0%', 'yyyy-mm-dd', 'mmm d, yyyy', 'hh:mm', '[h]:mm:ss', '#,##0.00;[Red]-#,##0.00'].map((c) => (
          <button key={c} role="option" aria-selected={code === c} className={`fn-item mono${code === c ? ' selected' : ''}`} onClick={() => set(c)}>
            {c}
          </button>
        ))}
      </div>
      <label>
        Format code
        <input className="input mono" aria-label="Format code" value={code} onChange={(e) => set(e.target.value)} />
      </label>
      <div className="muted">
        Sample: <b>{preview}</b>
      </div>
    </div>
  );
}

async function formatCellsDialog(s: GridSession) {
  const state = { code: styleOf(s).numFmt ?? 'General' };
  const r = await showDialog({
    title: 'Number format',
    message: <FormatForm s={s} state={state} />,
    buttons: [
      { label: 'Cancel', value: 'cancel' },
      { label: 'OK', value: 'ok', primary: true },
    ],
  });
  if (r.button === 'ok') applyStyle(s, { numFmt: /^general$/i.test(state.code.trim()) ? undefined : state.code.trim() }, 'Number format');
}

async function sizeDialog(s: GridSession, axis: 'col' | 'row') {
  const g = range(s);
  const meta = s.book.sheets[sheetIdx(s)];
  const cur = axis === 'col' ? (meta.colWidths.get(g.c1) ?? 72) : (meta.rowHeights.get(g.r1) ?? 22);
  const v = await promptDialog(axis === 'col' ? 'Column width' : 'Row height', axis === 'col' ? 'Width in pixels' : 'Height in pixels', String(cur));
  if (v === null) return;
  const n = Number(v);
  if (!isFinite(n) || n < 0 || n > 2000) return toast('warning', 'Enter a number from 0 to 2000');
  if (axis === 'col') s.book.setColWidth(sheetIdx(s), list(g.c1, Math.min(g.c2, g.c1 + 16383)), n);
  else s.book.setRowHeight(sheetIdx(s), list(g.r1, Math.min(g.r2, g.r1 + 100_000)), n);
}

function freezeAt(s: GridSession, rows: number, cols: number) {
  s.book.setFreeze(sheetIdx(s), rows, cols);
}

const zoom = (d: number) => () => zoomStep(d > 0 ? 1 : -1);

export const CELL_STYLES: { label: string; style: Record<string, unknown> }[] = [
  { label: 'Normal', style: {} },
  { label: 'Good', style: { fill: '#C6EFCE', color: '#006100' } },
  { label: 'Bad', style: { fill: '#FFC7CE', color: '#9C0006' } },
  { label: 'Neutral', style: { fill: '#FFEB9C', color: '#9C5700' } },
  { label: 'Title', style: { size: 18, bold: true, color: '#1F3864' } },
  { label: 'Heading 1', style: { size: 15, bold: true, color: '#1F3864', bb: { style: 'thick', color: '#4472C4' } } },
  { label: 'Heading 2', style: { size: 13, bold: true, color: '#1F3864', bb: { style: 'thick', color: '#A9C4EB' } } },
  { label: 'Total', style: { bold: true, bt: { style: 'thin', color: '#4472C4' }, bb: { style: 'double', color: '#4472C4' } } },
  { label: 'Input', style: { fill: '#FFCC99', color: '#3F3F76', bt: { style: 'thin', color: '#7F7F7F' }, bb: { style: 'thin', color: '#7F7F7F' }, bl: { style: 'thin', color: '#7F7F7F' }, br: { style: 'thin', color: '#7F7F7F' } } },
  { label: 'Note', style: { fill: '#FFFFCC', bt: { style: 'thin', color: '#B2B2B2' }, bb: { style: 'thin', color: '#B2B2B2' }, bl: { style: 'thin', color: '#B2B2B2' }, br: { style: 'thin', color: '#B2B2B2' } } },
  { label: 'Accent', style: { fill: '#18804F', color: '#FFFFFF', bold: true } },
];

export function applyCellStyle(s: GridSession, style: Record<string, unknown>) {
  applyStyle(s, (cur) => {
    // Keep the number format and alignment; replace font, fill and borders.
    const keep = { numFmt: cur.numFmt, h: cur.h, v: cur.v, wrap: cur.wrap };
    return { ...keep, ...style };
  }, 'Cell style');
}

export function setBorders(preset: BorderPreset) {
  const s = S();
  if (!s) return;
  useGridView.getState().set({ border: preset });
  applyBorders(s, preset);
}

export function registerGridCommands(): () => void {
  const cmds: Command[] = [
    cmd('grid.undo', 'Undo', Undo2, (s) => s.book.undo(), {
      shortcut: 'Ctrl+Z',
      enabled: () => !!S()?.book.canUndo && !readOnly(),
      description: 'Undo the last change',
    }),
    cmd('grid.redo', 'Redo', Redo2, (s) => s.book.redo(), { shortcut: 'Ctrl+Y', altShortcuts: ['Ctrl+Shift+Z'], enabled: () => !!S()?.book.canRedo && !readOnly() }),
    cmd('grid.cut', 'Cut', Scissors, (s) => { const o = copySelection(s, true); void clipboardWrite(o.text, o.html); }, { shortcut: 'Ctrl+X', globalShortcut: false }),
    cmd('grid.copy', 'Copy', Copy, (s) => { const o = copySelection(s, false); void clipboardWrite(o.text, o.html); }, { shortcut: 'Ctrl+C', globalShortcut: false, enabled: () => !!S() }),
    cmd('grid.paste', 'Paste', ClipboardPaste, () => pasteFromClipboard('all'), { shortcut: 'Ctrl+V', globalShortcut: false }),
    cmd('grid.pasteValues', 'Paste values', ClipboardPaste, () => pasteFromClipboard('values'), { shortcut: 'Ctrl+Shift+V' }),
    cmd('grid.pasteFormats', 'Paste formatting', Paintbrush, () => pasteFromClipboard('formats')),
    cmd('grid.pasteTranspose', 'Paste transposed', ArrowUpDown, () => pasteFromClipboard('transpose')),
    cmd('grid.formatPainter', 'Format Painter', Paintbrush, (s) => {
      const on = useGridView.getState().painter;
      useGridView.getState().set({ painter: on ? null : { style: { ...styleOf(s) } } });
      if (!on) toast('info', 'Format Painter', 'Select the cells to apply the format to.');
    }, { active: () => !!useGridView.getState().painter, description: 'Copy formatting from the selected cell to the next cells you select' }),

    cmd('grid.bold', 'Bold', Bold, toggle('bold'), { shortcut: 'Ctrl+B', active: isOn('bold') }),
    cmd('grid.italic', 'Italic', Italic, toggle('italic'), { shortcut: 'Ctrl+I', active: isOn('italic') }),
    cmd('grid.underline', 'Underline', Underline, toggle('underline'), { shortcut: 'Ctrl+U', active: isOn('underline') }),
    cmd('grid.strike', 'Strikethrough', Strikethrough, toggle('strike'), { shortcut: 'Ctrl+5', active: isOn('strike') }),
    cmd('grid.growFont', 'Increase font size', AArrowUp, (s) => applyStyle(s, (st) => ({ ...st, size: Math.min(409, (st.size ?? 11) + 1) }), 'Font size')),
    cmd('grid.shrinkFont', 'Decrease font size', AArrowDown, (s) => applyStyle(s, (st) => ({ ...st, size: Math.max(1, (st.size ?? 11) - 1) }), 'Font size')),
    cmd('grid.fillColor', 'Fill color', PaintBucket, (s) => applyStyle(s, { fill: useGridView.getState().fill }, 'Fill color')),
    cmd('grid.fontColor', 'Font color', Baseline, (s) => applyStyle(s, { color: useGridView.getState().color }, 'Font color')),
    cmd('grid.borders', 'Borders', SquareDashed, () => setBorders(useGridView.getState().border as BorderPreset)),

    cmd('grid.alignLeft', 'Align left', AlignLeft, (s) => applyStyle(s, { h: styleOf(s).h === 'left' ? undefined : 'left' }), { active: alignIs('h', 'left') }),
    cmd('grid.alignCenter', 'Center', AlignCenter, (s) => applyStyle(s, { h: styleOf(s).h === 'center' ? undefined : 'center' }), { active: alignIs('h', 'center') }),
    cmd('grid.alignRight', 'Align right', AlignRight, (s) => applyStyle(s, { h: styleOf(s).h === 'right' ? undefined : 'right' }), { active: alignIs('h', 'right') }),
    cmd('grid.alignTop', 'Top align', AlignVerticalJustifyStart, (s) => applyStyle(s, { v: 'top' }), { active: alignIs('v', 'top') }),
    cmd('grid.alignMiddle', 'Middle align', AlignVerticalJustifyCenter, (s) => applyStyle(s, { v: 'middle' }), { active: alignIs('v', 'middle') }),
    cmd('grid.alignBottom', 'Bottom align', AlignVerticalJustifyEnd, (s) => applyStyle(s, { v: undefined }), { active: () => { const s = S(); return !!s && !styleOf(s).v; } }),
    cmd('grid.wrap', 'Wrap text', WrapText, toggle('wrap'), { active: isOn('wrap') }),
    cmd('grid.merge', 'Merge & center', TableCellsMerge, (s) => s.book.merge(sheetIdx(s), s.book.clipToUsed(sheetIdx(s), range(s)), true)),
    cmd('grid.mergeAcross', 'Merge across', TableCellsMerge, (s) => {
      const g = s.book.clipToUsed(sheetIdx(s), range(s));
      for (let r = g.r1; r <= g.r2; r++) s.book.merge(sheetIdx(s), { ...g, r1: r, r2: r }, false);
    }),
    cmd('grid.mergeCells', 'Merge cells', TableCellsMerge, (s) => s.book.merge(sheetIdx(s), s.book.clipToUsed(sheetIdx(s), range(s)), false)),
    cmd('grid.unmerge', 'Unmerge cells', TableCellsSplit, (s) => s.book.unmerge(sheetIdx(s), range(s))),

    cmd('grid.currency', 'Currency format', DollarSign, (s) => applyStyle(s, { numFmt: '"$"#,##0.00' }, 'Number format')),
    cmd('grid.percent', 'Percent style', Percent, (s) => applyStyle(s, { numFmt: '0%' }, 'Number format'), { shortcut: 'Ctrl+Shift+5' }),
    cmd('grid.comma', 'Comma style', Hash, (s) => applyStyle(s, { numFmt: '#,##0.00' }, 'Number format')),
    cmd('grid.incDecimal', 'Increase decimal', MoveLeft, (s) => {
      const cur = sel(s);
      const v = s.book.value(sheetIdx(s), cur.r, cur.c);
      const fmt = bumpDecimals(styleOf(s).numFmt, 1, typeof v === 'number' ? v : 0);
      applyStyle(s, { numFmt: fmt }, 'Number format');
    }),
    cmd('grid.decDecimal', 'Decrease decimal', MoveRight, (s) => {
      const cur = sel(s);
      const v = s.book.value(sheetIdx(s), cur.r, cur.c);
      const fmt = bumpDecimals(styleOf(s).numFmt, -1, typeof v === 'number' ? v : 0);
      applyStyle(s, { numFmt: fmt }, 'Number format');
    }),
    cmd('grid.formatCells', 'Number format…', SlidersHorizontal, formatCellsDialog, { shortcut: 'Ctrl+1', description: 'Choose or type a number format code' }),

    cmd('grid.insertRows', 'Insert rows', BetweenHorizontalStart, (s) => { const r = rowsOf(s); s.book.insertRows(sheetIdx(s), r.at, Math.min(r.n, 10000)); }, { shortcut: 'Ctrl+Alt+Plus' }),
    cmd('grid.insertCols', 'Insert columns', BetweenVerticalStart, (s) => { const c = colsOf(s); s.book.insertCols(sheetIdx(s), c.at, Math.min(c.n, 1000)); }),
    cmd('grid.deleteRows', 'Delete rows', Trash2, async (s) => {
      const { at, n } = rowsOf(s);
      if (n > 1000 && !(await confirmDialog('Delete rows', `Delete ${n.toLocaleString()} rows?`, 'Delete', true))) return;
      s.book.deleteRows(sheetIdx(s), at, n);
    }, { shortcut: 'Ctrl+Alt+-' }),
    cmd('grid.deleteCols', 'Delete columns', Trash2, (s) => { const c = colsOf(s); s.book.deleteCols(sheetIdx(s), c.at, c.n); }),
    cmd('grid.insertSheet', 'Insert sheet', SheetIcon, (s) => s.book.addSheet(), { shortcut: 'Shift+F11' }),
    cmd('grid.deleteSheet', 'Delete sheet', CopyX, async (s) => {
      const name = s.book.sheets[sheetIdx(s)].name;
      const empty = s.book.used(sheetIdx(s)).rows < 0;
      if (!empty && !(await confirmDialog('Delete sheet', `Delete “${name}” and everything on it? You can undo this.`, 'Delete', true))) return;
      s.book.deleteSheet(sheetIdx(s));
    }, { enabled: () => writable() && (S()?.book.sheets.length ?? 0) > 1 }),
    cmd('grid.renameSheet', 'Rename sheet…', PenLine, async (s) => {
      const i = sheetIdx(s);
      const v = await promptDialog('Rename sheet', 'Sheet name', s.book.sheets[i].name);
      if (v) s.book.renameSheet(i, v);
    }),
    cmd('grid.colWidth', 'Column width…', MoveHorizontal, (s) => sizeDialog(s, 'col')),
    cmd('grid.rowHeight', 'Row height…', MoveVertical, (s) => sizeDialog(s, 'row')),
    cmd('grid.autofitCols', 'AutoFit column width', Columns3, (s) => { const g = s.book.clipToUsed(sheetIdx(s), range(s)); autofitCols(s, list(g.c1, g.c2), (st) => cssFont(st, 1)); }),
    cmd('grid.autofitRows', 'AutoFit row height', Rows3, (s) => { const g = s.book.clipToUsed(sheetIdx(s), range(s)); autofitRows(s, list(g.r1, g.r2)); }),
    cmd('grid.hideRows', 'Hide rows', EyeOff, (s) => { const g = s.book.clipToUsed(sheetIdx(s), range(s)); s.book.setHidden(sheetIdx(s), 'row', list(g.r1, g.r2), true); }),
    cmd('grid.unhideRows', 'Unhide rows', Eye, (s) => {
      const g = range(s);
      const hid = [...s.book.sheets[sheetIdx(s)].hiddenRows].filter((r) => r >= Math.max(0, g.r1 - 1) && r <= g.r2 + 1);
      s.book.setHidden(sheetIdx(s), 'row', isWholeCols(g) || (g.r1 === 0 && g.r2 === MAX_ROWS - 1) ? [...s.book.sheets[sheetIdx(s)].hiddenRows] : hid, false);
    }),
    cmd('grid.hideCols', 'Hide columns', EyeOff, (s) => { const g = s.book.clipToUsed(sheetIdx(s), range(s)); s.book.setHidden(sheetIdx(s), 'col', list(g.c1, g.c2), true); }),
    cmd('grid.unhideCols', 'Unhide columns', Eye, (s) => {
      const g = range(s);
      const all = isWholeRows(g) || (g.c1 === 0 && g.c2 === MAX_COLS - 1);
      const hid = [...s.book.sheets[sheetIdx(s)].hiddenCols].filter((c) => all || (c >= Math.max(0, g.c1 - 1) && c <= g.c2 + 1));
      s.book.setHidden(sheetIdx(s), 'col', hid, false);
    }),

    cmd('grid.autoSum', 'AutoSum', Sigma, (s) => autoSum(s, 'SUM'), { shortcut: 'Alt+=' }),
    cmd('grid.fillDown', 'Fill down', ArrowDown, (s) => fillDir(s, 'down'), { shortcut: 'Ctrl+D' }),
    cmd('grid.fillRight', 'Fill right', ArrowRight, (s) => fillDir(s, 'right'), { shortcut: 'Ctrl+R' }),
    cmd('grid.clearAll', 'Clear all', Eraser, (s) => s.book.clear(sheetIdx(s), range(s), 'all')),
    cmd('grid.clearContents', 'Clear contents', Eraser, (s) => s.book.clear(sheetIdx(s), range(s), 'contents'), { shortcut: 'Delete', globalShortcut: false }),
    cmd('grid.clearFormats', 'Clear formats', Eraser, (s) => s.book.clear(sheetIdx(s), range(s), 'formats')),

    cmd('grid.sortAsc', 'Sort A to Z', ArrowDownAZ, (s) => quickSort(s, true)),
    cmd('grid.sortDesc', 'Sort Z to A', ArrowUpAZ, (s) => quickSort(s, false)),
    cmd('grid.customSort', 'Custom sort…', ArrowUpDown, customSort),
    cmd('grid.filter', 'Filter', Filter, (s) => {
      const i = sheetIdx(s);
      if (s.book.sheets[i].filter) return s.book.setFilter(i, null);
      const g = range(s);
      const region = g.r1 === g.r2 && g.c1 === g.c2 ? s.book.currentRegion(i, g.r1, g.c1) : s.book.clipToUsed(i, g);
      if (region.r1 === region.r2 && s.book.isEmpty(i, region.r1, region.c1)) return toast('info', 'Nothing to filter', 'Select a cell in a table of data first.');
      s.book.setFilter(i, region);
    }, { shortcut: 'Ctrl+Shift+L', active: () => !!S()?.book.sheets[S()!.book.active].filter }),
    cmd('grid.clearFilter', 'Clear filter', FilterX, (s) => s.book.clearFilterCriteria(sheetIdx(s)), {
      enabled: () => writable() && Object.values(S()?.book.sheets[S()!.book.active].filter?.hidden ?? {}).some((v) => v.length),
    }),
    cmd('grid.removeDuplicates', 'Remove duplicates', CopyX, async (s) => {
      const g = sortRange(s);
      const header = looksLikeHeader(s, g);
      const ok = await confirmDialog(
        'Remove duplicates',
        `Remove rows in ${a1(g.r1, g.c1)}:${a1(g.r2, g.c2)} that repeat an earlier row${header ? ' (the first row is treated as headers)' : ''}?`,
        'Remove',
      );
      if (!ok) return;
      const n = s.book.removeDuplicates(sheetIdx(s), g, header);
      toast(n ? 'success' : 'info', n ? `Removed ${n} duplicate ${n === 1 ? 'row' : 'rows'}` : 'No duplicates found');
    }),

    cmd('grid.find', 'Find', Search, () => useGridView.getState().set({ find: 'find' }), { shortcut: 'Ctrl+F', enabled: () => !!S() }),
    cmd('grid.replace', 'Replace', Replace, () => useGridView.getState().set({ find: 'replace' }), { shortcut: 'Ctrl+H' }),
    cmd('grid.goTo', 'Go to…', Crosshair, async (s) => {
      const v = await promptDialog('Go to', 'Reference (e.g. B5, A1:C10 or Sheet2!A1)', '');
      if (v && !goTo(s, v)) toast('warning', 'Reference isn’t valid');
    }, { shortcut: 'Ctrl+G', enabled: () => !!S() }),

    cmd('grid.insertDate', 'Insert date', CalendarDays, (s) => insertNow(s, 'date'), { shortcut: 'Ctrl+;' }),
    cmd('grid.insertTime', 'Insert time', Clock, (s) => insertNow(s, 'time'), { shortcut: 'Ctrl+Shift+:' }),
    cmd('grid.insertFunction', 'Insert function', SquareFunction, insertFunctionDialog, { shortcut: 'Shift+F3', keepEditing: true }),

    cmd('grid.freezePanes', 'Freeze panes', Snowflake, (s) => {
      const cur = sel(s);
      freezeAt(s, cur.r, cur.c);
    }, { description: 'Keep rows above and columns left of the active cell visible while scrolling' }),
    cmd('grid.freezeTopRow', 'Freeze top row', Snowflake, (s) => freezeAt(s, 1, 0)),
    cmd('grid.freezeFirstCol', 'Freeze first column', Snowflake, (s) => freezeAt(s, 0, 1)),
    cmd('grid.unfreeze', 'Unfreeze panes', Snowflake, (s) => freezeAt(s, 0, 0)),
    cmd('grid.gridlines', 'Gridlines', Grid3x3, (s) => s.book.setGridlines(sheetIdx(s), !s.book.sheets[sheetIdx(s)].showGrid), {
      active: () => !!S()?.book.sheets[S()!.book.active].showGrid,
    }),
    cmd('grid.headings', 'Headings', PanelTop, () => useGridView.getState().set({ headings: !useGridView.getState().headings }), {
      active: () => useGridView.getState().headings,
      enabled: () => !!S(),
    }),
    cmd('grid.showFormulas', 'Show formulas', Code, () => useGridView.getState().set({ showFormulas: !useGridView.getState().showFormulas }), {
      shortcut: 'Ctrl+`',
      active: () => useGridView.getState().showFormulas,
      enabled: () => !!S(),
    }),
    cmd('grid.zoomIn', 'Zoom in', ZoomIn, zoom(10), { shortcut: 'Ctrl+Plus', enabled: () => !!S() }),
    cmd('grid.zoomOut', 'Zoom out', ZoomOut, zoom(-10), { shortcut: 'Ctrl+Minus', enabled: () => !!S() }),
    cmd('grid.zoom100', '100%', Scan, () => zoomTo(100), { shortcut: 'Ctrl+0', enabled: () => !!S() }),
    cmd('grid.zoomSelection', 'Zoom to selection', Scan, (s) => {
      const g = s.book.clipToUsed(sheetIdx(s), range(s));
      const el = document.querySelector('.grid-scroll') as HTMLElement | null;
      if (!el) return;
      const meta = s.book.sheets[sheetIdx(s)];
      let w = 0;
      for (let c = g.c1; c <= g.c2; c++) w += meta.hiddenCols.has(c) ? 0 : (meta.colWidths.get(c) ?? 72);
      let h = 0;
      for (let r = g.r1; r <= Math.min(g.r2, g.r1 + 5000); r++) h += meta.hiddenRows.has(r) ? 0 : (meta.rowHeights.get(r) ?? 22);
      const z = Math.floor(Math.min((el.clientWidth - 60) / Math.max(1, w), (el.clientHeight - 30) / Math.max(1, h)) * 100);
      useGridView.getState().set({ zoom: Math.max(10, Math.min(400, Math.floor(z / 10) * 10)) });
    }, { enabled: () => !!S() }),
    cmd('grid.print', 'Print…', Printer, () => window.print(), { enabled: () => !!S() }),
    cmd('grid.newSheetFile', 'New workbook', FileSpreadsheet, () => newDocument('grid'), { enabled: () => true }),
  ];
  return registerCommands(cmds);
}
