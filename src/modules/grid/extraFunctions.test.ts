import { describe, expect, it } from 'vitest';
import { Book } from './engine';

function calc(rows: (string | number)[][]) {
  const b = new Book();
  b.hf.setCellContents({ sheet: b.sid(0), row: 0, col: 0 }, rows);
  return (r: number, c: number) => {
    const v = b.hf.getCellValue({ sheet: b.sid(0), row: r, col: c });
    return typeof v === 'object' && v && 'value' in v ? (v as { value: string }).value : v;
  };
}

describe('extra Excel functions', () => {
  it('accepts bare TRUE and FALSE', () => {
    const v = calc([[1, 'a'], [2, 'b'], ['=VLOOKUP(2,A1:B2,2,FALSE)', '=IF(TRUE,"y","n")'], ['=AND(TRUE,FALSE)', '=TRUE']]);
    expect([v(2, 0), v(2, 1), v(3, 0), v(3, 1)]).toEqual(['b', 'y', false, true]);
  });
  it('CONCAT joins values and ranges', () => {
    const v = calc([['a', 'b', '=CONCAT(A1:B1,"-",1)']]);
    expect(v(0, 2)).toBe('ab-1');
  });
  it('AVERAGEIFS averages with several criteria, skipping text', () => {
    const v = calc([
      [10, 'x', 1],
      [20, 'x', 2],
      ['n/a', 'x', 2],
      [40, 'y', 2],
      ['=AVERAGEIFS(A1:A4,B1:B4,"x",C1:C4,">1")', '=AVERAGEIFS(A1:A4,B1:B4,"z")', '=AVERAGEIFS(A1:A4,B1:B4,"x")'],
    ]);
    expect(v(4, 0)).toBe(20);
    expect(v(4, 1)).toBe('#DIV/0!');
    expect(v(4, 2)).toBe(15);
  });
  it('RANK and MODE', () => {
    const v = calc([[5], [9], [5], [1], ['=RANK(5,A1:A4)', '=RANK(9,A1:A4,1)', '=MODE(A1:A4)', '=RANK(7,A1:A4)']]);
    expect([v(4, 0), v(4, 1), v(4, 2), v(4, 3)]).toEqual([2, 4, 5, '#N/A']);
  });
});

describe('formula result formats', () => {
  it('follow the first referenced date, currency or percent cell', () => {
    const b = new Book();
    const at = { r1: 0, c1: 0, r2: 0, c2: 0 };
    const cell = (r: number, c: number) => ({ r1: r, c1: c, r2: r, c2: c });
    b.setInput(0, at, '12/25/2026');
    b.setInput(0, cell(0, 1), '=A1+1');
    b.setInput(0, cell(1, 0), '$1,234.50');
    b.setInput(0, cell(1, 1), '=A2*2');
    b.setInput(0, cell(2, 0), '1/1/2026');
    b.setInput(0, cell(2, 1), '=A1-A3');
    b.setInput(0, cell(3, 1), '=SUM(A2,5)');
    b.setInput(0, cell(4, 1), '=YEAR(A1)');
    b.setInput(0, cell(5, 1), '=5+A1');
    expect(b.view(0, 0, 1).text).toBe('12/26/2026');
    expect(b.view(0, 1, 1).text.replace(/\s/g, '')).toBe('$2,469.00');
    expect(b.view(0, 2, 1).text).toBe('358');
    expect(b.view(0, 3, 1).text.replace(/\s/g, '')).toBe('$1,239.50');
    expect(b.view(0, 4, 1).text).toBe('2026');
    expect(b.view(0, 5, 1).text).not.toContain('/');
  });
});
