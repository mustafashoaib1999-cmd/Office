import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { readDocx, type JSONNode } from './read';
import { writeDocx } from './write';
import { DEFAULT_PAGE, PAPER } from '../pageSetup';
import { imageSize } from './imageSize';
import { createEditor, disposeEditor } from '../registry';

// 2×1 red/blue PNG.
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAEElEQVR4nGP4z8DAwMDAAAAHAQH/0tJ4lwAAAABJRU5ErkJggg==';

const rich: JSONNode = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 1, textAlign: 'center' }, content: [{ type: 'text', text: 'Annual Report' }] },
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Summary' }] },
    {
      type: 'paragraph',
      attrs: { textAlign: 'justify', lineHeight: '1.5' },
      content: [
        { type: 'text', text: 'Bold ', marks: [{ type: 'bold' }] },
        { type: 'text', text: 'italic ', marks: [{ type: 'italic' }] },
        { type: 'text', text: 'under ', marks: [{ type: 'underline' }] },
        { type: 'text', text: 'strike ', marks: [{ type: 'strike' }] },
        { type: 'text', text: 'H', marks: [] },
        { type: 'text', text: '2', marks: [{ type: 'subscript' }] },
        { type: 'text', text: 'O x', marks: [] },
        { type: 'text', text: '2', marks: [{ type: 'superscript' }] },
        { type: 'text', text: ' red Georgia 14', marks: [{ type: 'textStyle', attrs: { color: '#C00000', fontFamily: 'Georgia', fontSize: '14pt' } }] },
        { type: 'text', text: ' marked', marks: [{ type: 'highlight', attrs: { color: '#FFF176' } }] },
        { type: 'hardBreak' },
        { type: 'text', text: 'site', marks: [{ type: 'link', attrs: { href: 'https://example.org/' } }] },
      ],
    },
    {
      type: 'bulletList',
      content: [
        { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'One' }] }] },
        {
          type: 'listItem',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'Two' }] },
            { type: 'orderedList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Two.a' }] }] }] },
          ],
        },
      ],
    },
    { type: 'pageBreak' },
    {
      type: 'table',
      content: [
        {
          type: 'tableRow',
          content: [
            { type: 'tableHeader', attrs: { colspan: 2, rowspan: 1, colwidth: [200, 100] }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Merged header' }] }] },
            { type: 'tableHeader', attrs: { colspan: 1, rowspan: 2, colwidth: [150] }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Tall' }] }] },
          ],
        },
        {
          type: 'tableRow',
          content: [
            { type: 'tableCell', attrs: { colspan: 1, rowspan: 1, colwidth: [200], backgroundColor: '#DDEEFF' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A' }] }] },
            { type: 'tableCell', attrs: { colspan: 1, rowspan: 1, colwidth: [100] }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'B' }] }] },
          ],
        },
      ],
    },
    { type: 'paragraph', content: [{ type: 'image', attrs: { src: PNG, alt: 'chart', width: 40, height: 20 } }] },
    { type: 'horizontalRule' },
    { type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Quoted' }] }] },
  ],
};

const texts = (n: JSONNode): string[] => (n.text ? [n.text] : (n.content ?? []).flatMap(texts));
const find = (n: JSONNode, type: string): JSONNode[] => [...(n.type === type ? [n] : []), ...(n.content ?? []).flatMap((c) => find(c, type))];
const marksOf = (n: JSONNode, text: string) => find(n, 'text').find((t) => t.text === text)?.marks?.map((m) => m.type) ?? [];

