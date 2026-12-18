import { describe, expect, it } from 'vitest';
import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFString } from 'pdf-lib';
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

  it('edits annotations made by other PDF tools without losing their details', async () => {
    const doc = await PDFDocument.create();
    const p = doc.addPage([400, 400]);
    const ctx = doc.context;
    const T = (s: string) => PDFHexString.fromText(s);
    const under = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Underline', Rect: [10, 10, 100, 24], QuadPoints: [10, 24, 100, 24, 10, 10, 100, 10], C: [1, 0, 0], T: T('Ayesha'), Contents: T('typo'), CreationDate: PDFString.of('D:20240102030405Z'), NM: PDFString.of('acro-1') }));
    const popup = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Popup', Rect: [200, 200, 300, 300], Parent: under }));
    ctx.lookup(under, PDFDict).set(PDFName.of('Popup'), popup);
    const reply = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Text', Rect: [10, 10, 30, 30], IRT: under, T: T('Bilal'), Contents: T('fixed'), State: T('Accepted'), StateModel: T('Review') }));
    const square = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Square', Rect: [50, 50, 150, 150], C: [0, 0, 1], T: T('Ayesha') }));
    const sqPopup = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Popup', Rect: [0, 0, 1, 1], Parent: square }));
    const ink = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Ink', Rect: [200, 50, 250, 90], InkList: [[200, 50, 250, 90]], Contents: T('old') }));
    const link = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 380, 20, 400] }));
    for (const r of [under, popup, reply, square, sqPopup, ink, link]) p.node.addAnnot(r);
    const src = await doc.save();

    const ex = await extractAnnots(src);
    expect(ex.editable).toBe(true);
    const u = ex.annots.find((a) => a.style === 'Underline')!;
    expect(u).toMatchObject({ kind: 'highlight', color: '#ff0000', text: 'typo', author: 'Ayesha', nm: 'acro-1', created: 'D:20240102030405Z' });
    const r = ex.annots.find((a) => a.kind === 'note')!;
    expect(r).toMatchObject({ replyTo: u.id, author: 'Bilal', state: 'Accepted', stateModel: 'Review' });
    const sq = ex.annots.find((a) => a.subtype === 'Square')!;
    expect(sq).toMatchObject({ kind: 'other', rect: [50, 50, 150, 150], ref: { num: square.objectNumber, gen: 0 } });
    expect(ex.annots.find((a) => a.subtype === 'Ink')?.text).toBe('old');
    expect(ex.annots).toHaveLength(4); // the link and pop-ups are not listed
    // Shapes stay in the display copy (pdf.js draws them); the underline, its pop-up and the reply don't.
    const shown = await PDFDocument.load(ex.display);
    expect(shown.getPages()[0].node.Annots()?.size()).toBe(4);

    // Re-colour the underline, delete the rectangle, change the drawing's comment.
    const edited = ex.annots
      .filter((a) => a !== sq)
      .map((a) => (a === u ? { ...a, color: '#7cc4ff' } : a.subtype === 'Ink' ? { ...a, text: 'new' } : a));
    const out = await writeAnnots(src, edited);
    const back = await extractAnnots(out);
    expect(back.annots).toHaveLength(3);
    const u2 = back.annots.find((a) => a.style === 'Underline')!;
    expect(u2).toMatchObject({ color: '#7cc4ff', author: 'Ayesha', nm: 'acro-1', created: 'D:20240102030405Z', text: 'typo' });
    expect(back.annots.find((a) => a.kind === 'note')?.replyTo).toBe(u2.id);
    expect(back.annots.find((a) => a.subtype === 'Ink')?.text).toBe('new');
    expect(back.annots.some((a) => a.subtype === 'Square')).toBe(false);
    const saved = await PDFDocument.load(out);
    const kinds = [];
    const arr = saved.getPages()[0].node.Annots()!;
    for (let i = 0; i < arr.size(); i++) kinds.push(String(saved.context.lookup(arr.get(i), PDFDict).get(PDFName.of('Subtype'))));
    // The rectangle's pop-up went with it; the link is untouched.
    expect(kinds.sort()).toEqual(['/Ink', '/Link', '/Text', '/Underline']);
    // Saving again doesn't grow the file.
    const again = await writeAnnots(out, back.annots);
    expect(Math.abs(again.length - out.length)).toBeLessThan(200);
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
