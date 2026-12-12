/**
 * DOCX (Office Open XML) reader → ProseMirror JSON for the Docs editor.
 *
 * Supported: paragraphs, Title/Heading styles, alignment, line spacing, run formatting
 * (bold, italic, underline, strike, sub/superscript, colour, size, font, highlight/shading),
 * bulleted & numbered lists (nested), tables (column widths, horizontal & vertical merges),
 * inline images, hyperlinks, line/page breaks, horizontal rules, quotes, code style,
 * and page size/orientation/margins.
 *
 * Not yet supported (approximated or dropped): headers/footers, footnotes, comments, tracked
 * changes, text boxes, shapes, fields, section-specific layouts, floating image positions.
 */
import JSZip from 'jszip';
import { DEFAULT_PAGE, type PageSetup } from '../pageSetup';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

export interface JSONMark {
  type: string;
  attrs?: Record<string, unknown>;
}
export interface JSONNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: JSONNode[];
  marks?: JSONMark[];
  text?: string;
}

export interface DocxReadResult {
  doc: JSONNode;
  page: PageSetup;
  /** Features present in the file that were dropped, for an honest notice to the user. */
  dropped: string[];
}

// ---------- XML helpers (namespace-agnostic by local name) ----------

function kids(el: Element | null | undefined, name?: string): Element[] {
  if (!el) return [];
  const out: Element[] = [];
  for (let c = el.firstElementChild; c; c = c.nextElementSibling) if (!name || c.localName === name) out.push(c);
  return out;
}
function kid(el: Element | null | undefined, name: string): Element | null {
  return kids(el, name)[0] ?? null;
}
function attr(el: Element | null | undefined, name: string): string | null {
  if (!el) return null;
  return el.getAttributeNS(W, name) ?? el.getAttribute(`w:${name}`) ?? el.getAttribute(name);
}
/** OOXML on/off properties: present = on unless val is false/0/off. */
function onOff(el: Element | null): boolean {
  if (!el) return false;
  const v = attr(el, 'val');
  return v === null || !['false', '0', 'off', 'none'].includes(v);
}
function descendants(el: Element, name: string): Element[] {
  return Array.from(el.getElementsByTagName('*')).filter((e) => e.localName === name);
}

const HIGHLIGHT: Record<string, string> = {
  yellow: '#FFFF00', green: '#00FF00', cyan: '#00FFFF', magenta: '#FF00FF', blue: '#0000FF', red: '#FF0000',
  darkBlue: '#000080', darkCyan: '#008080', darkGreen: '#008000', darkMagenta: '#800080', darkRed: '#800000',
  darkYellow: '#808000', darkGray: '#808080', lightGray: '#C0C0C0', black: '#000000', white: '#FFFFFF',
};

const MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp',
  svg: 'image/svg+xml', tif: 'image/tiff', tiff: 'image/tiff',
};

function bytesToBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

interface Ctx {
  zip: JSZip;
  rels: Map<string, { target: string; external: boolean }>;
  styles: Map<string, { name: string; basedOn: string | null; numId: string | null }>;
  /** numId → level → 'bullet' | 'ordered' */
  numbering: Map<string, Map<number, 'bullet' | 'ordered'>>;
  images: Map<string, string>;
  dropped: Set<string>;
}

async function readXml(zip: JSZip, path: string): Promise<Document | null> {
  const f = zip.file(path);
  if (!f) return null;
  return new DOMParser().parseFromString(await f.async('string'), 'application/xml');
}

async function loadRels(zip: JSZip): Promise<Ctx['rels']> {
  const map: Ctx['rels'] = new Map();
  const x = await readXml(zip, 'word/_rels/document.xml.rels');
  if (!x) return map;
  for (const r of Array.from(x.getElementsByTagName('*')).filter((e) => e.localName === 'Relationship')) {
    map.set(r.getAttribute('Id') ?? '', {
      target: r.getAttribute('Target') ?? '',
      external: r.getAttribute('TargetMode') === 'External',
    });
  }
  return map;
}

