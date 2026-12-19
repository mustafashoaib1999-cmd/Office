/** Small namespace-tolerant DOM helpers for Office Open XML. */

export const NS = {
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  p: 'http://schemas.openxmlformats.org/presentationml/2006/main',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  rel: 'http://schemas.openxmlformats.org/package/2006/relationships',
  ct: 'http://schemas.openxmlformats.org/package/2006/content-types',
  mc: 'http://schemas.openxmlformats.org/markup-compatibility/2006',
  p14: 'http://schemas.microsoft.com/office/powerpoint/2010/main',
  a16: 'http://schemas.microsoft.com/office/drawing/2014/main',
};

export const REL = {
  slide: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide',
  layout: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout',
  master: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster',
  theme: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme',
  image: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
  notes: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide',
  comments: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments',
};

export const CT = {
  slide: 'application/vnd.openxmlformats-officedocument.presentationml.slide+xml',
};

export function parseXml(s: string): Document {
  const d = new DOMParser().parseFromString(s, 'application/xml');
  const err = d.getElementsByTagName('parsererror')[0];
  if (err) throw new Error('The file contains damaged XML');
  return d;
}

export function serialize(n: Node): string {
  return new XMLSerializer().serializeToString(n);
}

/** First child element with this local name. */
export function kid(el: Element | null | undefined, name: string): Element | null {
  if (!el) return null;
  for (let c = el.firstElementChild; c; c = c.nextElementSibling) if (c.localName === name) return c;
  return null;
}

export function kids(el: Element | null | undefined, name?: string): Element[] {
  const out: Element[] = [];
  if (!el) return out;
  for (let c = el.firstElementChild; c; c = c.nextElementSibling) if (!name || c.localName === name) out.push(c);
  return out;
}

/** Follow a path of local names: path(sp, 'spPr', 'xfrm', 'off'). */
export function path(el: Element | null | undefined, ...names: string[]): Element | null {
  let cur: Element | null | undefined = el;
  for (const n of names) cur = kid(cur, n);
  return cur ?? null;
}

/** First descendant with this local name. */
export function find(el: Element | Document | null | undefined, name: string): Element | null {
  if (!el) return null;
  const all = (el as Element).getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) if (all[i].localName === name) return all[i];
  return null;
}

export function findAll(el: Element | Document | null | undefined, name: string): Element[] {
  if (!el) return [];
  return Array.from((el as Element).getElementsByTagName('*')).filter((e) => e.localName === name);
}

export function attr(el: Element | null | undefined, name: string): string | null {
  if (!el) return null;
  return el.getAttribute(name);
}

/** r:id style attribute regardless of prefix. */
export function rAttr(el: Element | null | undefined, name: string): string | null {
  if (!el) return null;
  return el.getAttributeNS(NS.r, name) || el.getAttribute(`r:${name}`);
}

export function num(el: Element | null | undefined, name: string, def?: number): number | undefined {
  const v = attr(el, name);
  if (v === null || v === '') return def;
  const n = Number(v);
  return Number.isFinite(n) ? n : def;
}

export function bool(el: Element | null | undefined, name: string): boolean | undefined {
  const v = attr(el, name);
  if (v === null) return undefined;
  return v === '1' || v === 'true' || v === 'on';
}

export const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

/** Resolve a relationship target against the directory of the part that owns it. */
export function resolveTarget(from: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = from.split('/');
  parts.pop();
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

/** Relative target from one part to another ("ppt/slides/slide1.xml" → "../media/x.png"). */
export function relativeTarget(from: string, to: string): string {
  const a = from.split('/');
  a.pop();
  const b = to.split('/');
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/');
}

export const relsPath = (part: string) => {
  const i = part.lastIndexOf('/');
  return `${part.slice(0, i)}/_rels/${part.slice(i + 1)}.rels`;
};

export interface Rel {
  id: string;
  type: string;
  target: string;
  /** Resolved package path (for internal targets). */
  path: string;
  external: boolean;
}

export function parseRels(xml: string | null, owner: string): Rel[] {
  if (!xml) return [];
  const d = parseXml(xml);
  return Array.from(d.getElementsByTagName('*'))
    .filter((e) => e.localName === 'Relationship')
    .map((e) => {
      const external = e.getAttribute('TargetMode') === 'External';
      const target = e.getAttribute('Target') ?? '';
      return { id: e.getAttribute('Id') ?? '', type: e.getAttribute('Type') ?? '', target, external, path: external ? target : resolveTarget(owner, target) };
    });
}

export function relsXml(rels: { id: string; type: string; target: string; external?: boolean }[]): string {
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="${NS.rel}">` +
    rels.map((r) => `<Relationship Id="${esc(r.id)}" Type="${esc(r.type)}" Target="${esc(r.target)}"${r.external ? ' TargetMode="External"' : ''}/>`).join('') +
    '</Relationships>'
  );
}

export const MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml',
  webp: 'image/webp', tif: 'image/tiff', tiff: 'image/tiff', emf: 'image/x-emf', wmf: 'image/x-wmf',
};

export const extOf = (p: string) => (p.split('.').pop() ?? '').toLowerCase();
