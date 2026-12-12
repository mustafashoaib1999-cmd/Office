import { describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Book } from './engine';
import { readXlsx, writeXlsx } from './xlsx';
import { csvToRaws, parseCsv, rowsToCsv, detectDelimiter } from './csv';

const fixture = () => new Uint8Array(readFileSync(join(__dirname, '__fixtures__/budget.xlsx')));

describe('XLSX', () => {
  it('reads an openpyxl workbook: values, formulas, styles, layout', async () => {
    const { snapshot } = await readXlsx(fixture());
    const b = new Book(snapshot);
    expect(b.sheets.map((s) => s.name)).toEqual(['Budget', 'Summary']);
    expect(b.raw(0, 1, 3)).toBe('=B2*C2');
    expect(b.value(0, 3, 3)).toBe(26);
    expect(b.value(1, 0, 1)).toBe(52);
    expect(b.view(0, 1, 2).text).toBe('$4.50');
    expect(b.view(0, 1, 4).text).toBe('2024-03-05');
    expect(b.view(1, 1, 0).text).toBe('00123');
    expect(b.style(0, 0, 0)).toMatchObject({ bold: true, color: '#FFFFFF', fill: '#4472C4', h: 'center' });
    expect(b.style(0, 3, 0)?.bt).toEqual({ style: 'medium', color: '#000000' });
    expect(b.sheets[0].colWidths.get(0)).toBe(145);
    expect(b.sheets[0].rowHeights.get(0)).toBe(32);
    expect(b.sheets[0].merges).toEqual([{ r1: 5, c1: 0, r2: 5, c2: 2 }]);
    expect(b.sheets[0].freeze).toEqual({ rows: 1, cols: 0 });
    expect(b.sheets[0].filter?.range).toEqual({ r1: 0, c1: 0, r2: 2, c2: 4 });
  });

  it('round-trips through our writer', async () => {
    const b = new Book((await readXlsx(fixture())).snapshot);
    b.setStyle(0, { r1: 1, c1: 0, r2: 1, c2: 0 }, { italic: true, wrap: true, v: 'top' });
    const bytes = await writeXlsx(b);
    if (process.env.TESSERA_EXPORT_DIR) writeFileSync(`${process.env.TESSERA_EXPORT_DIR}/roundtrip.xlsx`, bytes);
    const c = new Book((await readXlsx(bytes)).snapshot);
    expect(c.raw(0, 3, 3)).toBe('=SUM(D2:D3)');
    expect(c.value(1, 0, 1)).toBe(52);
    expect(c.style(0, 1, 0)).toMatchObject({ italic: true, wrap: true, v: 'top' });
    expect(c.view(0, 1, 2).text).toBe('$4.50');
    expect(c.sheets[0].merges).toEqual(b.sheets[0].merges);
    expect(c.sheets[0].freeze).toEqual({ rows: 1, cols: 0 });
    expect(c.sheets[0].colWidths.get(0)).toBe(145);
  });

  it('rejects non-xlsx data clearly', async () => {
    await expect(readXlsx(new TextEncoder().encode('not a zip'))).rejects.toThrow(/not a valid Excel workbook/);
  });
});

describe('CSV', () => {
  it('parses quotes, embedded delimiters and newlines', () => {
    expect(parseCsv('a,"b,c","d ""q"""\r\n1,"x\ny",3')).toEqual([['a', 'b,c', 'd "q"'], ['1', 'x\ny', '3']]);
    expect(detectDelimiter('a;b;c\n1;2;3')).toBe(';');
    expect(detectDelimiter('a\tb\n1\t2')).toBe('\t');
  });
  it('infers types but keeps leading zeros and neutralises formulas', () => {
    const { data, formats } = csvToRaws('id,amount,when,flag,f\n007,"1,200.50",2024-01-02,TRUE,=1+1\n');
    expect(data[1]).toEqual(["'007", 1200.5, 45293, true, "'=1+1"]);
    expect(formats.get('1,1')).toBe('#,##0.00');
  });
  it('writes safe CSV', () => {
    expect(rowsToCsv([['a', 'b,c', '=cmd', 'x"y']])).toBe('a,"b,c",\'=cmd,"x""y"\r\n');
  });
});
