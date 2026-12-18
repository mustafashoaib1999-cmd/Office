import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { extractAnnots, writeAnnots, mergeLineRects, quadsToRects, rectsToQuads, type Annot } from './annotations';

async function blankPdf(pages = 2): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([612, 792]);
  return doc.save();
}

describe('PDF annotations', () => {
  it('writes highlights and notes into the PDF and reads them back', async () => {
    const src = await blankPdf();
    const annots: Annot[] = [
      { id: 'a', kind: 'highlight', page: 0, color: '#ffe34d', text: 'check this', rects: [[72, 700, 300, 714], [72, 684, 200, 698]], modified: 0 },
      { id: 'b', kind: 'note', page: 1, color: '#7cc4ff', text: 'Ask the teacher — سوال', x: 100, y: 500, modified: 0 },
    ];
    const out = await writeAnnots(src, annots);
    const back = await extractAnnots(out);
    expect(back.editable).toBe(true);
    expect(back.annots).toHaveLength(2);
    const h = back.annots.find((a) => a.kind === 'highlight')!;
    expect(h.page).toBe(0);
    expect(h.color).toBe('#ffe34d');
    expect(h.text).toBe('check this');
    expect(h.rects).toEqual([[72, 700, 300, 714], [72, 684, 200, 698]]);
    const n = back.annots.find((a) => a.kind === 'note')!;
    expect(n.page).toBe(1);
    expect(n.text).toBe('Ask the teacher — سوال');
    expect([n.x, n.y]).toEqual([100, 500]);
    // The display copy has them removed (the viewer draws them itself).
    const shown = await extractAnnots(back.display);
    expect(shown.annots).toHaveLength(0);
  });

  it('saving again replaces the old annotations instead of adding copies', async () => {
    const once = await writeAnnots(await blankPdf(1), [{ id: 'a', kind: 'highlight', page: 0, color: '#7ee081', text: '', rects: [[10, 10, 50, 20]], modified: 0 }]);
    const twice = await writeAnnots(once, [{ id: 'a', kind: 'highlight', page: 0, color: '#ff8fc7', text: '', rects: [[10, 10, 50, 20]], modified: 0 }]);
    const back = await extractAnnots(twice);
    expect(back.annots).toHaveLength(1);
    expect(back.annots[0].color).toBe('#ff8fc7');
    const removed = await writeAnnots(twice, []);
    expect((await extractAnnots(removed)).annots).toHaveLength(0);
  });

  it('keeps other annotations such as links', async () => {
    const doc = await PDFDocument.create();
    const p = doc.addPage([200, 200]);
    const link = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 10, 10] }));
    p.node.addAnnot(link);
    const out = await writeAnnots(await doc.save(), [{ id: 'n', kind: 'note', page: 0, color: '#ffd84d', text: 'x', x: 20, y: 100, modified: 0 }]);
    const again = await PDFDocument.load(out);
    expect(again.getPages()[0].node.Annots()?.size()).toBe(2);
  });

  it('merges selection rectangles into one per line', () => {
    const merged = mergeLineRects([[10, 100, 40, 112], [40, 100, 80, 112], [10, 114, 60, 126], [0, 0, 0.2, 0.2]]);
    expect(merged).toEqual([[10, 100, 80, 112], [10, 114, 60, 126]]);
  });

  it('converts between quad points and rectangles', () => {
    const rects = [[1, 2, 3, 4], [5, 6, 7, 8]];
    expect(quadsToRects(rectsToQuads(rects))).toEqual(rects);
  });
});
