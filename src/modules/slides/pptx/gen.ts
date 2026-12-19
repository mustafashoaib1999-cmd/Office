/**
 * Element → PresentationML. Elements that came from a file are patched in place (their
 * original XML is the starting point), so effects, 3-D settings and extensions the editor
 * does not know about survive an edit.
 */
import type { Anim, Background, Cell, Color, Elem, Fill, GroupElem, ImageElem, Line, Para, RawElem, Run, ShapeElem, TableElem, TextBody, Transition } from '../model';
import { EMU } from '../model';
import { NS, esc, kid, kids, parseXml, serialize, find, findAll } from './xml';

const DECL = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"`;
const emu = (v: number) => Math.round(v * EMU);

export interface GenCtx {
  /** Relationship id for a media key in the slide being written. */
  rel(media: string): string;
  /** Next free cNvPr id. */
  nid(e: Elem): number;
}

/** Parse a fragment written with a:, p:, r: prefixes. */
export function frag(xml: string): Element {
  return parseXml(`<w ${DECL} xmlns:mc="${NS.mc}" xmlns:p14="${NS.p14}">${xml}</w>`).documentElement.firstElementChild!;
}

function el(doc: Document, name: string): Element {
  const [pfx, local] = name.split(':');
  const ns = pfx === 'a' ? NS.a : pfx === 'p' ? NS.p : NS.r;
  void local;
  return doc.createElementNS(ns, name);
}

/** Insert `node` into `parent` before the first child whose local name is in `before`. */
function insertOrdered(parent: Element, node: Element, before: string[]) {
  const ref = kids(parent).find((c) => before.includes(c.localName));
  parent.insertBefore(parent.ownerDocument.importNode(node, true), ref ?? null);
}

function replaceKid(parent: Element, names: string[], node: Element | null, before: string[]) {
  for (const c of kids(parent)) if (names.includes(c.localName)) parent.removeChild(c);
  if (node) insertOrdered(parent, node, before);
}

/* ------------------------------------------------------------------ colours & fills */

export function colorXml(c: Color): string {
  const [base, ...mods] = c.split('/');
  const inner = mods.map((m) => {
    const [k, v] = m.split(':');
    return `<a:${k} val="${esc(v)}"/>`;
  }).join('');
  if (base.startsWith('#')) return `<a:srgbClr val="${base.slice(1).toUpperCase()}">${inner}</a:srgbClr>`;
  return `<a:schemeClr val="${esc(base)}">${inner}</a:schemeClr>`;
}

export function fillXml(f: Fill | Background, g: GenCtx): string {
  switch (f.type) {
    case 'none':
      return '<a:noFill/>';
    case 'solid':
      return `<a:solidFill>${colorXml(f.color)}</a:solidFill>`;
    case 'grad':
      return `<a:gradFill rotWithShape="1"><a:gsLst>${f.stops.map((s) => `<a:gs pos="${Math.round(s.pos * 100000)}">${colorXml(s.color)}</a:gs>`).join('')}</a:gsLst><a:lin ang="${Math.round(f.angle * 60000)}" scaled="0"/></a:gradFill>`;
    case 'image':
      return `<a:blipFill dpi="0" rotWithShape="1"><a:blip r:embed="${g.rel(f.media)}"/><a:srcRect/><a:stretch><a:fillRect/></a:stretch></a:blipFill>`;
  }
}

const FILL_NAMES = ['noFill', 'solidFill', 'gradFill', 'blipFill', 'pattFill', 'grpFill'];
/** spPr children that come after the fill. */
const AFTER_FILL_SP = ['ln', 'effectLst', 'effectDag', 'scene3d', 'sp3d', 'extLst'];