async function loadStyles(zip: JSZip): Promise<Ctx['styles']> {
  const map: Ctx['styles'] = new Map();
  const x = await readXml(zip, 'word/styles.xml');
  if (!x) return map;
  for (const s of descendants(x.documentElement, 'style')) {
    const id = attr(s, 'styleId');
    if (!id) continue;
    map.set(id, {
      name: (attr(kid(s, 'name'), 'val') ?? id).toLowerCase(),
      basedOn: attr(kid(s, 'basedOn'), 'val'),
      numId: attr(kid(kid(kid(s, 'pPr'), 'numPr'), 'numId'), 'val'),
    });
  }
  return map;
}

async function loadNumbering(zip: JSZip): Promise<Ctx['numbering']> {
  const out: Ctx['numbering'] = new Map();
  const x = await readXml(zip, 'word/numbering.xml');
  if (!x) return out;
  const abstract = new Map<string, Map<number, 'bullet' | 'ordered'>>();
  for (const a of descendants(x.documentElement, 'abstractNum')) {
    const levels = new Map<number, 'bullet' | 'ordered'>();
    for (const l of kids(a, 'lvl')) {
      const fmt = attr(kid(l, 'numFmt'), 'val') ?? 'decimal';
      levels.set(Number(attr(l, 'ilvl') ?? 0), fmt === 'bullet' || fmt === 'none' ? 'bullet' : 'ordered');
    }
    abstract.set(attr(a, 'abstractNumId') ?? '', levels);
  }
  for (const n of descendants(x.documentElement, 'num')) {
    const a = attr(kid(n, 'abstractNumId'), 'val') ?? '';
    out.set(attr(n, 'numId') ?? '', abstract.get(a) ?? new Map());
  }
  return out;
}

function styleName(ctx: Ctx, id: string | null): string {
  return id ? ctx.styles.get(id)?.name ?? id.toLowerCase() : '';
}

/** Map a paragraph style to our block types (Title→h1, Heading 1→h2 … matching the ribbon). */
function blockForStyle(ctx: Ctx, id: string | null): { type: string; level?: number } {
  let cur = id;
  for (let depth = 0; cur && depth < 10; depth++) {
    const name = styleName(ctx, cur);
    if (name === 'title') return { type: 'heading', level: 1 };
    const m = /^heading\s*(\d)$/.exec(name);
    if (m) return { type: 'heading', level: Math.min(4, Number(m[1]) + 1) };
    if (name === 'quote' || name === 'intense quote') return { type: 'blockquote' };
    if (name === 'code' || name === 'html preformatted') return { type: 'codeBlock' };
    cur = ctx.styles.get(cur)?.basedOn ?? null;
  }
  return { type: 'paragraph' };
}

function runMarks(rPr: Element | null): JSONMark[] {
  if (!rPr) return [];
  const marks: JSONMark[] = [];
  if (onOff(kid(rPr, 'b'))) marks.push({ type: 'bold' });
  if (onOff(kid(rPr, 'i'))) marks.push({ type: 'italic' });
  const u = kid(rPr, 'u');
  if (u && attr(u, 'val') !== 'none') marks.push({ type: 'underline' });
  if (onOff(kid(rPr, 'strike')) || onOff(kid(rPr, 'dstrike'))) marks.push({ type: 'strike' });
  const va = attr(kid(rPr, 'vertAlign'), 'val');
  if (va === 'superscript') marks.push({ type: 'superscript' });
  if (va === 'subscript') marks.push({ type: 'subscript' });

  const ts: Record<string, string> = {};
  const color = attr(kid(rPr, 'color'), 'val');
  if (color && color !== 'auto' && /^[0-9a-f]{6}$/i.test(color)) ts.color = `#${color.toUpperCase()}`;
  const sz = attr(kid(rPr, 'sz'), 'val');
  if (sz && Number(sz) > 0) ts.fontSize = `${Number(sz) / 2}pt`;
  const fonts = kid(rPr, 'rFonts');
  const font = attr(fonts, 'ascii') ?? attr(fonts, 'hAnsi') ?? attr(fonts, 'cs');
  if (font) ts.fontFamily = font.includes(' ') ? `"${font}"` : font;
  if (Object.keys(ts).length) marks.push({ type: 'textStyle', attrs: ts });

  const hl = attr(kid(rPr, 'highlight'), 'val');
  const shd = attr(kid(rPr, 'shd'), 'fill');
  if (hl && HIGHLIGHT[hl]) marks.push({ type: 'highlight', attrs: { color: HIGHLIGHT[hl] } });
  else if (shd && shd !== 'auto' && /^[0-9a-f]{6}$/i.test(shd)) marks.push({ type: 'highlight', attrs: { color: `#${shd.toUpperCase()}` } });
  return marks;
}

