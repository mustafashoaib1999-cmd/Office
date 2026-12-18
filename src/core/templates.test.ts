// Blank files for "right-click → New" in Windows Explorer and Linux file managers
// (src-tauri/templates/, installed with the app). They are made by the app's own writers, and
// this test checks the shipped copies still open in the app.
// Regenerate: TESSERA_WRITE_TEMPLATES=1 npx vitest run src/core/templates.test.ts
import { describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeDocx } from '../modules/docs/docx/write';
import { readDocx } from '../modules/docs/docx/read';
import { DEFAULT_PAGE } from '../modules/docs/pageSetup';
import { Book } from '../modules/grid/engine';
import { readXlsx, writeXlsx } from '../modules/grid/xlsx';

const dir = join(__dirname, '../../src-tauri/templates');
const DOCX = join(dir, 'New Document.docx');
const XLSX = join(dir, 'New Spreadsheet.xlsx');

describe('right-click New templates', () => {
  it('can be regenerated from the app writers', async () => {
    if (!process.env.TESSERA_WRITE_TEMPLATES) return;
    writeFileSync(DOCX, await writeDocx({ type: 'doc', content: [{ type: 'paragraph' }] }, DEFAULT_PAGE, 'Document'));
    writeFileSync(XLSX, await writeXlsx(new Book()));
  });

  it('blank document opens as an empty, editable document', async () => {
    const r = await readDocx(new Uint8Array(readFileSync(DOCX)));
    const text = JSON.stringify(r.doc);
    expect(r.doc.type).toBe('doc');
    expect(text).not.toMatch(/"text":"[^"]/);
  });

  it('blank spreadsheet opens with one empty sheet', async () => {
    const r = await readXlsx(new Uint8Array(readFileSync(XLSX)));
    const b = new Book(r.snapshot);
    expect(b.sheets.length).toBe(1);
    expect(b.raw(0, 0, 0)).toBeFalsy();
  });
});
