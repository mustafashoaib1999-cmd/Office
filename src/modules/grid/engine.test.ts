import { describe, expect, it } from 'vitest';
import { Book, parseInput, shiftFormula } from './engine';

const R = (r1: number, c1: number, r2 = r1, c2 = c1) => ({ r1, c1, r2, c2 });

describe('parseInput', () => {
  it('infers numbers and formats', () => {
    expect(parseInput('42')).toEqual({ raw: 42, fmt: undefined });
    expect(parseInput('1,234.50')).toEqual({ raw: 1234.5, fmt: '#,##0.00' });
    expect(parseInput('15%')).toEqual({ raw: 0.15, fmt: '0%' });
    expect(parseInput('$9.99')).toEqual({ raw: 9.99, fmt: '"$"#,##0.00' });
    expect(parseInput('-$5')).toEqual({ raw: -5, fmt: '"$"#,##0' });
    expect(parseInput('TRUE').raw).toBe(true);
    expect(parseInput('=A1+1').raw).toBe('=A1+1');
    expect(parseInput('hello').raw).toBe('hello');
    expect(parseInput('007', '@').raw).toBe("'007");
  });
  it('recognises dates and times', () => {
    expect(parseInput('2024-03-05')).toMatchObject({ raw: 45356, fmt: 'yyyy-mm-dd' });
    expect(parseInput('3/5/2024')).toMatchObject({ raw: 45356, fmt: 'm/d/yyyy' });
    expect(parseInput('5-Mar-2024').raw).toBe(45356);
    expect(parseInput('14:30')).toMatchObject({ raw: 14.5 / 24, fmt: 'h:mm' });
    expect(parseInput('2:30 PM').raw).toBeCloseTo(14.5 / 24);
  });
});

describe('Book', () => {
  it('computes formulas and displays formatted values', () => {
    const b = new Book();
    b.setInput(0, R(0, 0), '10');
    b.setInput(0, R(1, 0), '20%');
    b.setInput(0, R(2, 0), '=A1*A2');
    expect(b.value(0, 2, 0)).toBe(2);
    expect(b.view(0, 1, 0).text).toBe('20%');
    expect(b.view(0, 2, 0).align).toBe('right');
    b.setInput(0, R(3, 0), '=1/0');
    expect(b.view(0, 3, 0)).toMatchObject({ text: '#DIV/0!', isError: true });
    b.setInput(0, R(4, 0), '00123');
    expect(b.value(0, 4, 0)).toBe(123);
    b.setInput(0, R(5, 0), "'00123");
    expect(b.view(0, 5, 0).text).toBe('00123');
  });

  it('undoes and redoes edits and styles', () => {
    const b = new Book();
    b.setInput(0, R(0, 0), 'x');
    b.setStyle(0, R(0, 0), { bold: true });
    expect(b.style(0, 0, 0)?.bold).toBe(true);
    b.undo();
    expect(b.style(0, 0, 0)).toBeUndefined();
    b.undo();
    expect(b.raw(0, 0, 0)).toBeNull();
    b.redo();
    expect(b.raw(0, 0, 0)).toBe('x');
  });

  it('inserting rows shifts references, styles and merges', () => {
    const b = new Book();
    b.setInput(0, R(0, 0), '5');
    b.setInput(0, R(1, 0), '=A1*2');
    b.setStyle(0, R(1, 0), { italic: true });
    b.merge(0, R(1, 1, 1, 2));
    b.insertRows(0, 0, 2);
    expect(b.raw(0, 3, 0)).toBe('=A3*2');
    expect(b.value(0, 3, 0)).toBe(10);
    expect(b.style(0, 3, 0)?.italic).toBe(true);
    expect(b.sheets[0].merges).toEqual([R(3, 1, 3, 2)]);
    b.deleteRows(0, 0, 2);
    expect(b.raw(0, 1, 0)).toBe('=A1*2');
    b.undo();
    expect(b.raw(0, 3, 0)).toBe('=A3*2');
  });

  it('sorts rows with header, blanks last, keeping formats', () => {
    const b = new Book();
    const rows = [['Name', 'Score'], ['bo', '7'], ['al', '9'], ['cy', ''], ['di', '1']];
    rows.forEach((r, i) => r.forEach((v, j) => b.setInput(0, R(i, j), v)));
    b.setStyle(0, R(2, 0), { bold: true });
    b.sort(0, R(0, 0, 4, 1), 1, false, true);
    expect([1, 2, 3, 4].map((r) => b.raw(0, r, 0))).toEqual(['al', 'bo', 'di', 'cy']);
    expect(b.style(0, 1, 0)?.bold).toBe(true);
  });

  it('fills series and copies formulas relatively', () => {
    const b = new Book();
    b.setInput(0, R(0, 0), '1');
    b.setInput(0, R(1, 0), '3');
    b.fill(0, R(0, 0, 1, 0), R(0, 0, 4, 0));
    expect([2, 3, 4].map((r) => b.value(0, r, 0))).toEqual([5, 7, 9]);
    b.setInput(0, R(0, 1), '=A1*10');
    b.fill(0, R(0, 1), R(0, 1, 2, 1));
    expect(b.raw(0, 2, 1)).toBe('=A3*10');
    expect(b.value(0, 2, 1)).toBe(50);
    b.setInput(0, R(0, 2), 'Item 1');
    b.fill(0, R(0, 2), R(0, 2, 2, 2));
    expect(b.raw(0, 2, 2)).toBe('Item 3');
  });

  it('manages sheets with cross-sheet formulas and validation', () => {
    const b = new Book();
    b.addSheet();
    expect(b.sheets.map((s) => s.name)).toEqual(['Sheet1', 'Sheet2']);
    b.setInput(1, R(0, 0), '=Sheet1!A1+1');
    b.setInput(0, R(0, 0), '41');
    expect(b.value(1, 0, 0)).toBe(42);
    expect(() => b.renameSheet(1, 'Sheet1')).toThrow(/already used/);
    b.renameSheet(0, 'Data');
    expect(b.raw(1, 0, 0)).toBe('=Data!A1+1');
    const snap = b.bookSnapshot();
    const c = new Book(JSON.parse(JSON.stringify(snap)));
    expect(c.value(1, 0, 0)).toBe(42);
    b.undo();
    expect(b.sheets[0].name).toBe('Sheet1');
  });

  it('shiftFormula skips anchors, strings and sheet names', () => {
    expect(shiftFormula('=A1+$B$2+C$3+"A1"', 2, 1)).toBe('=B3+$B$2+D$3+"A1"');
    expect(shiftFormula("='My Sheet'!A1+SUM(A1:B2)", 1, 0)).toBe("='My Sheet'!A2+SUM(A2:B3)");
  });
});