async function imageSrc(ctx: Ctx, rId: string): Promise<string | null> {
  if (ctx.images.has(rId)) return ctx.images.get(rId)!;
  const rel = ctx.rels.get(rId);
  if (!rel || rel.external) return null;
  const path = rel.target.startsWith('/') ? rel.target.slice(1) : `word/${rel.target.replace(/^\.\//, '')}`;
  const f = ctx.zip.file(path);
  if (!f) return null;
  const ext = path.split('.').pop()!.toLowerCase();
  const mime = MIME[ext];
  if (!mime || ext === 'tif' || ext === 'tiff') {
    ctx.dropped.add(`images in .${ext} format`);
    return null;
  }
  const src = `data:${mime};base64,${bytesToBase64(await f.async('uint8array'))}`;
  ctx.images.set(rId, src);
  return src;
}

const EMU_PER_PX = 9525;

async function drawingNode(ctx: Ctx, d: Element): Promise<JSONNode | null> {
  const blip = descendants(d, 'blip')[0];
  const rId = blip?.getAttribute('r:embed') ?? blip?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed');
  if (!rId) {
    ctx.dropped.add('shapes and text boxes');
    return null;
  }
  const src = await imageSrc(ctx, rId);
  if (!src) return null;
  const ext = descendants(d, 'extent')[0];
  const cx = Number(ext?.getAttribute('cx') ?? 0);
  const cy = Number(ext?.getAttribute('cy') ?? 0);
  const docPr = descendants(d, 'docPr')[0];
  if (descendants(d, 'anchor').length) ctx.dropped.add('floating image positions (images are placed inline)');
  return {
    type: 'image',
    attrs: {
      src,
      alt: docPr?.getAttribute('descr') || null,
      width: cx ? Math.round(cx / EMU_PER_PX) : null,
      height: cy ? Math.round(cy / EMU_PER_PX) : null,
    },
  };
}

/** Inline content of a paragraph. Page breaks split the paragraph, so they are returned as markers. */
async function inlineContent(ctx: Ctx, p: Element, linkHref?: string): Promise<(JSONNode | 'PAGEBREAK')[]> {
  const out: (JSONNode | 'PAGEBREAK')[] = [];
  for (const c of kids(p)) {
    switch (c.localName) {
      case 'r': {
        const marks = runMarks(kid(c, 'rPr'));
        if (linkHref) marks.push({ type: 'link', attrs: { href: linkHref } });
        for (const rc of kids(c)) {
          if (rc.localName === 't' || rc.localName === 'delText') {
            if (rc.localName === 'delText') continue; // deleted text from tracked changes
            const text = rc.textContent ?? '';
            if (text) out.push({ type: 'text', text, ...(marks.length ? { marks } : {}) });
          } else if (rc.localName === 'tab') {
            out.push({ type: 'text', text: '\t', ...(marks.length ? { marks } : {}) });
          } else if (rc.localName === 'br') {
            const t = attr(rc, 'type');
            if (t === 'page') out.push('PAGEBREAK');
            else out.push({ type: 'hardBreak' });
          } else if (rc.localName === 'lastRenderedPageBreak') {
            // layout hint only
          } else if (rc.localName === 'drawing' || rc.localName === 'pict') {
            const img = rc.localName === 'drawing' ? await drawingNode(ctx, rc) : null;
            if (img) out.push(img);
            else if (rc.localName === 'pict') ctx.dropped.add('legacy VML drawings');
          } else if (rc.localName === 'footnoteReference' || rc.localName === 'endnoteReference') {
            ctx.dropped.add('footnotes and endnotes');
          } else if (rc.localName === 'sym') {
            const ch = attr(rc, 'char');
            if (ch) out.push({ type: 'text', text: String.fromCharCode(parseInt(ch, 16) & 0xffff), ...(marks.length ? { marks } : {}) });
          }
        }
        break;
      }
      case 'hyperlink': {
        const id = c.getAttribute('r:id') ?? c.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
        const rel = id ? ctx.rels.get(id) : undefined;
        const href = rel?.external && /^(https?:|mailto:)/i.test(rel.target) ? rel.target : undefined;
        out.push(...(await inlineContent(ctx, c, href ?? linkHref)));
        break;
      }
      case 'ins':
      case 'smartTag':
      case 'fldSimple':
      case 'customXml':
        out.push(...(await inlineContent(ctx, c, linkHref)));
        if (c.localName === 'ins') ctx.dropped.add('tracked changes (accepted on import)');
        break;
      case 'sdt':
        out.push(...(await inlineContent(ctx, kid(c, 'sdtContent') ?? c, linkHref)));
        break;
      case 'del':
        ctx.dropped.add('tracked changes (accepted on import)');
        break;
      case 'commentRangeStart':
        ctx.dropped.add('comments');
        break;
    }
  }
  return out;
}

