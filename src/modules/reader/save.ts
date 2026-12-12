import { PDFDocument, PDFHexString, PDFString, PDFName, PDFNumber, degrees, type PDFPage, type PDFRef, type PDFContext } from '@cantoo/pdf-lib';
import { type Annot, type ReaderState, hexToRgb, isPristine } from './model';

const f = (n: number) => (Math.round(n * 100) / 100).toString();

function formXObject(ctx: PDFContext, bbox: number[], content: string, resources?: Record<string, unknown>): PDFRef {
  const dict: Record<string, unknown> = { Type: 'XObject', Subtype: 'Form', BBox: bbox };
  if (resources) dict.Resources = resources;
  return ctx.register(ctx.stream(content, dict as never));
}

function annotDict(ctx: PDFContext, a: Annot) {
  const [r, g, b] = hexToRgb(a.color);
  const common = {
    Type: 'Annot',
    F: 4, // Print
    C: [r, g, b],
    T: PDFHexString.fromText('Tessera Office'),
    M: PDFString.fromDate(new Date()),
    NM: PDFString.of(a.id),
  };
  if (a.kind === 'highlight') {
    const xs = a.rects.flatMap((q) => [q[0], q[2]]);
    const ys = a.rects.flatMap((q) => [q[1], q[3]]);
    const rect = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    const quads = a.rects.flatMap((q) => [q[0], q[3], q[2], q[3], q[0], q[1], q[2], q[1]]);
    const ops = a.rects.map((q) => `${f(q[0])} ${f(q[1])} ${f(q[2] - q[0])} ${f(q[3] - q[1])} re f`).join('\n');
    const ap = formXObject(ctx, rect, `/GS0 gs ${f(r)} ${f(g)} ${f(b)} rg\n${ops}`, { ExtGState: { GS0: { Type: 'ExtGState', BM: 'Multiply', ca: 1, CA: 1 } } });
    return ctx.obj({ ...common, Subtype: 'Highlight', Rect: rect, QuadPoints: quads, ...(a.text ? { Contents: PDFHexString.fromText(a.text) } : {}), AP: { N: ap } } as never);
  }
  if (a.kind === 'note') {
    const [x, y] = a.at;
    const rect = [x, y - 20, x + 20, y];
    const icon = `${f(r)} ${f(g)} ${f(b)} rg 0 0 20 20 re f 0.25 0.25 0.25 RG 0.8 w 0.4 0.4 19.2 19.2 re S 4 14.5 m 16 14.5 l S 4 10.5 m 16 10.5 l S 4 6.5 m 12 6.5 l S`;
    const ap = formXObject(ctx, [0, 0, 20, 20], icon);
    return ctx.obj({ ...common, F: 4 | 8 | 16, Subtype: 'Text', Name: 'Comment', Open: false, Rect: rect, Contents: PDFHexString.fromText(a.text), AP: { N: ap } } as never);
  }
  const pts = a.paths.flat();
  const pad = a.width;
  const rect = [Math.min(...pts.map((p) => p[0])) - pad, Math.min(...pts.map((p) => p[1])) - pad, Math.max(...pts.map((p) => p[0])) + pad, Math.max(...pts.map((p) => p[1])) + pad];
  const path = a.paths
    .filter((p) => p.length)
    .map((p) => `${f(p[0][0])} ${f(p[0][1])} m ` + (p.length === 1 ? `${f(p[0][0] + 0.01)} ${f(p[0][1])} l` : p.slice(1).map((q) => `${f(q[0])} ${f(q[1])} l`).join(' ')) + ' S')
    .join('\n');
  const ap = formXObject(ctx, rect, `${f(r)} ${f(g)} ${f(b)} RG ${f(a.width)} w 1 J 1 j\n${path}`);
  return ctx.obj({ ...common, Subtype: 'Ink', Rect: rect, InkList: a.paths.map((p) => p.flat()), BS: { W: a.width, S: 'S' }, AP: { N: ap } } as never);
}

/**
 * Write the edited PDF: page order, rotation, inserted pages and new annotations are applied to the
 * original document, so its outline, metadata, forms and existing annotations are kept.
 * An unchanged document is returned byte-for-byte.
 */
export async function buildPdf(files: Uint8Array[], state: ReaderState, originalPageCount: number): Promise<Uint8Array> {
  if (isPristine(state, originalPageCount)) return files[0];
  const doc = await PDFDocument.load(files[0], { updateMetadata: false });
  if (doc.isEncrypted) throw new Error('Password-protected PDFs can’t be saved with changes. Use Print to save a copy as PDF.');
  const originals = doc.getPages();
  const others = new Map<number, PDFDocument>();
  const pages: PDFPage[] = [];
  for (const e of state.pages) {
    if (e.file === 0) pages.push(originals[e.index]);
    else {
      if (!others.has(e.file)) others.set(e.file, await PDFDocument.load(files[e.file], { updateMetadata: false }));
      const [copied] = await doc.copyPages(others.get(e.file)!, [e.index]);
      pages.push(copied);
    }
  }
  const used = new Set<PDFPage>();
  for (const p of pages) {
    if (used.has(p)) throw new Error('A page appears twice; duplicate pages are not supported.');
    used.add(p);
    // Attributes inherited from intermediate page-tree nodes are copied onto the page itself,
    // because the tree is rebuilt flat below.
    for (const k of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) {
      const name = PDFName.of(k);
      if (!p.node.get(name)) {
        const v = p.node.getInheritableAttribute(name);
        if (v) p.node.set(name, v);
      }
    }
  }
  // Rebuild the page tree in the new order; page objects (and everything they reference) are reused,
  // so outlines, links and form fields that point at kept pages stay valid.
  const treeRef = doc.catalog.get(PDFName.of('Pages')) as PDFRef;
  const tree = doc.catalog.Pages();
  tree.set(PDFName.of('Kids'), doc.context.obj(pages.map((p) => p.ref)));
  tree.set(PDFName.of('Count'), PDFNumber.of(pages.length));
  state.pages.forEach((e, i) => {
    const p = pages[i];
    p.node.set(PDFName.of('Parent'), treeRef);
    if (e.rotate) p.setRotation(degrees((p.getRotation().angle + e.rotate) % 360));
    for (const a of state.annots.filter((x) => x.page === e.id)) {
      const ref = doc.context.register(annotDict(doc.context, a));
      const annots = p.node.Annots();
      if (annots) annots.push(ref);
      else p.node.set(PDFName.of('Annots'), doc.context.obj([ref]));
    }
  });
  // Deleted pages are no longer in the page tree, so viewers don't show them; their objects may
  // still be written to the file (pdf-lib keeps unreferenced objects), which only costs file size.
  return doc.save();
}
