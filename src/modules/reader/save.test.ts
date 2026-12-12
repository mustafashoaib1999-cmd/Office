// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { PDFDocument, StandardFonts, PDFName, PDFArray, PDFDict } from '@cantoo/pdf-lib';
import { buildPdf } from './save';
import { initialState, rotatePages, deletePages, movePages, insertFile, mergeLineRects, type ReaderState } from './model';

async function makePdf(labels: string[]) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.setTitle('Fixture');
  for (const l of labels) doc.addPage([300, 400]).drawText(l, { x: 40, y: 340, size: 24, font });
  return doc.save();
}

async function pageTexts(bytes: Uint8Array) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const out: { text: string; rotate: number; annots: string[] }[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const p = await pdf.getPage(i);
    const tc = await p.getTextContent();
    const an = await p.getAnnotations();
    out.push({ text: tc.items.map((x) => ('str' in x ? x.str : '')).join(''), rotate: p.rotate, annots: an.map((a) => a.subtype) });
  }
  return out;
}

describe('reader page model', () => {
  it('rotates, deletes, moves and inserts pages', () => {
    let s = initialState(3);
    s = rotatePages(s, ['p1'], 90);
    s = rotatePages(s, ['p1'], -180);
    expect(s.pages[1].rotate).toBe(270);
    s = movePages(s, ['p2'], 0);
    expect(s.pages.map((p) => p.id)).toEqual(['p2', 'p0', 'p1']);
    s = deletePages(s, ['p0']);
    expect(s.pages.length).toBe(2);
    expect(() => deletePages(s, ['p2', 'p1'])).toThrow();
    s = insertFile(s, 1, 2, 1);
    expect(s.pages.map((p) => p.file)).toEqual([0, 1, 1, 0]);
  });
  it('merges selection rectangles per line', () => {
    expect(mergeLineRects([[10, 100, 50, 112], [50, 100, 90, 112], [10, 80, 60, 92]])).toEqual([[10, 100, 90, 112], [10, 80, 60, 92]]);
  });
});

describe('buildPdf', () => {
  it('returns the original bytes when nothing changed', async () => {
    const a = await makePdf(['One', 'Two']);
    expect(await buildPdf([a], initialState(2), 2)).toBe(a);
  });

  it('applies order, rotation, deletion, inserted pages and annotations', async () => {
    const a = await makePdf(['One', 'Two', 'Three']);
    const b = await makePdf(['Extra']);
    let s: ReaderState = initialState(3);
    s = deletePages(s, ['p1']);
    s = movePages(s, ['p2'], 0);
    s = rotatePages(s, ['p0'], 90);
    s = insertFile(s, 1, 1, 2);
    s.annots.push(
      { id: 'h1', page: 'p2', kind: 'highlight', color: '#ffeb3b', rects: [[38, 335, 120, 362]] },
      { id: 'n1', page: 'p0', kind: 'note', color: '#ffd54f', at: [200, 380], text: 'Check this — ünïcode' },
      { id: 'i1', page: s.pages[2].id, kind: 'ink', color: '#d32f2f', width: 2, paths: [[[10, 10], [50, 60], [90, 20]]] },
    );
    const out = await buildPdf([a, b], s, 3);
    const pages = await pageTexts(out);
    expect(pages.map((p) => p.text)).toEqual(['Three', 'One', 'Extra']);
    expect(pages.map((p) => p.rotate)).toEqual([0, 90, 0]);
    expect(pages[0].annots).toEqual(['Highlight']);
    expect(pages[1].annots).toEqual(['Text']);
    expect(pages[2].annots).toEqual(['Ink']);
    const re = await PDFDocument.load(out);
    expect(re.getTitle()).toBe('Fixture');
    const annots = re.getPage(1).node.lookup(PDFName.of('Annots'), PDFArray);
    const note = annots.lookup(0, PDFDict);
    expect(note.get(PDFName.of('Contents'))!.toString()).toMatch(/^</); // stored as UTF-16 hex string
  });
});