interface ParaInfo {
  nodes: JSONNode[];
  list?: { kind: 'bullet' | 'ordered'; level: number };
}

function lineHeightFrom(pPr: Element | null): string | null {
  const sp = kid(pPr, 'spacing');
  const line = attr(sp, 'line');
  const rule = attr(sp, 'lineRule');
  if (!line || (rule && rule !== 'auto')) return null;
  const v = Number(line) / 240;
  if (!isFinite(v) || v <= 0) return null;
  return String(Math.round(v * 100) / 100);
}

/** Indents (twips → px), spacing (twips → pt), shading and box borders from w:pPr. */
export function paraFormat(pPr: Element | null, inList: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!pPr) return out;
  const n = (v: string | null) => (v != null && v !== '' && isFinite(Number(v)) ? Number(v) : null);
  const ind = kid(pPr, 'ind');
  if (ind && !inList) {
    const left = n(attr(ind, 'left') ?? attr(ind, 'start'));
    const right = n(attr(ind, 'right') ?? attr(ind, 'end'));
    const first = n(attr(ind, 'firstLine'));
    const hanging = n(attr(ind, 'hanging'));
    if (left) out.indentLeft = Math.round(left / 15);
    if (right) out.indentRight = Math.round(right / 15);
    if (hanging) out.firstLine = -Math.round(hanging / 15);
    else if (first) out.firstLine = Math.round(first / 15);
  }
  const sp = kid(pPr, 'spacing');
  const before = n(attr(sp, 'before'));
  const after = n(attr(sp, 'after'));
  if (before != null) out.spaceBefore = Math.round(before / 2) / 10;
  if (after != null) out.spaceAfter = Math.round(after / 2) / 10;
  const fill = attr(kid(pPr, 'shd'), 'fill');
  if (fill && /^[0-9a-f]{6}$/i.test(fill) && fill.toUpperCase() !== 'FFFFFF') out.shading = `#${fill.toUpperCase()}`;
  const bdr = kid(pPr, 'pBdr');
  if (bdr && ['top', 'left', 'bottom', 'right'].every((side) => kid(bdr, side))) out.border = true;
  return out;
}