function patchLine(spPr: Element, l: Line | undefined) {
  let ln = kid(spPr, 'ln');
  if (!l) return;
  if (!ln) {
    ln = el(spPr.ownerDocument, 'a:ln');
    insertOrdered(spPr, ln, ['effectLst', 'effectDag', 'scene3d', 'sp3d', 'extLst']);
    ln = kid(spPr, 'ln')!;
  }
  if (l.w !== undefined) ln.setAttribute('w', String(emu(l.w)));
  const after = ['prstDash', 'custDash', 'round', 'bevel', 'miter', 'headEnd', 'tailEnd', 'extLst'];
  if (l.color === null) replaceKid(ln, ['noFill', 'solidFill', 'gradFill', 'pattFill'], frag('<a:noFill/>'), after);
  else if (l.color) replaceKid(ln, ['noFill', 'solidFill', 'gradFill', 'pattFill'], frag(`<a:solidFill>${colorXml(l.color)}</a:solidFill>`), after);
  if (l.dash) replaceKid(ln, ['prstDash', 'custDash'], frag(`<a:prstDash val="${l.dash}"/>`), ['round', 'bevel', 'miter', 'headEnd', 'tailEnd', 'extLst']);
  if (l.head) replaceKid(ln, ['headEnd'], l.head === 'none' ? null : frag(`<a:headEnd type="${l.head}"/>`), ['tailEnd', 'extLst']);
  if (l.tail) replaceKid(ln, ['tailEnd'], l.tail === 'none' ? null : frag(`<a:tailEnd type="${l.tail}"/>`), ['extLst']);
}

/* ------------------------------------------------------------------ text */

const RPR_AFTER_FILL = ['effectLst', 'effectDag', 'highlight', 'uLnTx', 'uLn', 'uFillTx', 'uFill', 'latin', 'ea', 'cs', 'sym', 'hlinkClick', 'hlinkMouseOver', 'rtl', 'extLst'];
const RPR_AFTER_LATIN = ['ea', 'cs', 'sym', 'hlinkClick', 'hlinkMouseOver', 'rtl', 'extLst'];

function setAttr(e: Element, k: string, v: string | undefined) {
  if (v === undefined) e.removeAttribute(k);
  else e.setAttribute(k, v);
}

function rPr(r: Partial<Run>, tag = 'a:rPr'): Element {
  const e = r.x ? frag(r.x) : frag(`<${tag} lang="en-US" dirty="0"/>`);
  setAttr(e, 'b', r.b === undefined ? undefined : r.b ? '1' : '0');
  setAttr(e, 'i', r.i === undefined ? undefined : r.i ? '1' : '0');
  setAttr(e, 'u', r.u === undefined ? undefined : r.u ? (e.getAttribute('u') && e.getAttribute('u') !== 'none' ? e.getAttribute('u')! : 'sng') : 'none');
  setAttr(e, 'strike', r.s === undefined ? undefined : r.s ? 'sngStrike' : 'noStrike');
  setAttr(e, 'sz', r.sz === undefined ? undefined : String(Math.round(r.sz * 100)));
  replaceKid(e, ['noFill', 'solidFill', 'gradFill', 'pattFill'], r.color ? frag(`<a:solidFill>${colorXml(r.color)}</a:solidFill>`) : null, RPR_AFTER_FILL);
  if (r.font) replaceKid(e, ['latin'], frag(`<a:latin typeface="${esc(r.font)}"/>`), RPR_AFTER_LATIN);
  else replaceKid(e, ['latin'], null, RPR_AFTER_LATIN);
  return e;
}

const PPR_AFTER_BU = ['tabLst', 'defRPr', 'extLst'];