describe('DOCX round-trip', async () => {
  const landscapeA4 = { ...DEFAULT_PAGE, width: PAPER.A4.height, height: PAPER.A4.width, orientation: 'landscape' as const, margins: { top: 720, right: 1080, bottom: 720, left: 1080 } };
  const bytes = await writeDocx(rich, landscapeA4, 'Report');
  const back = await readDocx(bytes);

  it('produces a valid OOXML package', async () => {
    const zip = await JSZip.loadAsync(bytes);
    expect(zip.file('word/document.xml')).toBeTruthy();
    expect(zip.file('[Content_Types].xml')).toBeTruthy();
    expect(Object.keys(zip.files).some((f) => f.startsWith('word/media/'))).toBe(true);
  });

  it('keeps all text in order', () => {
    expect(texts(back.doc).join('|')).toBe(texts(rich).join('|'));
  });

  it('keeps headings, alignment and line spacing', () => {
    const [title, h1] = find(back.doc, 'heading');
    expect(title.attrs).toMatchObject({ level: 1, textAlign: 'center' });
    expect(h1.attrs).toMatchObject({ level: 2 });
    const p = find(back.doc, 'paragraph').find((x) => texts(x).includes('Bold '))!;
    expect(p.attrs).toMatchObject({ textAlign: 'justify', lineHeight: '1.5' });
  });

  it('keeps character formatting', () => {
    expect(marksOf(back.doc, 'Bold ')).toContain('bold');
    expect(marksOf(back.doc, 'italic ')).toContain('italic');
    expect(marksOf(back.doc, 'under ')).toContain('underline');
    expect(marksOf(back.doc, 'strike ')).toContain('strike');
    expect(marksOf(back.doc, '2')).toContain('subscript');
    const styled = find(back.doc, 'text').find((t) => t.text === ' red Georgia 14')!;
    expect(styled.marks!.find((m) => m.type === 'textStyle')!.attrs).toMatchObject({ color: '#C00000', fontFamily: 'Georgia', fontSize: '14pt' });
    const hl = find(back.doc, 'text').find((t) => t.text === ' marked')!;
    expect(hl.marks!.find((m) => m.type === 'highlight')!.attrs).toMatchObject({ color: '#FFF176' });
    const link = find(back.doc, 'text').find((t) => t.text === 'site')!;
    expect(link.marks!.find((m) => m.type === 'link')!.attrs).toMatchObject({ href: 'https://example.org/' });
    expect(find(back.doc, 'hardBreak')).toHaveLength(1);
  });

  it('keeps nested lists', () => {
    const ul = find(back.doc, 'bulletList')[0];
    expect(ul.content).toHaveLength(2);
    const nested = find(ul, 'orderedList')[0];
    expect(texts(nested)).toEqual(['Two.a']);
  });

  it('keeps tables with merges, widths and shading', () => {
    const t = find(back.doc, 'table')[0];
    const [r1, r2] = t.content!;
    expect(r1.content![0]).toMatchObject({ type: 'tableHeader', attrs: { colspan: 2, colwidth: [200, 100] } });
    expect(r1.content![1].attrs).toMatchObject({ rowspan: 2 });
    expect(r2.content).toHaveLength(2);
    expect(r2.content![0].attrs).toMatchObject({ backgroundColor: '#DDEEFF' });
  });

  it('keeps images, page breaks, rules, quotes and page setup', () => {
    const img = find(back.doc, 'image')[0];
    expect(img.attrs).toMatchObject({ width: 40, height: 20, alt: 'chart' });
    expect(String(img.attrs!.src)).toMatch(/^data:image\/png;base64,/);
    expect(find(back.doc, 'pageBreak')).toHaveLength(1);
    expect(find(back.doc, 'horizontalRule')).toHaveLength(1);
    expect(texts(find(back.doc, 'blockquote')[0])).toEqual(['Quoted']);
    expect(back.page).toEqual(landscapeA4);
    expect(back.dropped).toEqual([]);
  });

  it('loads into the real editor schema without losing content', () => {
    const ed = createEditor('rt', back.doc as unknown as Record<string, unknown>);
    expect(ed.getText()).toContain('Merged header');
    expect(ed.getJSON().content!.some((n) => n.type === 'table')).toBe(true);
    expect(ed.getJSON().content!.some((n) => n.type === 'pageBreak')).toBe(true);
    disposeEditor('rt');
  });
});

describe('DOCX reader robustness', () => {
  it('rejects non-zip data with a clear message', async () => {
    await expect(readDocx(new Uint8Array([1, 2, 3]))).rejects.toThrow(/not a valid DOCX/);
  });
  it('rejects a zip without a document', async () => {
    const zip = new JSZip();
    zip.file('hello.txt', 'x');
    await expect(readDocx(await zip.generateAsync({ type: 'uint8array' }))).rejects.toThrow(/no main document/);
  });
  it('reports unsupported parts it drops', async () => {
    const bytes = await writeDocx({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] }, DEFAULT_PAGE);
    const zip = await JSZip.loadAsync(bytes);
    zip.file('word/comments.xml', '<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>');
    const r = await readDocx(await zip.generateAsync({ type: 'uint8array' }));
    expect(r.dropped).toEqual(expect.arrayContaining(['comments']));
  });
});

describe('DOCX paragraph format, header/footer, columns', () => {
  it('round-trips indents, spacing, shading and borders', async () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', attrs: { indentLeft: 48, indentRight: 24, firstLine: -24, spaceBefore: 6, spaceAfter: 12, shading: '#FFF2CC', border: true }, content: [{ type: 'text', text: 'Formatted' }] },
        { type: 'paragraph', attrs: { firstLine: 48 }, content: [{ type: 'text', text: 'First line' }] },
      ],
    };
    const r = await readDocx(await writeDocx(doc, DEFAULT_PAGE));
    expect(r.doc.content![0].attrs).toMatchObject({ indentLeft: 48, indentRight: 24, firstLine: -24, spaceBefore: 6, spaceAfter: 12, shading: '#FFF2CC', border: true });
    expect(r.doc.content![1].attrs).toMatchObject({ firstLine: 48 });
  });

  it('round-trips header/footer text with page fields, and columns', async () => {
    const page = { ...DEFAULT_PAGE, header: { text: 'Quarterly report', align: 'right' as const }, footer: { text: 'Page {page} of {pages}', align: 'center' as const }, columns: 2 };
    const bytes = await writeDocx({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] }, page);
    const r = await readDocx(bytes);
    expect(r.page.header).toEqual({ text: 'Quarterly report', align: 'right' });
    expect(r.page.footer).toEqual({ text: 'Page {page} of {pages}', align: 'center' });
    expect(r.page.columns).toBe(2);
    expect(r.dropped).toEqual([]);
  });
});

describe('imageSize', () => {
  it('reads PNG dimensions', () => {
    const b = Uint8Array.from(atob(PNG.split(',')[1]), (c) => c.charCodeAt(0));
    expect(imageSize(b)).toEqual({ width: 2, height: 1, type: 'png' });
  });
});