async function paragraph(ctx: Ctx, p: Element): Promise<ParaInfo> {
  const pPr = kid(p, 'pPr');
  const styleId = attr(kid(pPr, 'pStyle'), 'val');
  const block = blockForStyle(ctx, styleId);
  const jcRaw = attr(kid(pPr, 'jc'), 'val');
  const textAlign =
    jcRaw === 'center' ? 'center' : jcRaw === 'right' || jcRaw === 'end' ? 'right' : jcRaw === 'both' || jcRaw === 'distribute' ? 'justify' : null;
  const lineHeight = lineHeightFrom(pPr);

  // Numbering may come from the paragraph or its style.
  const numPr = kid(pPr, 'numPr');
  let numId = attr(kid(numPr, 'numId'), 'val');
  const ilvl = Number(attr(kid(numPr, 'ilvl'), 'val') ?? 0);
  if (!numId && styleId) numId = ctx.styles.get(styleId)?.numId ?? null;
  const list = numId && numId !== '0' ? { kind: ctx.numbering.get(numId)?.get(ilvl) ?? 'bullet', level: ilvl } : undefined;

  const inline = await inlineContent(ctx, p);
  const pBdr = kid(pPr, 'pBdr');
  if (!inline.length && pBdr && kid(pBdr, 'bottom')) return { nodes: [{ type: 'horizontalRule' }] };

  // Split at page breaks.
  const segments: JSONNode[][] = [[]];
  const breaks: number[] = [];
  for (const n of inline) {
    if (n === 'PAGEBREAK') {
      breaks.push(segments.length);
      segments.push([]);
    } else segments[segments.length - 1].push(n);
  }

  const make = (content: JSONNode[]): JSONNode => {
    if (block.type === 'codeBlock') {
      const text = content.map((c) => (c.type === 'text' ? c.text : c.type === 'hardBreak' ? '\n' : '')).join('');
      return { type: 'codeBlock', content: text ? [{ type: 'text', text }] : [] };
    }
    const attrs: Record<string, unknown> = {};
    if (textAlign) attrs.textAlign = textAlign;
    if (lineHeight && block.type !== 'heading') attrs.lineHeight = lineHeight;
    Object.assign(attrs, paraFormat(pPr, !!list));
    const para: JSONNode = {
      type: block.type === 'heading' ? 'heading' : 'paragraph',
      ...(block.type === 'heading' ? { attrs: { ...attrs, level: block.level } } : Object.keys(attrs).length ? { attrs } : {}),
      ...(content.length ? { content } : {}),
    };
    return block.type === 'blockquote' ? { type: 'blockquote', content: [para] } : para;
  };

  const nodes: JSONNode[] = [];
  segments.forEach((seg, i) => {
    if (i > 0) nodes.push({ type: 'pageBreak' });
    if (seg.length || i === 0 || i === segments.length - 1) {
      // Don't emit empty paragraphs around a lone page break.
      if (seg.length || segments.length === 1) nodes.push(make(seg));
    }
  });
  return { nodes, list };
}

async function table(ctx: Ctx, tbl: Element): Promise<JSONNode> {
  const grid = kids(kid(tbl, 'tblGrid'), 'gridCol').map((g) => Math.round(Number(attr(g, 'w') ?? 0) / 15));
  const rows: JSONNode[] = [];
  // Track the cell node currently spanning each grid column (for vertical merges).
  const openMerge: (JSONNode | null)[] = [];
  for (const tr of kids(tbl, 'tr')) {
    const cells: JSONNode[] = [];
    let col = 0;
    const isHeader = onOff(kid(kid(tr, 'trPr'), 'tblHeader'));
    for (const tc of kids(tr, 'tc')) {
      const tcPr = kid(tc, 'tcPr');
      const span = Number(attr(kid(tcPr, 'gridSpan'), 'val') ?? 1);
      const vm = kid(tcPr, 'vMerge');
      const vmVal = vm ? attr(vm, 'val') ?? 'continue' : null;
      if (vmVal === 'continue' && openMerge[col]) {
        const top = openMerge[col]!;
        top.attrs!.rowspan = (top.attrs!.rowspan as number) + 1;
        col += span;
        continue;
      }
      const content = await blocks(ctx, kids(tc));
      const widths = grid.slice(col, col + span);
      const cell: JSONNode = {
        type: isHeader ? 'tableHeader' : 'tableCell',
        attrs: { colspan: span, rowspan: 1, colwidth: widths.length && widths.every((w) => w > 0) ? widths : null },
        content: content.length ? content : [{ type: 'paragraph' }],
      };
      const shd = attr(kid(tcPr, 'shd'), 'fill');
      if (shd && /^[0-9a-f]{6}$/i.test(shd)) cell.attrs!.backgroundColor = `#${shd}`;
      for (let k = 0; k < span; k++) openMerge[col + k] = vmVal === 'restart' ? cell : null;
      cells.push(cell);
      col += span;
    }
    if (cells.length) rows.push({ type: 'tableRow', content: cells });
  }
  return { type: 'table', content: rows };
}

