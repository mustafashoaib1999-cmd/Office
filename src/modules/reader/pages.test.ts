import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { parsePageList, remapAfterDelete, removePages, writeAnnots, extractAnnots, type Annot } from './annotations';
import { parseProtection } from './qpdf';

/** A PDF whose pages each carry their own (incompressible) data, like scanned pages. */
async function heavyPdf(pages: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pages; i++) {
    const p = doc.addPage([300, 300]);
    p.drawText(`Page ${i + 1}`, { x: 20, y: 260, size: 18, font });
    const noise = new Uint8Array(20000).map(() => (Math.random() * 256) | 0);
    p.node.set(doc.context.obj('PieceInfo') as never, doc.context.register(doc.context.flateStream(noise)));
  }
  return doc.save();
}

describe('deleting pages', () => {
  it('removes pages and the data only they used', async () => {
    const src = await heavyPdf(6);
    const out = await removePages(src, [1, 2, 4]);
    const doc = await PDFDocument.load(out);
    expect(doc.getPageCount()).toBe(3);
    // Roughly half the size: the deleted pages' data is gone, not just unlinked.
    expect(out.length).toBeLessThan(src.length * 0.6);
  });

  it('refuses to delete every page', async () => {
    await expect(removePages(await heavyPdf(2), [0, 1])).rejects.toThrow(/at least one page/);
  });

  it('keeps annotations on the remaining pages, renumbered', async () => {
    const src = await heavyPdf(4);
    const list: Annot[] = [
      { id: 'a', kind: 'note', page: 0, color: '#ffd84d', text: 'first', x: 10, y: 200, modified: 0 },
      { id: 'b', kind: 'note', page: 1, color: '#ffd84d', text: 'deleted', x: 10, y: 200, modified: 0 },
      { id: 'r', kind: 'note', page: 1, color: '#ffd84d', text: 'reply to deleted', x: 10, y: 200, replyTo: 'b', modified: 0 },
      { id: 'c', kind: 'highlight', page: 3, color: '#7ee081', text: '', rects: [[10, 10, 90, 24]], modified: 0 },
    ];
    const mapped = remapAfterDelete(list, [1, 2]);
    expect(mapped.map((a) => [a.id, a.page])).toEqual([['a', 0], ['c', 1]]);
    const saved = await writeAnnots(await removePages(src, [1, 2]), mapped);
    const back = await extractAnnots(saved);
    expect(back.annots.map((a) => [a.kind, a.page]).sort()).toEqual([['highlight', 1], ['note', 0]]);
  });

  it('reads page lists like "2, 4-6"', () => {
    expect(parsePageList('2, 4-6', 10)).toEqual([1, 3, 4, 5]);
    expect(parsePageList('6 - 4; 1', 10)).toEqual([0, 3, 4, 5]);
    expect(parsePageList('0', 10)).toBeNull();
    expect(parsePageList('11', 10)).toBeNull();
    expect(parsePageList('a', 10)).toBeNull();
    expect(parsePageList('', 10)).toBeNull();
  });
});

describe('PDF protection (qpdf output)', () => {
  const restricted = `R = 6
P = -3376
User password =
Supplied password is user password
extract for accessibility: allowed
extract for any purpose: allowed
print low resolution: not allowed
print high resolution: not allowed
modify document assembly: not allowed
modify forms: not allowed
modify annotations: not allowed
modify other: not allowed
modify anything: not allowed
`;
  it('lists restrictions and who the password belongs to', () => {
    const p = parseProtection(restricted.replace('User password =\n', 'User password = \n'), '', 0);
    expect(p).toMatchObject({ encrypted: true, passwordOk: true, owner: false, needsOpenPassword: false });
    expect(p.restrictions).toEqual(['printing', 'adding or removing pages', 'comments and highlights', 'changes', 'filling in forms']);
    const o = parseProtection(restricted.replace('user password', 'owner password'), '', 0);
    expect(o.owner).toBe(true);
  });
  it('tells a wrong password and an unencrypted file apart', () => {
    expect(parseProtection('', 'qpdf: /in.pdf: invalid password\n', 2)).toMatchObject({ encrypted: true, passwordOk: false });
    expect(parseProtection('File is not encrypted\n', '', 0)).toMatchObject({ encrypted: false });
    expect(() => parseProtection('', 'qpdf: /in.pdf: not a PDF file\n', 2)).toThrow(/not a PDF/);
  });
});
