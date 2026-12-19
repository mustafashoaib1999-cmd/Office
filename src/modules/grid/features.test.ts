import { describe, it, expect } from 'vitest';
import { Book } from './engine';
import { Axis } from './layout';
import { formulaRefs } from './render';
import { toggleAbsolute, quoteSheet } from './GridView';
import { sheetToPrintHtml, sheetPageCss } from './print';
import { gridAdapter } from './adapter';
import { getSession } from './session';
import { dataEdge } from './actions';

function table(b: Book) {
  const rows = [
    ['Name', 'Team', 'Score'],
    ['Ann', 'Red', 5],
    ['Bob', 'Blue', 7],
    ['Cy', 'Red', 3],
    ['Ann', 'Red', 5],
  ];
  b.setRaws(0, 0, 0, rows);
}

describe('grid features', () => {
  it('finds the current region around a cell', () => {
    const b = new Book();
    table(b);
    expect(b.currentRegion(0, 2, 1)).toEqual({ r1: 0, c1: 0, r2: 4, c2: 2 });
  });

  it('filters rows by value and undoes', () => {
    const b = new Book();
    table(b);
    b.setFilter(0, { r1: 0, c1: 0, r2: 4, c2: 2 });
    expect(b.filterValues(0, 1)).toEqual(['Blue', 'Red']);
    b.setFilterHidden(0, 1, ['Red']);
    expect([...b.filteredRows(0)].sort()).toEqual([1, 3, 4]);
    b.undo();
    expect(b.filteredRows(0).size).toBe(0);
  });

  it('finds and replaces, including inside formulas', () => {
    const b = new Book();
    table(b);
    b.setInput(0, { r1: 5, c1: 2, r2: 5, c2: 2 }, '=SUM(C2:C5)');
    expect(b.find(0, 'ann').length).toBe(2);
    expect(b.find(0, 'ann', { matchCase: true }).length).toBe(0);
    expect(b.find(0, 'Ann', { wholeCell: true }).length).toBe(2);
    expect(b.find(0, 'C5').length).toBe(1);
    expect(b.find(0, '20', { inFormulas: false })).toEqual([{ r: 5, c: 2 }]);
    const n = b.replace(0, b.find(0, 'Red'), 'Red', 'Green');
    expect(n).toBe(3);
    expect(b.value(0, 1, 1)).toBe('Green');
    b.replace(0, b.find(0, 'C5'), 'C5', 'C4');
    expect(b.value(0, 5, 2)).toBe(15);
  });

  it('removes duplicate rows', () => {
    const b = new Book();
    table(b);
    expect(b.removeDuplicates(0, { r1: 0, c1: 0, r2: 4, c2: 2 }, true)).toBe(1);
    expect(b.isEmpty(0, 4, 0)).toBe(true);
    expect(b.value(0, 3, 0)).toBe('Cy');
  });

  it('page setup is undoable and survives snapshots', () => {
    const b = new Book();
    b.setPage(0, { orientation: 'landscape', paper: 'a4' });
    const c = new Book(JSON.parse(JSON.stringify(b.bookSnapshot())));
    expect(c.sheets[0].page.orientation).toBe('landscape');
    expect(sheetPageCss(c, 0)).toContain('297mm 210mm');
    b.undo();
    expect(b.sheets[0].page.orientation).toBe('portrait');
  });
});

describe('layout axis', () => {
  it('maps positions with custom and hidden sizes', () => {
    const a = new Axis(20, new Map([[2, 50]]), [4], 1000);
    expect(a.pos(0)).toBe(0);
    expect(a.pos(3)).toBe(90);
    expect(a.pos(5)).toBe(110); // index 4 hidden
    expect(a.at(95)).toBe(3);
    expect(a.at(110)).toBe(5);
    expect(a.step(3, 1)).toBe(5);
    expect(a.step(5, -1)).toBe(3);
  });
});

describe('formula helpers', () => {
  it('finds references to colour while typing', () => {
    const refs = formulaRefs('=SUM(A1:B3)+$C$4*"D5"');
    expect(refs.map((r) => r.range)).toEqual([
      { r1: 0, c1: 0, r2: 2, c2: 1 },
      { r1: 3, c1: 2, r2: 3, c2: 2 },
    ]);
  });
  it('F4 cycles absolute references', () => {
    let t = toggleAbsolute('=A1+B2', 2)!;
    expect(t.text).toBe('=$A$1+B2');
    t = toggleAbsolute(t.text, 2)!;
    expect(t.text).toBe('=A$1+B2');
    t = toggleAbsolute(t.text, 2)!;
    expect(t.text).toBe('=$A1+B2');
    t = toggleAbsolute(t.text, 2)!;
    expect(t.text).toBe('=A1+B2');
  });
  it('quotes sheet names when needed', () => {
    expect(quoteSheet('Sheet1')).toBe('Sheet1');
    expect(quoteSheet('My data')).toBe("'My data'");
    expect(quoteSheet('AB12')).toBe("'AB12'");
  });
  it('Ctrl+arrow jumps to data edges', () => {
    const b = new Book();
    table(b);
    expect(dataEdge(b, 0, 0, 0, 1, 0)).toEqual({ r: 4, c: 0 });
    expect(dataEdge(b, 0, 4, 0, 1, 0).r).toBe(1_048_575);
    expect(dataEdge(b, 0, 0, 0, 0, 1)).toEqual({ r: 0, c: 2 });
  });
});

describe('grid adapter and print', () => {
  it('round-trips CSV and TSV through the adapter', async () => {
    await gridAdapter.load('csv1', new TextEncoder().encode('a,b\n1,"x, y"\n007,2024-01-02\n'), 'csv');
    const s = getSession('csv1')!;
    expect(s.book.value(0, 1, 0)).toBe(1);
    expect(s.book.value(0, 2, 0)).toBe('007');
    const out = new TextDecoder().decode(await gridAdapter.serialize('csv1', 'tsv'));
    expect(out.split('\r\n')[1]).toBe('1\tx, y');
    const snap = await gridAdapter.snapshot('csv1');
    gridAdapter.dispose('csv1');
    await gridAdapter.load('csv2', snap.data, snap.format);
    expect(getSession('csv2')!.book.value(0, 1, 1)).toBe('x, y');
    gridAdapter.dispose('csv2');
  });

  it('prints formatted cells, merges and hidden rows correctly', () => {
    const b = new Book();
    table(b);
    b.setStyle(0, { r1: 0, c1: 0, r2: 0, c2: 2 }, { bold: true, fill: '#FFFF00' });
    b.merge(0, { r1: 0, c1: 0, r2: 0, c2: 1 });
    b.setHidden(0, 'row', [2], true);
    const html = sheetToPrintHtml(b, 0);
    expect(html).toContain('colspan="2"');
    expect(html).toContain('font-weight:bold');
    expect(html).not.toContain('Bob');
    expect(sheetToPrintHtml(new Book(), 0)).toContain('empty');
  });
});
