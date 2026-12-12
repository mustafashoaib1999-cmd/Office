/**
 * Docs editor JSON → DOCX, using the `docx` library (MIT).
 * Mirrors read.ts so documents round-trip: Title/Heading styles, run formatting,
 * alignment, line spacing, nested lists, tables with merges, images, links,
 * page breaks, horizontal rules, quotes, code blocks and page setup.
 */
import {
  AlignmentType, BorderStyle, Document, ExternalHyperlink, HeadingLevel, ImageRun, LevelFormat, Packer, PageBreak,
  PageOrientation, Paragraph, ShadingType, Tab, Table, TableCell, TableRow, TextRun, WidthType,
  type IRunOptions, type ParagraphChild, Header, Footer, PageNumber,
} from 'docx';
import type { JSONMark, JSONNode } from './read';
import type { HeaderFooter, PageSetup } from '../pageSetup';

/** Header/footer text with {page} / {pages} turned into Word page-number fields. */
function headerFooterParagraph(h: HeaderFooter): Paragraph {
  const parts = h.text.split(/(\{page\}|\{pages\})/);
  const children = parts
    .filter((p) => p)
    .map((p) =>
      p === '{page}'
        ? new TextRun({ children: [PageNumber.CURRENT] })
        : p === '{pages}'
          ? new TextRun({ children: [PageNumber.TOTAL_PAGES] })
          : new TextRun(p),
    );
  return new Paragraph({ alignment: ALIGN[h.align] ?? AlignmentType.LEFT, children });
}
import { dataUrlToBytes, imageSize } from './imageSize';

const ALIGN: Record<string, (typeof AlignmentType)[keyof typeof AlignmentType]> = {
  left: AlignmentType.LEFT,
  center: AlignmentType.CENTER,
  right: AlignmentType.RIGHT,
  justify: AlignmentType.JUSTIFIED,
};
const HEADING = [HeadingLevel.TITLE, HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3];
const BULLETS = ['•', '◦', '▪'];

const hex = (c: unknown): string | undefined => {
  if (typeof c !== 'string') return undefined;
  const m = /^#?([0-9a-f]{6})$/i.exec(c.trim());
  if (m) return m[1].toUpperCase();
  const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/i.exec(c);
  return rgb ? rgb.slice(1, 4).map((v) => Number(v).toString(16).padStart(2, '0')).join('').toUpperCase() : undefined;
};

function ptSize(v: unknown): number | undefined {
  if (typeof v !== 'string') return undefined;
  const n = parseFloat(v);
  if (!isFinite(n) || n <= 0) return undefined;
  if (v.endsWith('px')) return Math.round(n * 0.75 * 2);
  return Math.round(n * 2); // pt → half-points
}

