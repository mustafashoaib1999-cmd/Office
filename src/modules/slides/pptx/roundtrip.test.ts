import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
const dump = (name: string, b: Uint8Array) => process.env.PPTX_OUT && writeFileSync(join(process.env.PPTX_OUT, name), b);
import { produce, enableMapSet } from 'immer';
import JSZip from 'jszip';
import { readPptx } from './read';
import { writePptx } from './write';
import { blankPptx } from './template';
import { plainText, type ShapeElem, type TableElem } from '../model';
import { slideFromLayout, duplicateSlide, removeElems } from '../ops';

enableMapSet();
const sample = () => new Uint8Array(readFileSync(join(__dirname, '../__fixtures__/sample.pptx')));

describe('pptx read', () => {
  it('reads slides, text, placeholders, pictures, tables and kept content', async () => {
    const { pres, media } = await readPptx(sample());
    expect(pres.slides).toHaveLength(4);
    expect(Math.round(pres.w)).toBe(960);
    const title = pres.slides[0].elements.find((e) => e.kind === 'shape' && e.ph?.type === 'ctrTitle') as ShapeElem;
    expect(plainText(title.text)).toBe('Quarterly Review');
    expect(title.w).toBeGreaterThan(100); // geometry inherited from the layout
    const body = pres.slides[1].elements.find((e) => e.kind === 'shape' && e.ph?.idx === 1) as ShapeElem;
    expect(body.text!.paras[1].lvl).toBe(1);
    const bold = body.text!.paras[2].runs[0];
    expect(bold).toMatchObject({ b: true, color: '#C00000', sz: 30 });
    expect(pres.slides[1].notes).toBe('Remember to thank the team');
    const s3 = pres.slides[2].elements;
    expect(s3.some((e) => e.kind === 'image')).toBe(true);
    expect(s3.some((e) => e.kind === 'group' && e.children.length === 2)).toBe(true);
    expect(media.size).toBe(1);
    const t = pres.slides[3].elements.find((e) => e.kind === 'table') as TableElem;
    expect(t.rows).toHaveLength(3);
    expect(plainText(t.rows[1].cells[2].text)).toBe('R1C2');
    expect(pres.slides[3].elements.some((e) => e.kind === 'raw' && e.label === 'Chart')).toBe(true);
    expect(pres.unsupported.join(' ')).toMatch(/Chart/);
    expect(pres.layouts.length).toBeGreaterThan(5);
    expect(pres.master.title[0].sz).toBe(44);
  });
});

describe('pptx write', () => {
  it('keeps an untouched file intact', async () => {
    const r = await readPptx(sample());
    const out = await writePptx(r.pres, r.media, r.pkg);
    const a = await JSZip.loadAsync(sample());
    const b = await JSZip.loadAsync(out);
    for (const name of Object.keys(a.files).filter((n) => /slides\/slide\d+\.xml$/.test(n))) {
      expect(await b.file(name)!.async('string')).toBe(await a.file(name)!.async('string'));
    }
    expect(Object.keys(b.files).filter((n) => n.includes('chart')).length).toBeGreaterThan(0);
    const again = await readPptx(out);
    expect(again.pres.slides).toHaveLength(4);
  });

  it('writes edits, new, duplicated, reordered and deleted slides', async () => {
    const r = await readPptx(sample());
    const pres = produce(r.pres, (d) => {
      const t = d.slides[0].elements[0] as ShapeElem;
      t.text!.paras[0].runs[0].t = 'Annual Review';
      t.text!.paras[0].runs[0].i = true;
      d.slides.push(duplicateSlide(d.slides[3] as never) as never); // with its chart
      const ns = slideFromLayout(d as never, d.layouts[1] as never);
      (ns.elements[0] as ShapeElem).text = { paras: [{ runs: [{ t: 'Brand new' }] }] };
      d.slides.splice(1, 0, ns as never);
      d.slides.splice(3, 1); // delete "Pictures and shapes"
      const pics = d.slides.find((s) => s.elements.some((e) => e.kind === 'table'))!;
      removeElems(pics as never, new Set());
      d.slides[0].transition = { type: 'fade', dur: 700 };
      d.slides[0].anims = [{ id: 'a1', target: d.slides[0].elements[1].id, effect: 'fly', dir: 'b', trigger: 'click', dur: 500, delay: 0 }];
    });
    const out = await writePptx(pres, r.media, r.pkg);
    dump('edited.pptx', out);
    const back = await readPptx(out);
    const texts = back.pres.slides.map((s) => s.elements.map((e) => (e.kind === 'shape' ? plainText(e.text) : e.kind)).join('|'));
    expect(texts[0]).toContain('Annual Review');
    expect(texts[1]).toContain('Brand new');
    expect(back.pres.slides).toHaveLength(5);
    expect(texts.join('\n')).not.toContain('Pictures and shapes');
    expect(back.pres.slides.filter((s) => s.elements.some((e) => e.kind === 'raw')).length).toBe(2);
    expect(back.pres.slides[0].transition).toMatchObject({ type: 'fade', dur: 700 });
    expect(back.pres.slides[0].anims[0]).toMatchObject({ effect: 'fly', dir: 'b', trigger: 'click' });
    const run = (back.pres.slides[0].elements[0] as ShapeElem).text!.paras[0].runs[0];
    expect(run).toMatchObject({ t: 'Annual Review', i: true });
    const z = await JSZip.loadAsync(out);
    const charts = Object.keys(z.files).filter((n) => /charts\/chart\d+\.xml$/.test(n));
    expect(charts.length).toBe(2);
  });

  it('creates a new presentation from the template', async () => {
    const r = await readPptx(await blankPptx());
    expect(r.pres.slides).toHaveLength(0);
    expect(r.pres.layouts.map((l) => l.name)).toContain('Title Slide');
    const pres = produce(r.pres, (d) => {
      d.slides.push(slideFromLayout(d as never, d.layouts[0] as never) as never);
      (d.slides[0].elements[0] as ShapeElem).text = { paras: [{ runs: [{ t: 'Hello' }] }] };
    });
    const out = await writePptx(pres, r.media, r.pkg);
    dump('new.pptx', out);
    const back = await readPptx(out);
    expect(back.pres.slides).toHaveLength(1);
    expect(plainText((back.pres.slides[0].elements[0] as ShapeElem).text)).toBe('Hello');
  });
});