/** Convert a sequence of block-level OOXML elements, grouping list paragraphs into nested lists. */
async function blocks(ctx: Ctx, els: Element[]): Promise<JSONNode[]> {
  const out: JSONNode[] = [];
  // Stack of open lists: each entry is the list node and its level.
  let stack: { node: JSONNode; level: number; kind: string }[] = [];

  const closeLists = () => {
    stack = [];
  };

  for (const el of els) {
    if (el.localName === 'p') {
      const info = await paragraph(ctx, el);
      if (!info.list) {
        closeLists();
        out.push(...info.nodes);
        continue;
      }
      const { kind, level } = info.list;
      const listType = kind === 'bullet' ? 'bulletList' : 'orderedList';
      while (stack.length && (stack[stack.length - 1].level > level || (stack[stack.length - 1].level === level && stack[stack.length - 1].kind !== listType))) stack.pop();
      const item: JSONNode = { type: 'listItem', content: info.nodes.filter((n) => n.type !== 'pageBreak').map((n) => (n.type === 'heading' ? { ...n, type: 'paragraph', attrs: undefined } : n)) };
      if (!item.content!.length) item.content = [{ type: 'paragraph' }];
      const top = stack[stack.length - 1];
      if (top && top.level === level) {
        top.node.content!.push(item);
      } else {
        const list: JSONNode = { type: listType, content: [item] };
        if (top) {
          // Nest inside the last item of the parent list.
          const parentItems = top.node.content!;
          parentItems[parentItems.length - 1].content!.push(list);
        } else {
          out.push(list);
        }
        stack.push({ node: list, level, kind: listType });
      }
    } else if (el.localName === 'tbl') {
      closeLists();
      out.push(await table(ctx, el));
    } else if (el.localName === 'sdt') {
      out.push(...(await blocks(ctx, kids(kid(el, 'sdtContent')))));
    } else if (el.localName === 'customXml' || el.localName === 'ins') {
      out.push(...(await blocks(ctx, kids(el))));
    }
  }
  return out;
}

/**
 * Default header/footer of the last section, as plain text (one line per paragraph joined with
 * spaces) plus whether it contains a PAGE field. Rich content in them is reported as dropped.
 */
/** Paragraph text with PAGE / NUMPAGES fields turned into {page} / {pages} tokens. */
export function fieldText(p: Element): string {
  let out = '';
  // Complex fields: begin → instrText → separate → (result) → end.
  let state: 'none' | 'instr' | 'result' = 'none';
  let instr = '';
  const token = (i: string) => (/\bNUMPAGES\b/.test(i) ? '{pages}' : /\bPAGE\b/.test(i) ? '{page}' : null);
  const walk = (el: Element) => {
    for (const c of kids(el)) {
      if (c.localName === 'fldSimple') {
        const t = token(attr(c, 'instr') ?? '');
        out += t ?? descendants(c, 't').map((x) => x.textContent ?? '').join('');
      } else if (c.localName === 'fldChar') {
        const type = attr(c, 'fldCharType');
        if (type === 'begin') (state = 'instr'), (instr = '');
        else if (type === 'separate') {
          const t = token(instr);
          if (t) out += t;
          state = t ? 'result' : 'none';
        } else if (type === 'end') {
          if (state === 'instr') out += token(instr) ?? '';
          state = 'none';
        }
      } else if (c.localName === 'instrText') {
        if (state === 'instr') instr += c.textContent ?? '';
      } else if (c.localName === 't') {
        if (state !== 'result' && state !== 'instr') out += c.textContent ?? '';
      } else if (c.localName === 'tab') {
        out += ' ';
      } else if (c.localName === 'r' || c.localName === 'hyperlink' || c.localName === 'smartTag' || c.localName === 'ins') {
        walk(c);
      }
    }
  };
  walk(p);
  return out;
}

