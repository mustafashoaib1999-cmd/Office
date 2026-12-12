import { describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { readDocx, type JSONNode } from './read';
import { writeDocx } from './write';

const texts = (n: JSONNode): string[] => (n.text ? [n.text] : (n.content ?? []).flatMap(texts));
const find = (n: JSONNode, type: string): JSONNode[] => [...(n.type === type ? [n] : []), ...(n.content ?? []).flatMap((c) => find(c, type))];

describe('DOCX produced by python-docx (Word default template)', async () => {
  const bytes = new Uint8Array(readFileSync(join(__dirname, '../__fixtures__/word-template.docx')));
  const r = await readDocx(bytes);

  it('maps Title and Heading 1 styles', () => {
    const h = find(r.doc, 'heading');
    expect(h[0]).toMatchObject({ attrs: { level: 1 } });
    expect(texts(h[0])).toEqual(['Fixture Title']);
    expect(h[1]).toMatchObject({ attrs: { level: 2 } });
  });

  it('reads run formatting and alignment', () => {
    const p = find(r.doc, 'paragraph').find((x) => texts(x).includes('Bold red 16pt'))!;
    expect(p.attrs).toMatchObject({ textAlign: 'center' });
    const run = find(p, 'text')[0];
    expect(run.marks!.map((m) => m.type)).toContain('bold');
    expect(run.marks!.find((m) => m.type === 'textStyle')!.attrs).toMatchObject({ color: '#C00000', fontSize: '16pt' });
    const hl = find(p, 'text').find((t) => t.text === 'highlighted')!;
    expect(hl.marks![0]).toMatchObject({ type: 'highlight', attrs: { color: '#FFFF00' } });
    const cour = find(p, 'text').find((t) => t.text === ' Courier')!;
    expect(cour.marks![0].attrs).toMatchObject({ fontFamily: '"Courier New"' });
  });

  it('reads list styles whose numbering lives in the style definition', () => {
    const bullets = find(r.doc, 'bulletList');
    expect(texts(bullets[0])).toEqual(['Bullet A', 'Bullet B', 'Nested B.1']);
    expect(texts(find(r.doc, 'orderedList')[0])).toEqual(['Step 1', 'Step 2']);
  });

  it('reads the quote style', () => {
    expect(texts(find(r.doc, 'blockquote')[0])).toEqual(['A quotation']);
  });

  it('reads horizontal and vertical merges', () => {
    const [r0, r1, r2] = find(r.doc, 'table')[0].content!;
    expect(r0.content![0].attrs).toMatchObject({ colspan: 2 });
    expect(r1.content![2].attrs).toMatchObject({ rowspan: 2 });
    expect(r2.content).toHaveLength(2);
  });

  it('reads page break, image and landscape page', () => {
    expect(find(r.doc, 'pageBreak')).toHaveLength(1);
    expect(find(r.doc, 'image')[0].attrs).toMatchObject({ width: 96 });
    expect(r.page.orientation).toBe('landscape');
    expect(r.page.width).toBeGreaterThan(r.page.height);
  });

  it('re-exports for LibreOffice validation', async () => {
    const out = await writeDocx(r.doc, r.page, 'Fixture');
    const dir = process.env.TESSERA_EXPORT_DIR;
    if (dir) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'roundtrip.docx'), out);
    }
    expect(out.length).toBeGreaterThan(1000);
  });
});