function runOptions(marks: JSONMark[] = []): IRunOptions {
  const o: Record<string, unknown> = {};
  for (const m of marks) {
    const a = m.attrs ?? {};
    switch (m.type) {
      case 'bold': o.bold = true; break;
      case 'italic': o.italics = true; break;
      case 'underline': o.underline = {}; break;
      case 'strike': o.strike = true; break;
      case 'superscript': o.superScript = true; break;
      case 'subscript': o.subScript = true; break;
      case 'code': o.font = 'Consolas'; break;
      case 'highlight': {
        const f = hex(a.color) ?? 'FFFF00';
        o.shading = { type: ShadingType.CLEAR, fill: f, color: 'auto' };
        break;
      }
      case 'textStyle': {
        const c = hex(a.color);
        if (c) o.color = c;
        const s = ptSize(a.fontSize);
        if (s) o.size = s;
        if (typeof a.fontFamily === 'string' && a.fontFamily) o.font = a.fontFamily.split(',')[0].replace(/["']/g, '').trim();
        break;
      }
      case 'link':
        o.style = 'Hyperlink';
        break;
    }
  }
  return o as IRunOptions;
}

function imageRun(node: JSONNode, maxWidthPx: number): ImageRun | null {
  const src = node.attrs?.src;
  if (typeof src !== 'string') return null;
  const decoded = dataUrlToBytes(src);
  if (!decoded) return null; // remote images are not embedded
  const info = imageSize(decoded.bytes);
  if (!info) return null;
  let w = Number(node.attrs?.width) || info.width;
  let h = Number(node.attrs?.height) || (info.height * w) / info.width;
  if (w > maxWidthPx) {
    h = (h * maxWidthPx) / w;
    w = maxWidthPx;
  }
  return new ImageRun({
    type: info.type,
    data: decoded.bytes,
    transformation: { width: Math.round(w), height: Math.round(h) },
    altText: node.attrs?.alt ? { name: String(node.attrs.alt), description: String(node.attrs.alt), title: String(node.attrs.alt) } : undefined,
  });
}

interface WriteCtx {
  maxImagePx: number;
}

function inlineChildren(nodes: JSONNode[] = [], ctx: WriteCtx): ParagraphChild[] {
  const out: ParagraphChild[] = [];
  for (const n of nodes) {
    if (n.type === 'text') {
      const opts = runOptions(n.marks);
      const link = n.marks?.find((m) => m.type === 'link');
      // Tabs become real tab characters.
      const parts = (n.text ?? '').split('\t');
      const runs = parts.flatMap((t, i) => [
        ...(i > 0 ? [new TextRun({ ...opts, children: [new Tab()] })] : []),
        ...(t ? [new TextRun({ ...opts, text: t })] : []),
      ]);
      if (link && typeof link.attrs?.href === 'string') out.push(new ExternalHyperlink({ link: link.attrs.href, children: runs }));
      else out.push(...runs);
    } else if (n.type === 'hardBreak') {
      out.push(new TextRun({ break: 1 }));
    } else if (n.type === 'image') {
      const img = imageRun(n, ctx.maxImagePx);
      if (img) out.push(img);
    }
  }
  return out;
}

function paragraphProps(n: JSONNode) {
  const a = n.attrs ?? {};
  const props: Record<string, unknown> = {};
  if (typeof a.textAlign === 'string' && ALIGN[a.textAlign]) props.alignment = ALIGN[a.textAlign];
  const lh = parseFloat(String(a.lineHeight ?? ''));
  const spacing: Record<string, number> = {};
  if (isFinite(lh) && lh > 0) spacing.line = Math.round(lh * 240);
  const pt = (v: unknown) => (typeof v === 'number' && isFinite(v) ? v : null);
  if (pt(a.spaceBefore) != null) spacing.before = Math.round(pt(a.spaceBefore)! * 20);
  if (pt(a.spaceAfter) != null) spacing.after = Math.round(pt(a.spaceAfter)! * 20);
  if (Object.keys(spacing).length) props.spacing = spacing;
  const indent: Record<string, number> = {};
  if (pt(a.indentLeft)) indent.left = Math.round(pt(a.indentLeft)! * 15);
  if (pt(a.indentRight)) indent.right = Math.round(pt(a.indentRight)! * 15);
  const first = pt(a.firstLine);
  if (first && first > 0) indent.firstLine = Math.round(first * 15);
  if (first && first < 0) indent.hanging = Math.round(-first * 15);
  if (Object.keys(indent).length) props.indent = indent;
  if (typeof a.shading === 'string' && /^#[0-9a-f]{6}$/i.test(a.shading)) {
    props.shading = { type: ShadingType.CLEAR, fill: a.shading.slice(1).toUpperCase(), color: 'auto' };
  }
  if (a.border) {
    const b = { style: BorderStyle.SINGLE, size: 6, color: '444444', space: 4 };
    props.border = { top: b, bottom: b, left: b, right: b };
  }
  return props;
}

function blockToDocx(n: JSONNode, ctx: WriteCtx, list?: { ref: string; level: number }): (Paragraph | Table)[] {
  switch (n.type) {
    case 'paragraph':
      return [
        new Paragraph({
          ...paragraphProps(n),
          children: inlineChildren(n.content, ctx),
          ...(list ? { numbering: { reference: list.ref, level: list.level } } : {}),
        }),
      ];
    case 'heading': {
      const level = Math.min(4, Math.max(1, Number(n.attrs?.level ?? 1)));
      return [new Paragraph({ ...paragraphProps(n), heading: HEADING[level - 1], children: inlineChildren(n.content, ctx) })];
    }
    case 'blockquote':
      return (n.content ?? []).flatMap((c) =>
        c.type === 'paragraph'
          ? [new Paragraph({ ...paragraphProps(c), style: 'Quote', children: inlineChildren(c.content, ctx) })]
          : blockToDocx(c, ctx),
      );
    case 'codeBlock': {
      const lines = (n.content ?? []).map((c) => c.text ?? '').join('').split('\n');
      return lines.map((l) => new Paragraph({ style: 'Code', children: [new TextRun({ text: l })] }));
    }
    case 'horizontalRule':
      return [new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'auto', space: 1 } }, children: [] })];
    case 'pageBreak':
      return [new Paragraph({ children: [new PageBreak()] })];
    case 'bulletList':
    case 'orderedList': {
      const ref = n.type === 'bulletList' ? 'bullets' : 'numbers';
      const level = list ? list.level + 1 : 0;
      return (n.content ?? []).flatMap((item) =>
        (item.content ?? []).flatMap((child) =>
          child.type === 'bulletList' || child.type === 'orderedList'
            ? blockToDocx(child, ctx, { ref, level })
            : blockToDocx(child, ctx, child.type === 'paragraph' ? { ref, level: Math.min(level, 8) } : undefined),
        ),
      );
    }
    case 'table':
      return [tableToDocx(n, ctx)];
    default:
      return n.content ? n.content.flatMap((c) => blockToDocx(c, ctx)) : [];
  }
}