async function headersFooters(ctx: Ctx, body: Element | null, page: PageSetup) {
  const sects = body ? descendants(body, 'sectPr') : [];
  const sect = sects[sects.length - 1] ?? null;
  for (const kind of ['header', 'footer'] as const) {
    const refs = kids(sect).filter((e) => e.localName === `${kind}Reference`);
    const ref = refs.find((r) => (attr(r, 'type') ?? 'default') === 'default');
    if (refs.length > (ref ? 1 : 0)) ctx.dropped.add('first-page and even-page headers/footers');
    const rid = ref ? (ref.getAttribute('r:id') ?? ref.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id')) : null;
    const rel = rid ? ctx.rels.get(rid) : undefined;
    if (!rel) continue;
    const x = await readXml(ctx.zip, `word/${rel.target.replace(/^\/?word\//, '')}`);
    if (!x) continue;
    const root = x.documentElement;
    if (descendants(root, 'drawing').length || descendants(root, 'tbl').length || descendants(root, 'pict').length) ctx.dropped.add(`pictures, shapes or tables in the ${kind}`);
    const text = descendants(root, 'p')
      .map(fieldText)
      .filter((t) => t.trim())
      .join('  ')
      .trim();
    const jc = attr(kid(kid(descendants(root, 'p')[0] ?? null, 'pPr'), 'jc'), 'val');
    const align = jc === 'center' ? 'center' : jc === 'right' || jc === 'end' ? 'right' : 'left';
    if (text) page[kind] = { text, align };
  }
}

function pageSetup(body: Element | null): PageSetup {
  const sects = body ? descendants(body, 'sectPr') : [];
  const sect = sects[sects.length - 1] ?? null;
  const pgSz = kid(sect, 'pgSz');
  const pgMar = kid(sect, 'pgMar');
  const tw = (v: string | null, d: number) => (v && isFinite(Number(v)) ? Number(v) : d);
  const cols = Number(attr(kid(sect, 'cols'), 'num') ?? 1);
  const width = tw(attr(pgSz, 'w'), DEFAULT_PAGE.width);
  const height = tw(attr(pgSz, 'h'), DEFAULT_PAGE.height);
  return {
    width,
    height,
    orientation: attr(pgSz, 'orient') === 'landscape' || width > height ? 'landscape' : 'portrait',
    margins: {
      top: tw(attr(pgMar, 'top'), DEFAULT_PAGE.margins.top),
      right: tw(attr(pgMar, 'right'), DEFAULT_PAGE.margins.right),
      bottom: tw(attr(pgMar, 'bottom'), DEFAULT_PAGE.margins.bottom),
      left: tw(attr(pgMar, 'left'), DEFAULT_PAGE.margins.left),
    },
    ...(cols >= 2 && cols <= 6 ? { columns: cols } : {}),
  };
}

export async function readDocx(data: Uint8Array): Promise<DocxReadResult> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(data);
  } catch {
    throw new Error('This file is not a valid DOCX document (it is not a ZIP package). It may be an older .doc file renamed to .docx.');
  }
  const docXml = await readXml(zip, 'word/document.xml');
  if (!docXml) throw new Error('This DOCX package has no main document (word/document.xml).');
  if (docXml.getElementsByTagName('parsererror').length) throw new Error('The document XML is damaged and could not be read.');

  const ctx: Ctx = {
    zip,
    rels: await loadRels(zip),
    styles: await loadStyles(zip),
    numbering: await loadNumbering(zip),
    images: new Map(),
    dropped: new Set(),
  };
  if (zip.file('word/comments.xml')) ctx.dropped.add('comments');

  const body = kid(docXml.documentElement, 'body');
  const content = await blocks(ctx, kids(body));
  const page = pageSetup(body);
  await headersFooters(ctx, body, page);
  return {
    doc: { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] },
    page,
    dropped: [...ctx.dropped],
  };
}