function pPr(p: Para): Element | null {
  const e = p.x ? frag(p.x) : frag('<a:pPr/>');
  setAttr(e, 'lvl', p.lvl ? String(p.lvl) : undefined);
  setAttr(e, 'algn', p.algn);
  if (p.st?.marL !== undefined) e.setAttribute('marL', String(emu(p.st.marL)));
  if (p.st?.indent !== undefined) e.setAttribute('indent', String(emu(p.st.indent)));
  const bu = p.bu === 'none' ? frag('<a:buNone/>') : p.bu === 'char' ? frag(`<a:buChar char="${esc(p.buChar || '•')}"/>`) : p.bu === 'num' ? frag(`<a:buAutoNum type="${esc(p.numType || 'arabicPeriod')}"/>`) : null;
  replaceKid(e, ['buNone', 'buChar', 'buAutoNum', 'buBlip'], bu, PPR_AFTER_BU);
  if (p.bu === 'char' && !kid(e, 'buFont') && !kid(e, 'buFontTx')) insertOrdered(e, frag('<a:buFont typeface="Arial"/>'), ['buNone', 'buAutoNum', 'buChar', 'buBlip', ...PPR_AFTER_BU]);
  if (p.bu !== 'char' && p.bu !== 'num') replaceKid(e, ['buFont'], null, []);
  return e.attributes.length || e.firstElementChild ? e : null;
}

export function bodyXml(t: TextBody | undefined, tag: 'p:txBody' | 'a:txBody' = 'p:txBody'): string {
  const body = t ?? { paras: [{ runs: [] }] };
  const bp = body.bodyX ? frag(body.bodyX) : frag(tag === 'a:txBody' ? '<a:bodyPr/>' : '<a:bodyPr wrap="square" rtlCol="0"><a:spAutoFit/></a:bodyPr>');
  setAttr(bp, 'anchor', body.anchor);
  if (body.inset) ['lIns', 'tIns', 'rIns', 'bIns'].forEach((k, i) => bp.setAttribute(k, String(emu(body.inset![i]))));
  if (body.wrap === false) bp.setAttribute('wrap', 'none');
  const paras = (body.paras.length ? body.paras : [{ runs: [] } as Para]).map((p) => {
    const pp = pPr(p);
    const runs = p.runs
      .map((r) => {
        if (r.br) return `<a:br>${serialize(rPr({ ...r, x: undefined }))}</a:br>`;
        const rp = serialize(rPr(r));
        if (r.fld) return `<a:fld id="{${fldId(r.fld)}}" type="${esc(r.fld)}">${rp}<a:t>${esc(r.t)}</a:t></a:fld>`;
        return `<a:r>${rp}<a:t>${esc(r.t)}</a:t></a:r>`;
      })
      .join('');
    const last = p.runs[p.runs.length - 1];
    const endSz = p.endSz ?? last?.sz;
    return `<a:p>${pp ? serialize(pp) : ''}${runs}<a:endParaRPr lang="en-US"${endSz ? ` sz="${Math.round(endSz * 100)}"` : ''} dirty="0"/></a:p>`;
  });
  return `<${tag}>${serialize(bp)}${body.lstX ?? '<a:lstStyle/>'}${paras.join('')}</${tag}>`;
}

function fldId(type: string): string {
  // Stable GUID-like id per field type (PowerPoint only needs it to be well-formed).
  let h = 0;
  for (const c of type) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const x = h.toString(16).padStart(8, '0').toUpperCase();
  return `${x}-0000-4000-8000-00000000${x.slice(0, 4)}`;
}

/* ------------------------------------------------------------------ frames */

