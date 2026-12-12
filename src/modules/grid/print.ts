import type { Book } from './engine';
import { type Border, type CellStyle, colName, inRange } from './model';
import { FONT_STACK } from './render';

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function borderCss(b: Border | undefined): string | null {
  if (!b) return null;
  const w = b.style === 'medium' ? 2 : b.style === 'thick' ? 3 : b.style === 'double' ? 3 : 1;
  const st = b.style === 'dashed' ? 'dashed' : b.style === 'dotted' ? 'dotted' : b.style === 'double' ? 'double' : 'solid';
  return `${w}px ${st} ${b.color || '#000'}`;
}

function cellCss(st: CellStyle | undefined, align: string, grid: boolean): string {
  const out: string[] = [];
  if (st?.bold) out.push('font-weight:bold');
  if (st?.italic) out.push('font-style:italic');
  const deco = [st?.underline ? 'underline' : '', st?.strike ? 'line-through' : ''].filter(Boolean).join(' ');
  if (deco) out.push(`text-decoration:${deco}`);
  if (st?.font) out.push(`font-family:'${st.font.replace(/'/g, '')}',${FONT_STACK}`);
  if (st?.size) out.push(`font-size:${st.size}pt`);
  if (st?.color) out.push(`color:${st.color}`);
  if (st?.fill) out.push(`background:${st.fill}`);
  out.push(`text-align:${align}`);
  out.push(`vertical-align:${st?.v === 'top' ? 'top' : st?.v === 'middle' ? 'middle' : 'bottom'}`);
  out.push(st?.wrap ? 'white-space:pre-wrap' : 'white-space:pre');
  const def = grid ? '1px solid #c8c8c8' : null;
  const t = borderCss(st?.bt) ?? def;
  const r = borderCss(st?.br) ?? def;
  const b = borderCss(st?.bb) ?? def;
  const l = borderCss(st?.bl) ?? def;
  if (t) out.push(`border-top:${t}`);
  if (r) out.push(`border-right:${r}`);
  if (b) out.push(`border-bottom:${b}`);
  if (l) out.push(`border-left:${l}`);
  return out.join(';');
}

/** Printable HTML table of the used area of a sheet, with formatting, merges and the page setup's options. */
export function sheetToPrintHtml(book: Book, s: number): string {
  const meta = book.sheets[s];
  const u = book.used(s);
  if (u.rows < 0 || u.cols < 0) return '<p class="grid-print-empty">This sheet is empty.</p>';
  const rows = Math.min(u.rows, 20_000);
  const cols = Math.min(u.cols, 500);
  const grid = meta.page.printGrid;
  const heads = meta.page.printHeadings;
  const filtered = book.filteredRows(s);
  const visCols = Array.from({ length: cols + 1 }, (_, c) => c).filter((c) => !meta.hiddenCols.has(c) && (meta.colWidths.get(c) ?? 1) > 0);
  let h = '<table class="grid-print-table"><colgroup>';
  if (heads) h += '<col style="width:36px">';
  for (const c of visCols) h += `<col style="width:${meta.colWidths.get(c) ?? 72}px">`;
  h += '</colgroup>';
  if (heads) {
    h += '<tr><th></th>';
    for (const c of visCols) h += `<th>${colName(c)}</th>`;
    h += '</tr>';
  }
  for (let r = 0; r <= rows; r++) {
    if (meta.hiddenRows.has(r) || filtered.has(r) || meta.rowHeights.get(r) === 0) continue;
    h += `<tr style="height:${meta.rowHeights.get(r) ?? 22}px">`;
    if (heads) h += `<th>${r + 1}</th>`;
    for (const c of visCols) {
      const m = meta.merges.find((mm) => inRange(mm, r, c));
      if (m && (m.r1 !== r || m.c1 !== c)) continue;
      const st = meta.styles.get(`${r},${c}`);
      const v = book.view(s, r, c);
      const span = m
        ? ` rowspan="${m.r2 - m.r1 + 1 - [...Array(m.r2 - m.r1 + 1)].filter((_, i) => meta.hiddenRows.has(m.r1 + i) || filtered.has(m.r1 + i)).length}" colspan="${visCols.filter((cc) => cc >= m.c1 && cc <= m.c2).length}"`
        : '';
      const color = v.color ? `;color:${v.color}` : '';
      h += `<td${span} style="${cellCss(st, v.align, grid)}${color}">${esc(v.text)}</td>`;
    }
    h += '</tr>';
  }
  return h + '</table>';
}

const PAPER = { letter: '8.5in 11in', a4: '210mm 297mm', legal: '8.5in 14in' };

export function sheetPageCss(book: Book, s: number): string {
  const p = book.sheets[s].page;
  const [w, hgt] = PAPER[p.paper].split(' ');
  const size = p.orientation === 'landscape' ? `${hgt} ${w}` : `${w} ${hgt}`;
  const m = p.margins === 'narrow' ? '0.25in' : p.margins === 'wide' ? '1in' : '0.75in 0.7in';
  return `@page { size: ${size}; margin: ${m}; @bottom-center { content: "Page " counter(page) " of " counter(pages); font: 9pt sans-serif; } }`;
}