function tableToDocx(n: JSONNode, ctx: WriteCtx): Table {
  const rows = n.content ?? [];
  // Column widths from the first row (colwidth is in px).
  const widths: number[] = [];
  for (const cell of rows[0]?.content ?? []) {
    const span = Number(cell.attrs?.colspan ?? 1);
    const cw = cell.attrs?.colwidth as number[] | null;
    for (let k = 0; k < span; k++) widths.push(cw?.[k] ?? 0);
  }
  const total = widths.reduce((a, b) => a + b, 0);
  const usable = ctx.maxImagePx * 15;
  const colTwips = widths.map((w) => (total ? Math.round(w * 15) : Math.round(usable / Math.max(1, widths.length))));

  return new Table({
    width: { size: total ? Math.round(total * 15) : usable, type: WidthType.DXA },
    columnWidths: colTwips,
    rows: rows.map(
      (r) =>
        new TableRow({
          tableHeader: (r.content ?? []).every((c) => c.type === 'tableHeader'),
          children: (r.content ?? []).map((c) => {
            const bg = hex(c.attrs?.backgroundColor);
            const content = (c.content ?? []).flatMap((b) => blockToDocx(b, { maxImagePx: ctx.maxImagePx / 2 }));
            return new TableCell({
              columnSpan: Number(c.attrs?.colspan ?? 1),
              rowSpan: Number(c.attrs?.rowspan ?? 1),
              ...(bg ? { shading: { type: ShadingType.CLEAR, fill: bg, color: 'auto' } } : {}),
              children: content.length ? content : [new Paragraph({})],
            });
          }),
        }),
    ),
  });
}

export async function writeDocx(doc: JSONNode, page: PageSetup, title = 'Document'): Promise<Uint8Array> {
  const contentWidthPx = (page.width - page.margins.left - page.margins.right) / 15;
  const ctx: WriteCtx = { maxImagePx: contentWidthPx };
  const children = (doc.content ?? []).flatMap((b) => blockToDocx(b, ctx));
  const levels = (format: 'bullet' | 'decimal') =>
    Array.from({ length: 9 }, (_, level) => ({
      level,
      format: format === 'bullet' ? LevelFormat.BULLET : [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN][level % 3],
      text: format === 'bullet' ? BULLETS[level % 3] : `%${level + 1}.`,
      alignment: AlignmentType.LEFT,
      style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
    }));

  const d = new Document({
    title,
    creator: 'Tessera Office',
    styles: {
      default: {
        document: { run: { font: 'Calibri', size: 22 }, paragraph: { spacing: { after: 160, line: 276 } } },
        title: { run: { size: 52, color: '17365D' } },
        heading1: { run: { size: 32, bold: true, color: '2B579A' }, paragraph: { spacing: { before: 280, after: 120 } } },
        heading2: { run: { size: 26, bold: true, color: '2B579A' }, paragraph: { spacing: { before: 240, after: 80 } } },
        heading3: { run: { size: 22, bold: true, italics: true, color: '2B579A' }, paragraph: { spacing: { before: 200, after: 80 } } },
        hyperlink: { run: { color: '0563C1', underline: {} } },
      },
      paragraphStyles: [
        { id: 'Quote', name: 'Quote', basedOn: 'Normal', next: 'Normal', run: { italics: true, color: '404040' }, paragraph: { indent: { left: 864, right: 864 } } },
        { id: 'Code', name: 'Code', basedOn: 'Normal', run: { font: 'Consolas', size: 20 }, paragraph: { spacing: { after: 0, line: 240 } } },
      ],
    },
    numbering: {
      config: [
        { reference: 'bullets', levels: levels('bullet') },
        { reference: 'numbers', levels: levels('decimal') },
      ],
    },
    sections: [
      {
        properties: {
          page: {
            size: {
              width: Math.min(page.width, page.height),
              height: Math.max(page.width, page.height),
              orientation: page.orientation === 'landscape' ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT,
            },
            margin: page.margins,
          },
          ...(page.columns && page.columns > 1 ? { column: { count: page.columns, space: 720, equalWidth: true } } : {}),
        },
        headers: page.header ? { default: new Header({ children: [headerFooterParagraph(page.header)] }) } : undefined,
        footers: page.footer ? { default: new Footer({ children: [headerFooterParagraph(page.footer)] }) } : undefined,
        children: children.length ? children : [new Paragraph({})],
      },
    ],
  });
  return new Uint8Array(await Packer.toArrayBuffer(d));
}
