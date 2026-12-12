import type { ModuleAdapter } from '../../services/adapters';
import { toast } from '../../state/ui';
import { Book, serializeMeta, type BookSnapshot } from './engine';
import { newSheet } from './model';
import { csvToRaws, rowsToCsv } from './csv';
import { readXlsx, writeXlsx } from './xlsx';
import { createSession, disposeSession, getSession, useGridView } from './session';
import { commitEdit } from './actions';

const encoder = new TextEncoder();

function need(id: string) {
  const s = getSession(id);
  if (!s) throw new Error('Workbook is not loaded');
  return s;
}

function decode(data: Uint8Array): string {
  // UTF-8 (with or without BOM); fall back to Windows-1252 for legacy exports.
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data).replace(/^﻿/, '');
  } catch {
    return new TextDecoder('windows-1252').decode(data);
  }
}

/** Plain-text table of a sheet's displayed values (what CSV/TSV keep). */
function sheetRows(book: Book, s: number): string[][] {
  const u = book.used(s);
  const rows: string[][] = [];
  for (let r = 0; r <= u.rows; r++) {
    const row: string[] = [];
    for (let c = 0; c <= u.cols; c++) {
      const v = book.value(s, r, c);
      // Numbers are written plainly (not with display formats) so they re-import as numbers,
      // except dates/percent/currency, which keep their displayed text.
      const st = book.style(s, r, c);
      row.push(typeof v === 'number' && (!st?.numFmt || /^(general|0|0\.0+|#,##0(\.0+)?)$/i.test(st.numFmt)) ? String(Number(v.toPrecision(15))) : book.view(s, r, c).text);
    }
    rows.push(row);
  }
  return rows;
}

export const gridAdapter: ModuleAdapter = {
  kind: 'grid',
  defaultFormat: 'xlsx',
  createBlank(id) {
    createSession(id, new Book());
  },
  async load(id, data, format) {
    if (format === 'xlsx') {
      const r = await readXlsx(data);
      createSession(id, new Book(r.snapshot));
      if (r.dropped.length) toast('warning', 'Some content could not be shown', `Not supported yet: ${r.dropped.join(', ')}. Saving will not include them.`);
      return;
    }
    const text = decode(data);
    if (format === 'tessera-grid') {
      const snap = JSON.parse(text) as BookSnapshot;
      if (snap.kind !== 'grid') throw new Error('This recovery file is not a workbook');
      createSession(id, new Book(snap));
      return;
    }
    if (format === 'csv' || format === 'tsv') {
      const { data: raws, formats } = csvToRaws(text, format === 'tsv' ? '\t' : undefined);
      const meta = newSheet('Sheet1');
      for (const [k, f] of formats) meta.styles.set(k, { numFmt: f });
      const snap: BookSnapshot = { tessera: 1, kind: 'grid', active: 0, sheets: [{ name: 'Sheet1', data: raws, meta: serializeMeta(meta) }] };
      createSession(id, new Book(snap));
      return;
    }
    throw new Error(`Grid cannot read .${format} files`);
  },
  async serialize(id, format) {
    const s = need(id);
    const ed = useGridView.getState().editing;
    if (ed && ed.id === id) commitEdit();
    if (format === 'xlsx') return writeXlsx(s.book);
    if (format === 'csv' || format === 'tsv') {
      if (s.book.sheets.length > 1) toast('info', `Only “${s.book.sheets[s.book.active].name}” was saved`, `${format.toUpperCase()} files hold one sheet and no formatting. Save as .xlsx to keep everything.`);
      return encoder.encode(rowsToCsv(sheetRows(s.book, s.book.active), format === 'tsv' ? '\t' : ','));
    }
    throw new Error(`Grid cannot write .${format} files`);
  },
  snapshot(id) {
    return { format: 'tessera-grid', data: encoder.encode(JSON.stringify(need(id).book.bookSnapshot())) };
  },
  dispose(id) {
    disposeSession(id);
    const v = useGridView.getState();
    if (v.editing?.id === id) v.set({ editing: null });
    if (v.clip?.id === id) v.set({ clip: null });
  },
  focus() {
    setTimeout(() => (document.querySelector('.grid-ime') as HTMLElement | null)?.focus({ preventScroll: true }), 0);
  },
};