export interface Frame {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** Slide space → the coordinate space of the enclosing group. */
export type Inv = (f: Frame) => Frame;
export const noInv: Inv = (f) => f;

function xfrmXml(e: Elem, inv: Inv, tag = 'a:xfrm', child?: Frame): string {
  const f = inv({ x: e.x, y: e.y, w: e.w, h: e.h });
  const attrs = `${e.rot ? ` rot="${Math.round(e.rot * 60000)}"` : ''}${e.flipH ? ' flipH="1"' : ''}${e.flipV ? ' flipV="1"' : ''}`;
  const ch = child ? `<a:chOff x="${emu(child.x)}" y="${emu(child.y)}"/><a:chExt cx="${emu(child.w)}" cy="${emu(child.h)}"/>` : '';
  return `<${tag}${attrs}><a:off x="${emu(f.x)}" y="${emu(f.y)}"/><a:ext cx="${emu(f.w)}" cy="${emu(f.h)}"/>${ch}</${tag}>`;
}

function patchNv(root: Element, e: Elem, g: GenCtx) {
  const nv = kids(root).find((k) => k.localName.startsWith('nv'));
  const c = kid(nv, 'cNvPr');
  if (!c) return;
  c.setAttribute('id', String(g.nid(e)));
  if (e.name) c.setAttribute('name', e.name);
  setAttr(c, 'hidden', e.hidden ? '1' : undefined);
  if (e.kind === 'image' && e.descr !== undefined) c.setAttribute('descr', e.descr);
}

/* ------------------------------------------------------------------ elements */

function shapeXml(s: ShapeElem, g: GenCtx, inv: Inv): string {
  const tag = s.cxn ? 'p:cxnSp' : 'p:sp';
  const skeleton = s.cxn
    ? `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="0" name="Connector"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr/></p:cxnSp>`
    : `<p:sp><p:nvSpPr><p:cNvPr id="0" name="${s.txBox ? 'TextBox' : 'Shape'}"/><p:cNvSpPr${s.txBox ? ' txBox="1"' : ''}/><p:nvPr>${s.ph ? `<p:ph${s.ph.type !== 'obj' ? ` type="${s.ph.type}"` : ''}${s.ph.idx !== undefined ? ` idx="${s.ph.idx}"` : ''}/>` : ''}</p:nvPr></p:nvSpPr><p:spPr/></p:sp>`;
  const root = frag(s.xml ?? skeleton);
  void tag;
  patchNv(root, s, g);
  const spPr = kid(root, 'spPr')!;
  replaceKid(spPr, ['xfrm'], frag(xfrmXml(s, inv)), ['custGeom', 'prstGeom', ...FILL_NAMES, ...AFTER_FILL_SP]);
  if (s.geom !== 'custom') {
    const adj = s.adj ? Object.entries(s.adj).map(([k, v]) => `<a:gd name="${esc(k)}" fmla="val ${Math.round(v)}"/>`).join('') : '';
    replaceKid(spPr, ['prstGeom', 'custGeom'], frag(`<a:prstGeom prst="${esc(s.geom)}"><a:avLst>${adj}</a:avLst></a:prstGeom>`), [...FILL_NAMES, ...AFTER_FILL_SP]);
  }
  if (s.fill) replaceKid(spPr, FILL_NAMES, frag(fillXml(s.fill, g)), AFTER_FILL_SP);
  patchLine(spPr, s.line);
  // Text: shapes (not connectors) always carry a body once they have text.
  if (!s.cxn && (s.text || kid(root, 'txBody'))) {
    replaceKid(root, ['txBody'], frag(bodyXml(s.text)), ['extLst']);
  }
  return serialize(root);
}

function imageXml(im: ImageElem, g: GenCtx, inv: Inv): string {
  const skeleton = `<p:pic><p:nvPicPr><p:cNvPr id="0" name="Picture"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed=""/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
  const root = frag(im.xml ?? skeleton);
  patchNv(root, im, g);
  const bf = kid(root, 'blipFill')!;
  const blip = kid(bf, 'blip');
  if (blip && im.media) blip.setAttributeNS(NS.r, 'r:embed', g.rel(im.media));
  const c = im.crop;
  replaceKid(bf, ['srcRect'], c && (c.l || c.t || c.r || c.b) ? frag(`<a:srcRect${(['l', 't', 'r', 'b'] as const).map((k) => (c[k] ? ` ${k}="${Math.round(c[k] * 100000)}"` : '')).join('')}/>`) : null, ['tile', 'stretch']);
  const spPr = kid(root, 'spPr')!;
  replaceKid(spPr, ['xfrm'], frag(xfrmXml(im, inv)), ['custGeom', 'prstGeom', ...FILL_NAMES, ...AFTER_FILL_SP]);
  patchLine(spPr, im.line);
  return serialize(root);
}

const TCPR_AFTER_FILL = ['headers', 'extLst'];

function cellXml(c: Cell, g: GenCtx): string {
  const attrs = `${c.span ? ` gridSpan="${c.span}"` : ''}${c.rowSpan ? ` rowSpan="${c.rowSpan}"` : ''}${c.hMerge ? ' hMerge="1"' : ''}${c.vMerge ? ' vMerge="1"' : ''}`;
  const pr = c.x ? frag(c.x) : frag('<a:tcPr/>');
  setAttr(pr, 'anchor', c.text.anchor);
  if (c.fill) replaceKid(pr, FILL_NAMES, frag(fillXml(c.fill, g)), TCPR_AFTER_FILL);
  const text = { ...c.text, anchor: undefined };
  return `<a:tc${attrs}>${bodyXml(text, 'a:txBody')}${serialize(pr)}</a:tc>`;
}

function tableXml(t: TableElem, g: GenCtx, inv: Inv): string {
  const skeleton = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="0" name="Table"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"/></a:graphic></p:graphicFrame>`;
  const root = frag(t.xml ?? skeleton);
  patchNv(root, t, g);
  replaceKid(root, ['xfrm'], frag(xfrmXml(t, inv, 'p:xfrm')), ['graphic']);
  const tp = t.tblX ? frag(t.tblX) : frag(`<a:tblPr/>`);
  setAttr(tp, 'firstRow', t.firstRow ? '1' : undefined);
  setAttr(tp, 'bandRow', t.bandRow ? '1' : undefined);
  if (t.styleId && !kid(tp, 'tableStyleId')) tp.appendChild(tp.ownerDocument.importNode(frag(`<a:tableStyleId>${esc(t.styleId)}</a:tableStyleId>`), true));
  const grid = `<a:tblGrid>${t.cols.map((w) => `<a:gridCol w="${emu(w)}"/>`).join('')}</a:tblGrid>`;
  const rows = t.rows.map((r) => `<a:tr h="${emu(r.h)}">${r.cells.map((c) => cellXml(c, g)).join('')}</a:tr>`).join('');
  const gd = find(root, 'graphicData')!;
  while (gd.firstChild) gd.removeChild(gd.firstChild);
  gd.appendChild(gd.ownerDocument.importNode(frag(`<a:tbl>${serialize(tp)}${grid}${rows}</a:tbl>`), true));
  return serialize(root);
}

function groupXml(gr: GroupElem, g: GenCtx, inv: Inv, keep: (e: Elem) => boolean, verbatim: boolean): string {
  const orig = gr.xml ? frag(gr.xml) : null;
  const ox = orig ? kid(kid(orig, 'grpSpPr'), 'xfrm') : null;
  const own = inv({ x: gr.x, y: gr.y, w: gr.w, h: gr.h });
  let grpSpPr: string;
  let childInv: Inv;
  let childVerbatim = false;
  const val = (e: Element | null, k: string) => Number(e?.getAttribute(k) ?? 0) / EMU;
  if (ox) {
    const off = kid(ox, 'off'), ext = kid(ox, 'ext'), co = kid(ox, 'chOff'), ce = kid(ox, 'chExt');
    const O = { x: val(off, 'x'), y: val(off, 'y'), w: val(ext, 'cx'), h: val(ext, 'cy') };
    const C = { x: val(co, 'x'), y: val(co, 'y'), w: val(ce, 'cx') || O.w, h: val(ce, 'cy') || O.h };
    const same = Math.abs(O.x - own.x) < 0.01 && Math.abs(O.y - own.y) < 0.01 && Math.abs(O.w - own.w) < 0.01 && Math.abs(O.h - own.h) < 0.01;
    if (same) {
      // The group frame is untouched: keep its child coordinate space.
      grpSpPr = serialize(kid(orig!, 'grpSpPr')!);
      const sx = O.w ? C.w / O.w : 1, sy = O.h ? C.h / O.h : 1;
      childInv = (f) => {
        const p = inv(f);
        return { x: C.x + (p.x - O.x) * sx, y: C.y + (p.y - O.y) * sy, w: p.w * sx, h: p.h * sy };
      };
      childVerbatim = verbatim;
    }
  }
  if (!grpSpPr!) {
    grpSpPr = `<p:grpSpPr>${xfrmXml({ ...gr, ...own } as Elem, noInv, 'a:xfrm', own)}</p:grpSpPr>`;
    childInv = (f) => inv(f);
  }
  const nv = orig ? serialize(kids(orig).find((k) => k.localName === 'nvGrpSpPr')!) : `<p:nvGrpSpPr><p:cNvPr id="0" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>`;
  const nvEl = frag(nv);
  kid(nvEl, 'cNvPr')!.setAttribute('id', String(g.nid(gr)));
  const children = gr.children.map((ch) => elemXml(ch, g, childInv!, keep, childVerbatim)).join('');
  return `<p:grpSp>${serialize(nvEl)}${grpSpPr}${children}</p:grpSp>`;
}

/** Raw content (charts, video…): its XML, with the frame updated if it was moved. */
function rawXml(r: RawElem, g: GenCtx, inv: Inv): string {
  if (!r.xml) return '';
  const root = frag(r.xml);
  const f = inv({ x: r.x, y: r.y, w: r.w, h: r.h });
  const frames: Element[] = [];
  const collect = (n: Element) => {
    if (n.localName === 'graphicFrame') {
      const x = kid(n, 'xfrm');
      if (x) frames.push(x);
    } else if (n.localName === 'AlternateContent') {
      for (const b of kids(n)) for (const c of kids(b)) collect(c);
    } else {
      const x = kid(kid(n, 'spPr') ?? kid(n, 'grpSpPr'), 'xfrm');
      if (x) frames.push(x);
    }
  };
  collect(root);
  for (const x of frames) {
    const off = kid(x, 'off'), ext = kid(x, 'ext');
    off?.setAttribute('x', String(emu(f.x)));
    off?.setAttribute('y', String(emu(f.y)));
    ext?.setAttribute('cx', String(emu(f.w)));
    ext?.setAttribute('cy', String(emu(f.h)));
  }
  // Keep ids unique on the slide.
  const nv = kids(root).find((k) => k.localName.startsWith('nv'));
  const c = kid(nv, 'cNvPr');
  if (c) c.setAttribute('id', String(g.nid(r)));
  return serialize(root);
}

/**
 * XML of one element. `keep(e)` says whether the element is untouched since it was read
 * from this very slide part (then its original XML is used as is).
 */
export function elemXml(e: Elem, g: GenCtx, inv: Inv, keep: (e: Elem) => boolean, verbatim = true): string {
  if (verbatim && keep(e) && e.xml) {
    g.nid(e);
    return e.xml;
  }
  switch (e.kind) {
    case 'shape':
      return shapeXml(e, g, inv);
    case 'image':
      return imageXml(e, g, inv);
    case 'table':
      return tableXml(e, g, inv);
    case 'group':
      return groupXml(e, g, inv, keep, verbatim);
    case 'raw':
      return rawXml(e, g, inv);
  }
}

/* ------------------------------------------------------------------ background */

export function bgXml(b: Background, g: GenCtx): string {
  return `<p:bg><p:bgPr>${fillXml(b, g)}<a:effectLst/></p:bgPr></p:bg>`;
}

/* ------------------------------------------------------------------ transitions */

const TDIR: Record<string, string> = { l: 'l', r: 'r', t: 'u', b: 'd' };

export function transitionXml(t: Transition | undefined): string {
  if (!t) return '';
  if (t.type === 'other' && t.raw) return t.raw;
  const spd = t.dur <= 500 ? 'fast' : t.dur <= 750 ? 'med' : 'slow';
  const adv = `${t.advClick === false ? ' advClick="0"' : ''}${t.advAfter !== undefined ? ` advTm="${Math.round(t.advAfter)}"` : ''}`;
  let effect = '';
  switch (t.type) {
    case 'fade':
      effect = '<p:fade/>';
      break;
    case 'push':
      effect = `<p:push dir="${TDIR[t.dir ?? 't']}"/>`;
      break;
    case 'wipe':
      effect = `<p:wipe dir="${TDIR[t.dir ?? 'l']}"/>`;
      break;
    case 'cover':
      effect = `<p:cover dir="${TDIR[t.dir ?? 'l']}"/>`;
      break;
    case 'split':
      effect = '<p:split orient="horz" dir="out"/>';
      break;
    case 'zoom':
      effect = '<p:zoom/>';
      break;
    case 'none':
      return adv ? `<p:transition${adv}/>` : '';
  }
  return (
    `<mc:AlternateContent xmlns:mc="${NS.mc}"><mc:Choice xmlns:p14="${NS.p14}" Requires="p14"><p:transition spd="${spd}" p14:dur="${Math.round(t.dur)}"${adv}>${effect}</p:transition></mc:Choice>` +
    `<mc:Fallback><p:transition spd="${spd}"${adv}>${effect}</p:transition></mc:Fallback></mc:AlternateContent>`
  );
}

/* ------------------------------------------------------------------ animations */

const PRESET: Record<string, number> = { appear: 1, fade: 10, fly: 2, wipe: 22, zoom: 53 };
const SUBTYPE: Record<string, number> = { t: 1, r: 2, b: 4, l: 8 };
const WIPE: Record<string, string> = { b: 'up', t: 'down', l: 'right', r: 'left' };

function effectXml(a: Anim, spid: number, id: () => number, nodeType: string, hasText: boolean): string {
  const tgt = `<p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl>`;
  const set = `<p:set><p:cBhvr><p:cTn id="${id()}" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn>${tgt}<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set>`;
  const anim = (attr: string, from: string, to: string) =>
    `<p:anim calcmode="lin" valueType="num"><p:cBhvr additive="base"><p:cTn id="${id()}" dur="${a.dur}" fill="hold"/>${tgt}<p:attrNameLst><p:attrName>${attr}</p:attrName></p:attrNameLst></p:cBhvr><p:tavLst><p:tav tm="0"><p:val><p:strVal val="${from}"/></p:val></p:tav><p:tav tm="100000"><p:val><p:strVal val="${to}"/></p:val></p:tav></p:tavLst></p:anim>`;
  const filter = (f: string) => `<p:animEffect transition="in" filter="${f}"><p:cBhvr><p:cTn id="${id()}" dur="${a.dur}"/>${tgt}</p:cBhvr></p:animEffect>`;
  const dir = a.dir ?? (a.effect === 'wipe' ? 'b' : 'b');
  let sub = 0;
  let body = set;
  switch (a.effect) {
    case 'fade':
      body += filter('fade');
      break;
    case 'wipe':
      sub = SUBTYPE[dir];
      body += filter(`wipe(${WIPE[dir]})`);
      break;
    case 'fly':
      sub = SUBTYPE[dir];
      body +=
        dir === 'l' || dir === 'r'
          ? anim('ppt_x', dir === 'l' ? '0-#ppt_w/2' : '1+#ppt_w/2', '#ppt_x') + anim('ppt_y', '#ppt_y', '#ppt_y')
          : anim('ppt_x', '#ppt_x', '#ppt_x') + anim('ppt_y', dir === 't' ? '0-#ppt_h/2' : '1+#ppt_h/2', '#ppt_y');
      break;
    case 'zoom':
      sub = 16;
      body += anim('ppt_w', '0', '#ppt_w') + anim('ppt_h', '0', '#ppt_h') + filter('fade');
      break;
  }
  const ownId = id();
  void hasText;
  return `<p:par><p:cTn id="${ownId}" presetID="${PRESET[a.effect] ?? 1}" presetClass="entr" presetSubtype="${sub}" fill="hold" grpId="0" nodeType="${nodeType}"><p:stCondLst><p:cond delay="${Math.round(a.delay)}"/></p:stCondLst><p:childTnLst>${body}</p:childTnLst></p:cTn></p:par>`;
}

/** Renumber cTn ids and retarget a kept effect node. */
function rawEffect(xml: string, spid: number, id: () => number, nodeType: string, delay: number): string {
  const n = frag(xml);
  for (const c of [n, ...findAll(n, '*')]) if (c.localName === 'cTn') c.setAttribute('id', String(id()));
  for (const t of findAll(n, 'spTgt')) t.setAttribute('spid', String(spid));
  const ctn = kid(n, 'cTn');
  if (ctn) {
    ctn.setAttribute('nodeType', nodeType);
    const cond = kid(kid(ctn, 'stCondLst'), 'cond');
    cond?.setAttribute('delay', String(Math.round(delay)));
  }
  return serialize(n);
}

/**
 * p:timing for the animations: click groups → sequential sub-groups ("after previous")
 * → effects that start together ("with previous").
 */
export function timingXml(anims: Anim[], spidOf: (id: string) => number | undefined, textTargets: Set<string>, keepRaw: (a: Anim) => boolean): string {
  const list = anims.filter((a) => spidOf(a.target) !== undefined);
  if (!list.length) return '';
  let next = 3;
  const id = () => next++;
  // Build click groups.
  type Sub = { delay: number; items: Anim[] };
  const groups: { auto: boolean; subs: Sub[] }[] = [];
  for (const a of list) {
    const g = groups[groups.length - 1];
    if (!g || a.trigger === 'click') {
      groups.push({ auto: !g && a.trigger !== 'click', subs: [{ delay: 0, items: [a] }] });
      continue;
    }
    const sub = g.subs[g.subs.length - 1];
    if (a.trigger === 'with') sub.items.push(a);
    else {
      const end = sub.delay + Math.max(...sub.items.map((x) => x.delay + x.dur));
      g.subs.push({ delay: end, items: [a] });
    }
  }
  const groupXml = groups
    .map((g) => {
      const gid = id();
      const subs = g.subs
        .map((s, si) => {
          const sid = id();
          const effects = s.items
            .map((a, ai) => {
              const nt = si === 0 && ai === 0 ? (g.auto ? 'afterEffect' : 'clickEffect') : ai === 0 ? 'afterEffect' : 'withEffect';
              const spid = spidOf(a.target)!;
              return a.raw && (a.effect === 'other' || keepRaw(a)) ? rawEffect(a.raw, spid, id, nt, a.delay) : effectXml(a, spid, id, nt, textTargets.has(a.target));
            })
            .join('');
          return `<p:par><p:cTn id="${sid}" fill="hold"><p:stCondLst><p:cond delay="${Math.round(s.delay)}"/></p:stCondLst><p:childTnLst>${effects}</p:childTnLst></p:cTn></p:par>`;
        })
        .join('');
      const cond = g.auto ? '<p:cond delay="indefinite"/><p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond>' : '<p:cond delay="indefinite"/>';
      return `<p:par><p:cTn id="${gid}" fill="hold"><p:stCondLst>${cond}</p:stCondLst><p:childTnLst>${subs}</p:childTnLst></p:cTn></p:par>`;
    })
    .join('');
  const bld = [...new Set(list.filter((a) => textTargets.has(a.target)).map((a) => spidOf(a.target)!))].map((s) => `<p:bldP spid="${s}" grpId="0" animBg="1"/>`).join('');
  return (
    `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>` +
    `<p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>${groupXml}</p:childTnLst></p:cTn>` +
    `<p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq>` +
    `</p:childTnLst></p:cTn></p:par></p:tnLst>${bld ? `<p:bldLst>${bld}</p:bldLst>` : ''}</p:timing>`
  );
}
