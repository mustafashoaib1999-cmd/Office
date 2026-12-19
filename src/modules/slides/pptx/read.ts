/**
 * .pptx reader: PresentationML → presentation model. Unmodelled XML is kept on the model
 * (element `xml`, run/paragraph `x`, raw animation and transition XML) so the writer can put
 * it back unchanged.
 */
import JSZip from 'jszip';
import {
  type Anim, type AnimEffect, type Background, type Cell, type Color, type CustPath, type Dir, type Elem, type Fill, type GroupElem,
  type ImageElem, type Layout, type LevelStyle, type Line, type Master, type Media, type Para, type PhDef, type Placeholder, type Pres,
  type Run, type ShapeElem, type Slide, type TableElem, type TextBody, type Theme, type Transition, type TransitionType,
  BUILTIN_THEMES, DEFAULT_CLRMAP, EMU, inherited, uid, walk,
} from '../model';
import { GEOMS, custPathToSvg } from '../geometry';
import { MIME, REL, attr, bool, extOf, find, findAll, kid, kids, num, parseRels, parseXml, path, rAttr, relsPath, serialize, type Rel } from './xml';

export interface Package {
  zip: JSZip;
  presPart: string;
  masterPart: string;
  themePart: string | null;
  /** Objects exactly as read: written back verbatim while untouched. */
  pristine: WeakSet<object>;
  /** Slide id → relationship id in presentation.xml.rels. */
  slideRid: Map<string, string>;
  /** Slide id → its original relationships. */
  slideRels: Map<string, Rel[]>;
  /** Original transition / timing XML of each slide. */
  timingXml: Map<string, string>;
  /** Animations array as read (identity check: untouched → keep the original p:timing). */
  origAnims: Map<string, Anim[]>;
  /** Media key → package path (for images that came from the file). */
  mediaPart: Map<string, string>;
  /** Theme as read (to detect Design changes). */
  origTheme: Theme;
  origSize: { w: number; h: number };
  /** Element → slide part it was read from (its XML refers to that part's relationships). */
  origin: WeakMap<object, string>;
  /** Slide part → its animations as read. */
  partAnims: Map<string, Anim[]>;
}

export interface ReadResult {
  pres: Pres;
  media: Map<string, Media>;
  pkg: Package;
}

const pt = (emu: number | undefined) => (emu === undefined ? 0 : emu / EMU);

const PRST: Record<string, string> = {
  black: '#000000', white: '#FFFFFF', red: '#FF0000', green: '#008000', blue: '#0000FF', yellow: '#FFFF00', gray: '#808080', grey: '#808080',
  orange: '#FFA500', purple: '#800080', navy: '#000080', silver: '#C0C0C0', darkGray: '#A9A9A9', lightGray: '#D3D3D3',
};

/** Colour from an element that holds a colour choice (srgbClr, schemeClr, …). */
export function readColor(el: Element | null): Color | undefined {
  if (!el) return undefined;
  const c = kids(el).find((k) => ['srgbClr', 'schemeClr', 'sysClr', 'prstClr', 'scrgbClr', 'hslClr'].includes(k.localName));
  if (!c) return undefined;
  let base: string;
  switch (c.localName) {
    case 'srgbClr':
      base = '#' + (attr(c, 'val') ?? '000000').toUpperCase();
      break;
    case 'schemeClr':
      base = attr(c, 'val') ?? 'tx1';
      break;
    case 'sysClr':
      base = '#' + (attr(c, 'lastClr') ?? (attr(c, 'val') === 'window' ? 'FFFFFF' : '000000')).toUpperCase();
      break;
    case 'prstClr':
      base = PRST[attr(c, 'val') ?? ''] ?? '#000000';
      break;
    case 'scrgbClr': {
      const v = (k: string) => Math.round(Math.min(1, (num(c, k, 0) ?? 0) / 100000) * 255);
      base = '#' + [v('r'), v('g'), v('b')].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
      break;
    }
    default:
      base = '#808080';
  }
  const mods = kids(c)
    .filter((m) => ['lumMod', 'lumOff', 'tint', 'shade', 'alpha', 'satMod'].includes(m.localName))
    .map((m) => `${m.localName}:${attr(m, 'val')}`);
  return [base, ...mods].join('/');
}

interface Ctx {
  part: string;
  rels: Rel[];
  zip: JSZip;
  media: Map<string, Media>;
  mediaPart: Map<string, string>;
  unsupported: Set<string>;
  theme: ThemeInfo;
  pristine: WeakSet<object>;
}

interface ThemeInfo {
  theme: Theme;
  lineW: number[];
  fills: (Fill | undefined)[];
  bgFills: (Fill | undefined)[];
}

async function loadMedia(ctx: Ctx, rid: string | null): Promise<string | undefined> {
  if (!rid) return undefined;
  const rel = ctx.rels.find((r) => r.id === rid);
  if (!rel || rel.external) return undefined;
  if (ctx.media.has(rel.path)) return rel.path;
  const f = ctx.zip.file(rel.path);
  if (!f) return undefined;
  const bytes = await f.async('uint8array');
  const ext = extOf(rel.path);
  const mime = MIME[ext] ?? 'application/octet-stream';
  if (ext === 'emf' || ext === 'wmf') ctx.unsupported.add('EMF/WMF pictures (kept, shown as a grey box)');
  const url = typeof URL.createObjectURL === 'function' && !(ext === 'emf' || ext === 'wmf') ? URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime })) : '';
  ctx.media.set(rel.path, { bytes, mime, url, part: rel.path });
  ctx.mediaPart.set(rel.path, rel.path);
  return rel.path;
}

async function readFill(ctx: Ctx, el: Element | null): Promise<Fill | undefined> {
  if (!el) return undefined;
  const f = kids(el).find((k) => ['noFill', 'solidFill', 'gradFill', 'blipFill', 'pattFill', 'grpFill'].includes(k.localName));
  if (!f) return undefined;
  switch (f.localName) {
    case 'noFill':
      return { type: 'none' };
    case 'solidFill':
      return { type: 'solid', color: readColor(f) ?? '#000000' };
    case 'gradFill': {
      const stops = kids(kid(f, 'gsLst'), 'gs').map((g) => ({ pos: (num(g, 'pos', 0) ?? 0) / 100000, color: readColor(g) ?? '#000000' }));
      const ang = num(kid(f, 'lin'), 'ang', 5400000)! / 60000;
      return stops.length ? { type: 'grad', stops, angle: ang } : undefined;
    }
    case 'blipFill': {
      const m = await loadMedia(ctx, rAttr(kid(f, 'blip'), 'embed'));
      return m ? { type: 'image', media: m } : undefined;
    }
    case 'pattFill':
      return { type: 'solid', color: readColor(kid(f, 'fgClr')) ?? '#000000' };
    default:
      return undefined;
  }
}

const ARROWS = new Set(['triangle', 'arrow', 'stealth', 'oval', 'diamond']);

function readLine(ln: Element | null): Line | undefined {
  if (!ln) return undefined;
  const out: Line = { color: undefined as unknown as null };
  let any = false;
  if (kid(ln, 'noFill')) {
    out.color = null;
    any = true;
  } else if (kid(ln, 'solidFill')) {
    out.color = readColor(kid(ln, 'solidFill')) ?? '#000000';
    any = true;
  } else if (kid(ln, 'gradFill')) {
    out.color = readColor(kid(kid(kid(ln, 'gradFill'), 'gsLst'), 'gs')) ?? '#000000';
    any = true;
  }
  const w = num(ln, 'w');
  if (w !== undefined) {
    out.w = pt(w);
    any = true;
  }
  const dash = attr(kid(ln, 'prstDash'), 'val');
  if (dash) {
    out.dash = (['solid', 'dash', 'dot', 'dashDot', 'lgDash', 'sysDash', 'sysDot'].includes(dash) ? dash : 'dash') as Line['dash'];
    any = true;
  }
  const head = attr(kid(ln, 'headEnd'), 'type');
  const tail = attr(kid(ln, 'tailEnd'), 'type');
  if (head) out.head = (ARROWS.has(head) ? head : 'none') as Line['head'];
  if (tail) out.tail = (ARROWS.has(tail) ? tail : 'none') as Line['tail'];
  if (head || tail) any = true;
  if (!any) return undefined;
  if ((out.color as unknown) === undefined) delete (out as Partial<Line>).color;
  return out;
}

function readLevel(p: Element | null): LevelStyle | undefined {
  if (!p) return undefined;
  const l: LevelStyle = {};
  const algn = attr(p, 'algn');
  if (algn === 'l' || algn === 'ctr' || algn === 'r' || algn === 'just') l.algn = algn;
  else if (algn === 'dist') l.algn = 'just';
  const marL = num(p, 'marL');
  if (marL !== undefined) l.marL = pt(marL);
  const ind = num(p, 'indent');
  if (ind !== undefined) l.indent = pt(ind);
  if (kid(p, 'buNone')) l.bu = 'none';
  else if (kid(p, 'buChar')) {
    l.bu = 'char';
    l.buChar = attr(kid(p, 'buChar'), 'char') ?? '•';
  } else if (kid(p, 'buAutoNum')) {
    l.bu = 'num';
    l.numType = attr(kid(p, 'buAutoNum'), 'type') ?? 'arabicPeriod';
  }
  const sb = path(p, 'spcBef', 'spcPts');
  if (sb) l.spcBef = (num(sb, 'val', 0) ?? 0) / 100;
  const ls = path(p, 'lnSpc', 'spcPct');
  if (ls) l.lnSpc = (num(ls, 'val', 100000) ?? 100000) / 100000;
  const d = kid(p, 'defRPr');
  if (d) Object.assign(l, readRunProps(d));
  return l;
}

function readRunProps(r: Element): Partial<LevelStyle & Run> {
  const o: Partial<LevelStyle & Run> = {};
  const sz = num(r, 'sz');
  if (sz !== undefined) o.sz = sz / 100;
  const b = bool(r, 'b');
  if (b !== undefined) o.b = b;
  const i = bool(r, 'i');
  if (i !== undefined) o.i = i;
  const u = attr(r, 'u');
  if (u) o.u = u !== 'none';
  const st = attr(r, 'strike');
  if (st) o.s = st !== 'noStrike';
  const c = readColor(kid(r, 'solidFill'));
  if (c) o.color = c;
  const f = attr(kid(r, 'latin'), 'typeface') ?? attr(kid(r, 'cs'), 'typeface');
  if (f) o.font = f;
  return o;
}

function readLevels(lst: Element | null): LevelStyle[] | undefined {
  if (!lst) return undefined;
  const out: LevelStyle[] = [];
  let any = false;
  for (let i = 0; i < 9; i++) {
    const l = readLevel(kid(lst, `lvl${i + 1}pPr`)) ?? {};
    if (Object.keys(l).length) any = true;
    out.push(l);
  }
  return any ? out : undefined;
}

function readBody(tx: Element | null): TextBody | undefined {
  if (!tx) return undefined;
  const bp = kid(tx, 'bodyPr');
  const body: TextBody = { paras: [] };
  if (bp) {
    body.bodyX = serialize(bp);
    const a = attr(bp, 'anchor');
    if (a === 't' || a === 'ctr' || a === 'b') body.anchor = a;
    const ins = ['lIns', 'tIns', 'rIns', 'bIns'].map((k) => num(bp, k));
    if (ins.some((v) => v !== undefined)) body.inset = [pt(ins[0] ?? 91440), pt(ins[1] ?? 45720), pt(ins[2] ?? 91440), pt(ins[3] ?? 45720)];
    if (attr(bp, 'wrap') === 'none') body.wrap = false;
    const na = kid(bp, 'normAutofit');
    if (na) {
      body.fontScale = (num(na, 'fontScale', 100000) ?? 100000) / 100000;
      body.lnReduce = (num(na, 'lnSpcReduction', 0) ?? 0) / 100000;
    }
    const v = attr(bp, 'vert');
    if (v && v !== 'horz') body.vert = v;
  }
  const lst = kid(tx, 'lstStyle');
  if (lst && lst.firstElementChild) {
    body.lstX = serialize(lst);
    body.lst = readLevels(lst);
  }
  for (const p of kids(tx, 'p')) {
    const para: Para = { runs: [] };
    const pPr = kid(p, 'pPr');
    if (pPr) {
      para.x = serialize(pPr);
      const lv = num(pPr, 'lvl');
      if (lv) para.lvl = lv;
      const l = readLevel(pPr);
      if (l?.algn) para.algn = l.algn;
      if (l?.bu) {
        para.bu = l.bu;
        if (l.buChar) para.buChar = l.buChar;
        if (l.numType) para.numType = l.numType;
      }
      const st: LevelStyle = {};
      for (const k of ['marL', 'indent', 'spcBef', 'lnSpc'] as const) if (l?.[k] !== undefined) st[k] = l[k];
      if (Object.keys(st).length) para.st = st;
    }
    for (const r of kids(p)) {
      if (r.localName === 'r' || r.localName === 'fld') {
        const rp = kid(r, 'rPr');
        const run: Run = { t: kid(r, 't')?.textContent ?? '' };
        if (rp) {
          Object.assign(run, readRunProps(rp));
          run.x = serialize(rp);
        }
        if (r.localName === 'fld') run.fld = attr(r, 'type') ?? 'field';
        para.runs.push(run);
      } else if (r.localName === 'br') {
        const rp = kid(r, 'rPr');
        const run: Run = { t: '', br: true };
        if (rp) Object.assign(run, readRunProps(rp));
        para.runs.push(run);
      } else if (r.localName === 'endParaRPr') {
        const sz = num(r, 'sz');
        if (sz) para.endSz = sz / 100;
      }
    }
    body.paras.push(para);
  }
  if (!body.paras.length) body.paras.push({ runs: [] });
  return body;
}

interface Frame {
  x: number;
  y: number;
  w: number;
  h: number;
  rot?: number;
  flipH?: boolean;
  flipV?: boolean;
}

/** Child-space → slide-space mapping of the enclosing groups. */
type Map2 = (f: Frame) => Frame;
const identity: Map2 = (f) => f;

function readXfrm(x: Element | null): Frame | undefined {
  if (!x) return undefined;
  const off = kid(x, 'off');
  const ext = kid(x, 'ext');
  const f: Frame = { x: pt(num(off, 'x', 0)), y: pt(num(off, 'y', 0)), w: pt(num(ext, 'cx', 0)), h: pt(num(ext, 'cy', 0)) };
  const rot = num(x, 'rot');
  if (rot) f.rot = rot / 60000;
  if (bool(x, 'flipH')) f.flipH = true;
  if (bool(x, 'flipV')) f.flipV = true;
  return f;
}

function applyFrame(e: Elem, f: Frame | undefined) {
  if (!f) return;
  e.x = f.x;
  e.y = f.y;
  e.w = f.w;
  e.h = f.h;
  if (f.rot) e.rot = f.rot;
  if (f.flipH) e.flipH = true;
  if (f.flipV) e.flipV = true;
}

function readPh(nvPr: Element | null): Placeholder | undefined {
  const ph = kid(nvPr, 'ph');
  if (!ph) return undefined;
  const p: Placeholder = { type: attr(ph, 'type') ?? 'obj' };
  const idx = num(ph, 'idx');
  if (idx !== undefined) p.idx = idx;
  return p;
}

function nvOf(el: Element): { cNvPr: Element | null; nvPr: Element | null } {
  const nv = kids(el).find((k) => k.localName.startsWith('nv'));
  return { cNvPr: kid(nv, 'cNvPr'), nvPr: kid(nv, 'nvPr') };
}

function base(el: Element, kind: Elem['kind']): Elem {
  const { cNvPr } = nvOf(el);
  const e = { kind, id: uid(), x: 0, y: 0, w: 0, h: 0 } as Elem;
  const nid = num(cNvPr, 'id');
  if (nid !== undefined) e.nid = nid;
  const name = attr(cNvPr, 'name');
  if (name) e.name = name;
  if (bool(cNvPr, 'hidden')) e.hidden = true;
  return e;
}

function styleRefs(ctx: Ctx, el: Element, s: ShapeElem) {
  const st = kid(el, 'style');
  if (!st) return;
  const fr = kid(st, 'fillRef');
  const fi = num(fr, 'idx', 0) ?? 0;
  const fc = readColor(fr);
  if (fi > 0 && fc) {
    const tf = ctx.theme.fills[fi - 1];
    s.styleFill = tf && tf.type === 'grad' ? { ...tf, stops: tf.stops.map((g) => ({ ...g, color: g.color.replace(/^phClr/, fc.split('/')[0]) })) } : { type: 'solid', color: fc };
  } else if (fi === 0) s.styleFill = { type: 'none' };
  const lr = kid(st, 'lnRef');
  const li = num(lr, 'idx', 0) ?? 0;
  const lc = readColor(lr);
  s.styleLine = li > 0 && lc ? { color: lc, w: ctx.theme.lineW[li - 1] ?? 0.75 } : { color: null };
  const fc2 = readColor(kid(st, 'fontRef'));
  if (fc2) s.styleText = fc2;
}

async function readShape(ctx: Ctx, el: Element, map: Map2): Promise<ShapeElem> {
  const s = base(el, 'shape') as ShapeElem;
  const { cNvPr, nvPr } = nvOf(el);
  void cNvPr;
  const spPr = kid(el, 'spPr');
  const fr = readXfrm(kid(spPr, 'xfrm'));
  applyFrame(s, fr ? map(fr) : undefined);
  const ph = readPh(nvPr);
  if (ph) s.ph = ph;
  if (el.localName === 'cxnSp') s.cxn = true;
  const nvSp = kids(el).find((k) => k.localName === 'nvSpPr');
  if (bool(kid(nvSp, 'cNvSpPr'), 'txBox')) s.txBox = true;
  const prst = kid(spPr, 'prstGeom');
  if (prst) {
    s.geom = attr(prst, 'prst') ?? 'rect';
    const av = findAll(kid(prst, 'avLst'), 'gd');
    if (av.length) {
      s.adj = {};
      for (const g of av) {
        const m = /val\s+(-?\d+)/.exec(attr(g, 'fmla') ?? '');
        if (m) s.adj[attr(g, 'name') ?? 'adj'] = Number(m[1]);
      }
    }
    if (!GEOMS[s.geom]) ctx.unsupported.add(`Shape “${s.geom}” (kept, drawn as a rectangle)`);
  } else {
    const cg = kid(spPr, 'custGeom');
    s.geom = cg ? 'custom' : 'rect';
    if (cg) {
      s.paths = kids(kid(cg, 'pathLst'), 'path').map((p): CustPath => {
        const pw = num(p, 'w') ?? 0, ph2 = num(p, 'h') ?? 0;
        const sx = pw ? s.w / pw : 1 / EMU, sy = ph2 ? s.h / ph2 : 1 / EMU;
        return { w: s.w, h: s.h, d: custPathToSvg(p, sx, sy), fill: attr(p, 'fill') !== 'none', stroke: attr(p, 'stroke') !== '0' };
      });
    }
  }
  const fill = await readFill(ctx, spPr);
  if (fill) s.fill = fill;
  const line = readLine(kid(spPr, 'ln'));
  if (line) s.line = line;
  styleRefs(ctx, el, s);
  const tb = readBody(kid(el, 'txBody'));
  if (tb) s.text = tb;
  return s;
}

async function readPic(ctx: Ctx, el: Element, map: Map2): Promise<Elem> {
  const { cNvPr, nvPr } = nvOf(el);
  const spPr = kid(el, 'spPr');
  const fr = readXfrm(kid(spPr, 'xfrm'));
  const media = await loadMedia(ctx, rAttr(path(el, 'blipFill', 'blip'), 'embed'));
  const isVideo = !!kid(nvPr, 'videoFile') || !!find(nvPr, 'media');
  const isAudio = !!kid(nvPr, 'audioFile');
  if (isVideo || isAudio) {
    const label = isAudio ? 'Audio clip' : 'Video';
    ctx.unsupported.add(`${label}s (kept, shown as a still picture; plays in the app that made it)`);
    const r = base(el, 'raw') as Elem & { kind: 'raw' };
    applyFrame(r, fr ? map(fr) : undefined);
    r.label = label;
    if (media) r.preview = media;
    return r;
  }
  const im = base(el, 'image') as ImageElem;
  applyFrame(im, fr ? map(fr) : undefined);
  im.media = media ?? '';
  const descr = attr(cNvPr, 'descr');
  if (descr) im.descr = descr;
  const ph = readPh(nvPr);
  if (ph) im.ph = ph;
  const sr = path(el, 'blipFill', 'srcRect');
  if (sr) {
    const c = { l: (num(sr, 'l', 0) ?? 0) / 100000, t: (num(sr, 't', 0) ?? 0) / 100000, r: (num(sr, 'r', 0) ?? 0) / 100000, b: (num(sr, 'b', 0) ?? 0) / 100000 };
    if (c.l || c.t || c.r || c.b) im.crop = c;
  }
  const line = readLine(kid(spPr, 'ln'));
  if (line) im.line = line;
  if (!media) {
    ctx.unsupported.add('Linked pictures (kept, not shown)');
  }
  return im;
}

async function readTable(ctx: Ctx, el: Element, tbl: Element, fr: Frame): Promise<TableElem> {
  const t = base(el, 'table') as TableElem;
  applyFrame(t, fr);
  const tp = kid(tbl, 'tblPr');
  if (tp) {
    t.tblX = serialize(tp);
    t.firstRow = bool(tp, 'firstRow') ?? false;
    t.bandRow = bool(tp, 'bandRow') ?? false;
    const sid = kid(tp, 'tableStyleId')?.textContent?.trim();
    if (sid) t.styleId = sid;
  }
  t.cols = kids(kid(tbl, 'tblGrid'), 'gridCol').map((g) => pt(num(g, 'w', 0)));
  t.rows = [];
  for (const tr of kids(tbl, 'tr')) {
    const cells: Cell[] = [];
    for (const tc of kids(tr, 'tc')) {
      const c: Cell = { text: readBody(kid(tc, 'txBody')) ?? { paras: [{ runs: [] }] } };
      const span = num(tc, 'gridSpan');
      if (span && span > 1) c.span = span;
      const rs = num(tc, 'rowSpan');
      if (rs && rs > 1) c.rowSpan = rs;
      if (bool(tc, 'hMerge')) c.hMerge = true;
      if (bool(tc, 'vMerge')) c.vMerge = true;
      const pr = kid(tc, 'tcPr');
      if (pr) {
        c.x = serialize(pr);
        const f = await readFill(ctx, pr);
        if (f) c.fill = f;
        const a = attr(pr, 'anchor');
        if (a === 't' || a === 'ctr' || a === 'b') c.text.anchor = a;
      }
      cells.push(c);
    }
    t.rows.push({ h: pt(num(tr, 'h', 0)), cells });
  }
  return t;
}

const GRAPHIC_LABEL: [RegExp, string][] = [
  [/chart/i, 'Chart'],
  [/diagram/i, 'SmartArt graphic'],
  [/ole/i, 'Embedded object'],
  [/ink/i, 'Ink drawing'],
];

async function readGraphicFrame(ctx: Ctx, el: Element, map: Map2): Promise<Elem> {
  const fr0 = readXfrm(kid(el, 'xfrm')) ?? { x: 0, y: 0, w: 0, h: 0 };
  const fr = map(fr0);
  const gd = path(el, 'graphic', 'graphicData');
  const tbl = kid(gd, 'tbl');
  if (tbl) return readTable(ctx, el, tbl, fr);
  const uri = attr(gd, 'uri') ?? '';
  const label = GRAPHIC_LABEL.find(([re]) => re.test(uri))?.[1] ?? 'Object';
  ctx.unsupported.add(`${label}s (kept unchanged, shown as a placeholder)`);
  const r = base(el, 'raw') as Elem & { kind: 'raw' };
  applyFrame(r, fr);
  r.label = label;
  // OLE objects and some charts carry a picture to show instead.
  const blip = find(el, 'blip');
  if (blip) {
    const m = await loadMedia(ctx, rAttr(blip, 'embed'));
    if (m) r.preview = m;
  }
  return r;
}

async function readGroup(ctx: Ctx, el: Element, map: Map2): Promise<GroupElem> {
  const g = base(el, 'group') as GroupElem;
  const x = path(el, 'grpSpPr', 'xfrm');
  const fr = readXfrm(x) ?? { x: 0, y: 0, w: 0, h: 0 };
  const ch = { x: pt(num(kid(x, 'chOff'), 'x', 0)), y: pt(num(kid(x, 'chOff'), 'y', 0)), w: pt(num(kid(x, 'chExt'), 'cx', 0)), h: pt(num(kid(x, 'chExt'), 'cy', 0)) };
  const sx = ch.w ? fr.w / ch.w : 1, sy = ch.h ? fr.h / ch.h : 1;
  const inner: Map2 = (f) => map({ ...f, x: fr.x + (f.x - ch.x) * sx, y: fr.y + (f.y - ch.y) * sy, w: f.w * sx, h: f.h * sy });
  applyFrame(g, map(fr));
  if (fr.rot) ctx.unsupported.add('Rotated groups (kept, shown unrotated)');
  g.children = await readTree(ctx, el, inner);
  return g;
}

async function readAlternate(ctx: Ctx, el: Element, map: Map2): Promise<Elem | null> {
  const choice = kid(el, 'Choice');
  const fallback = kid(el, 'Fallback');
  const fb = fallback?.firstElementChild;
  const isMath = !!find(choice, 'm') || /a14/.test(attr(choice, 'Requires') ?? '');
  let label = isMath ? 'Equation' : 'Content from a newer file format';
  if (find(choice, 'contentPart')) label = 'Ink drawing';
  ctx.unsupported.add(`${label}s (kept unchanged, shown as a picture or placeholder)`);
  const r = base(fb ?? el, 'raw') as Elem & { kind: 'raw' };
  const inner = fb ? (kid(fb, 'spPr') ?? kid(fb, 'grpSpPr')) : null;
  const fr = readXfrm(kid(inner, 'xfrm')) ?? readXfrm(kid(fb ?? null, 'xfrm')) ?? readXfrm(find(choice, 'xfrm'));
  applyFrame(r, fr ? map(fr) : undefined);
  r.label = label;
  const blip = find(fallback, 'blip');
  if (blip) {
    const m = await loadMedia(ctx, rAttr(blip, 'embed'));
    if (m) r.preview = m;
  }
  return r;
}

async function readTree(ctx: Ctx, tree: Element, map: Map2 = identity): Promise<Elem[]> {
  const out: Elem[] = [];
  for (const el of kids(tree)) {
    let e: Elem | null = null;
    switch (el.localName) {
      case 'sp':
      case 'cxnSp':
        e = await readShape(ctx, el, map);
        break;
      case 'pic':
        e = await readPic(ctx, el, map);
        break;
      case 'graphicFrame':
        e = await readGraphicFrame(ctx, el, map);
        break;
      case 'grpSp':
        e = await readGroup(ctx, el, map);
        break;
      case 'AlternateContent':
        e = await readAlternate(ctx, el, map);
        break;
      case 'contentPart': {
        ctx.unsupported.add('Ink drawings (kept unchanged, not shown)');
        const r = { kind: 'raw', id: uid(), x: 0, y: 0, w: 0, h: 0, label: 'Ink drawing' } as Elem;
        e = r;
        break;
      }
      default:
        continue;
    }
    if (!e) continue;
    e.xml = serialize(el);
    out.push(e);
  }
  return out;
}

async function readBg(ctx: Ctx, cSld: Element | null): Promise<Background | undefined> {
  const bg = kid(cSld, 'bg');
  if (!bg) return undefined;
  const pr = kid(bg, 'bgPr');
  if (pr) {
    const f = await readFill(ctx, pr);
    if (f && f.type !== 'none') return f as Background;
    return undefined;
  }
  const ref = kid(bg, 'bgRef');
  if (ref) {
    const c = readColor(ref);
    const idx = num(ref, 'idx', 0) ?? 0;
    const tf = idx > 1000 ? ctx.theme.bgFills[idx - 1001] : ctx.theme.fills[idx - 1];
    if (tf && tf.type === 'grad' && c) return { ...tf, stops: tf.stops.map((g) => ({ ...g, color: g.color.replace(/^phClr/, c.split('/')[0]) })) };
    if (tf && tf.type === 'solid' && tf.color.startsWith('#')) return tf;
    if (c) return { type: 'solid', color: c };
  }
  return undefined;
}

const PROMPT: Record<string, string> = {
  title: 'Click to add title',
  ctrTitle: 'Click to add title',
  subTitle: 'Click to add subtitle',
  body: 'Click to add text',
  obj: 'Click to add text',
  pic: 'Click to add picture',
  tbl: 'Click to add table',
};

async function readPhDefs(ctx: Ctx, tree: Element | null): Promise<{ phs: PhDef[]; els: Elem[] }> {
  const phs: PhDef[] = [];
  const els: Elem[] = [];
  for (const el of kids(tree)) {
    const { nvPr } = nvOf(el);
    const ph = el.localName === 'sp' || el.localName === 'pic' ? readPh(nvPr) : undefined;
    if (!ph) {
      if (['sp', 'pic', 'cxnSp', 'grpSp', 'graphicFrame'].includes(el.localName)) {
        const [e] = await readTree(ctx, wrap(el));
        if (e) els.push(e);
      }
      continue;
    }
    const spPr = kid(el, 'spPr');
    const fr = readXfrm(kid(spPr, 'xfrm'));
    const tx = kid(el, 'txBody');
    const body = readBody(tx);
    const d: PhDef = { ...ph, x: fr?.x ?? 0, y: fr?.y ?? 0, w: fr?.w ?? 0, h: fr?.h ?? 0, levels: readLevels(kid(tx, 'lstStyle')) ?? [] };
    if (!fr) (d as PhDef & { noGeo?: boolean }).noGeo = true;
    if (body?.anchor) d.anchor = body.anchor;
    if (body?.inset) d.inset = body.inset;
    const f = await readFill(ctx, spPr);
    if (f) d.fill = f;
    const l = readLine(kid(spPr, 'ln'));
    if (l) d.line = l;
    if (PROMPT[ph.type]) d.prompt = PROMPT[ph.type];
    phs.push(d);
  }
  return { phs, els };
}

function wrap(el: Element): Element {
  // readTree walks children: give it a parent holding just this element.
  const doc = el.ownerDocument;
  const w = doc.createElementNS(el.namespaceURI, 'w');
  w.appendChild(el.cloneNode(true));
  return w;
}

/** Fill in geometry that layout placeholders take from the master. */
function inheritGeo(list: PhDef[], master: PhDef[]) {
  for (const d of list as (PhDef & { noGeo?: boolean })[]) {
    if (!d.noGeo) continue;
    const m = master.find((x) => x.type === d.type) ?? master.find((x) => (d.type === 'ctrTitle' ? x.type === 'title' : x.type === 'body'));
    if (m) Object.assign(d, { x: m.x, y: m.y, w: m.w, h: m.h });
    delete d.noGeo;
  }
}

function readTheme(xml: string | null): ThemeInfo {
  const fallback = BUILTIN_THEMES[0];
  if (!xml) return { theme: fallback, lineW: [0.75, 1, 1.5], fills: [], bgFills: [] };
  const d = parseXml(xml);
  const cs = find(d, 'clrScheme');
  const colors: Record<string, string> = { ...fallback.colors };
  for (const c of kids(cs)) {
    const v = readColor(c);
    if (v && v.startsWith('#')) colors[c.localName] = v.split('/')[0];
  }
  const fs = find(d, 'fontScheme');
  const major = attr(path(fs, 'majorFont', 'latin'), 'typeface') || 'Calibri';
  const minor = attr(path(fs, 'minorFont', 'latin'), 'typeface') || 'Calibri';
  const lineW = kids(find(d, 'lnStyleLst'), 'ln').map((l) => pt(num(l, 'w', 9525)));
  const simple = (lst: Element | null): (Fill | undefined)[] =>
    kids(lst).map((f) => {
      if (f.localName === 'solidFill') return { type: 'solid', color: readColor(f) ?? 'phClr' } as Fill;
      if (f.localName === 'gradFill') {
        const stops = kids(kid(f, 'gsLst'), 'gs').map((g) => ({ pos: (num(g, 'pos', 0) ?? 0) / 100000, color: readColor(g) ?? 'phClr' }));
        return { type: 'grad', stops, angle: num(kid(f, 'lin'), 'ang', 5400000)! / 60000 } as Fill;
      }
      return undefined;
    });
  return {
    theme: { name: attr(d.documentElement, 'name') ?? 'Theme', colors, fonts: { major, minor } },
    lineW,
    fills: simple(find(d, 'fillStyleLst')),
    bgFills: simple(find(d, 'bgFillStyleLst')),
  };
}

const EFFECTS: Record<number, AnimEffect> = { 1: 'appear', 10: 'fade', 2: 'fly', 22: 'wipe', 53: 'zoom', 23: 'zoom' };
const SUB_DIR: Record<number, Dir> = { 1: 't', 2: 'r', 4: 'b', 8: 'l' };
const CLASS_LABEL: Record<string, string> = { emph: 'Emphasis effect', exit: 'Exit effect', path: 'Motion path', mediacall: 'Media action', verb: 'Action' };

function readTiming(timing: Element | null, els: Elem[], unsupported: Set<string>): Anim[] {
  if (!timing) return [];
  const byNid = new Map<number, string>();
  walk(els, (e) => e.nid !== undefined && byNid.set(e.nid, e.id));
  const main = findAll(timing, 'cTn').find((c) => attr(c, 'nodeType') === 'mainSeq');
  if (!main) {
    if (findAll(timing, 'cTn').some((c) => attr(c, 'presetClass'))) unsupported.add('Triggered animations (kept unchanged)');
    return [];
  }
  const out: Anim[] = [];
  for (const effect of findAll(main, 'cTn').filter((c) => attr(c, 'presetClass'))) {
    const par = effect.parentElement!;
    const cls = attr(effect, 'presetClass') ?? '';
    const id = num(effect, 'presetID', 0) ?? 0;
    const sub = num(effect, 'presetSubtype', 0) ?? 0;
    const nt = attr(effect, 'nodeType');
    const spid = Number(attr(find(effect, 'spTgt'), 'spid'));
    const target = byNid.get(spid);
    if (!target) continue;
    const durs = findAll(effect, 'cTn')
      .map((c) => attr(c, 'dur'))
      .filter((d): d is string => !!d && d !== 'indefinite')
      .map(Number);
    const delay = Number(attr(path(effect, 'stCondLst', 'cond'), 'delay') ?? 0) || 0;
    const known = cls === 'entr' ? EFFECTS[id] : undefined;
    const a: Anim = {
      id: uid('a'),
      target,
      effect: known ?? 'other',
      trigger: nt === 'withEffect' ? 'with' : nt === 'afterEffect' ? 'after' : 'click',
      dur: durs.length ? Math.max(...durs) : 500,
      delay,
      raw: serialize(par),
    };
    if (known && (known === 'fly' || known === 'wipe') && SUB_DIR[sub]) a.dir = SUB_DIR[sub];
    if (!known) {
      a.label = cls === 'entr' ? 'Entrance effect' : (CLASS_LABEL[cls] ?? 'Effect');
      unsupported.add(`${a.label}s other than Appear, Fade, Fly In, Wipe and Zoom (kept, played as Appear here)`);
    }
    out.push(a);
  }
  return out;
}

const TRANS: Record<string, TransitionType> = { fade: 'fade', push: 'push', wipe: 'wipe', cover: 'cover', split: 'split', zoom: 'zoom', cut: 'none' };
const DIR_OF: Record<string, Dir> = { l: 'l', r: 'r', u: 't', d: 'b' };

function readTransition(sld: Element, unsupported: Set<string>): { t?: Transition; xml?: string } {
  let tEl: Element | null = null;
  let xmlEl: Element | null = null;
  for (const c of kids(sld)) {
    if (c.localName === 'transition') {
      tEl = c;
      xmlEl = c;
    } else if (c.localName === 'AlternateContent' && find(c, 'transition')) {
      xmlEl = c;
      tEl = kid(kid(c, 'Choice'), 'transition') ?? kid(kid(c, 'Fallback'), 'transition');
    }
  }
  if (!tEl || !xmlEl) return {};
  const spd = attr(tEl, 'spd');
  const dur = Number(tEl.getAttribute('p14:dur') ?? tEl.getAttributeNS('http://schemas.microsoft.com/office/powerpoint/2010/main', 'dur') ?? NaN);
  const eff = kids(tEl).find((k) => k.localName !== 'sndAc' && k.localName !== 'extLst');
  const name = eff?.localName;
  const type: TransitionType = name ? (TRANS[name] ?? 'other') : 'none';
  const t: Transition = { type, dur: Number.isFinite(dur) ? dur : spd === 'fast' ? 500 : spd === 'med' ? 750 : 1000, raw: serialize(xmlEl) };
  const d = attr(eff, 'dir');
  if (d && DIR_OF[d]) t.dir = DIR_OF[d];
  const adv = num(tEl, 'advTm');
  if (adv !== undefined) t.advAfter = adv;
  if (attr(tEl, 'advClick') === '0') t.advClick = false;
  if (type === 'other') {
    t.label = name ?? 'Transition';
    unsupported.add(`Transition effects other than Fade, Push, Wipe, Cover, Split and Zoom (kept, shown as Fade here)`);
  }
  return { t, xml: serialize(xmlEl) };
}

async function text(zip: JSZip, p: string): Promise<string | null> {
  const f = zip.file(p);
  return f ? f.async('string') : null;
}

export async function readPptx(bytes: Uint8Array): Promise<ReadResult> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    throw new Error('This file is not a valid PowerPoint presentation (.pptx). It may be damaged or in an older format.');
  }
  const rootRels = parseRels(await text(zip, '_rels/.rels'), '');
  const presPart = rootRels.find((r) => r.type.endsWith('/officeDocument'))?.path ?? 'ppt/presentation.xml';
  const presXml = await text(zip, presPart);
  if (!presXml) {
    if (zip.file('EncryptedPackage') || bytes[0] === 0xd0) throw new Error('This presentation is password-protected. Remove the password in the app that made it, then open it here.');
    throw new Error('This file is not a PowerPoint presentation (.pptx).');
  }
  const presDoc = parseXml(presXml);
  const presRels = parseRels(await text(zip, relsPath(presPart)), presPart);
  const sz = find(presDoc, 'sldSz');
  const w = pt(num(sz, 'cx', 12192000)), h = pt(num(sz, 'cy', 6858000));

  const unsupported = new Set<string>();
  const media = new Map<string, Media>();
  const mediaPart = new Map<string, string>();
  const pristine = new WeakSet<object>();

  const masterIds = kids(find(presDoc, 'sldMasterIdLst'), 'sldMasterId');
  if (masterIds.length > 1) unsupported.add('Several slide masters (kept; slides are shown with the first master’s text styles)');
  const masterPart = presRels.find((r) => r.id === rAttr(masterIds[0], 'id'))?.path ?? presRels.find((r) => r.type === REL.master)?.path ?? 'ppt/slideMasters/slideMaster1.xml';
  const masterRels = parseRels(await text(zip, relsPath(masterPart)), masterPart);
  const themePart = masterRels.find((r) => r.type === REL.theme)?.path ?? null;
  const themeInfo = readTheme(themePart ? await text(zip, themePart) : null);

  const ctxFor = (part: string, rels: Rel[]): Ctx => ({ part, rels, zip, media, mediaPart, unsupported, theme: themeInfo, pristine });

  // Master
  const mDoc = parseXml((await text(zip, masterPart)) ?? '<p:sldMaster xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>');
  const mctx = ctxFor(masterPart, masterRels);
  const mcSld = find(mDoc, 'cSld');
  const mTree = path(mcSld, 'spTree');
  const mDefs = await readPhDefs(mctx, mTree);
  const tx = find(mDoc, 'txStyles');
  const clrMapEl = find(mDoc, 'clrMap');
  const clrMap: Record<string, string> = { ...DEFAULT_CLRMAP };
  if (clrMapEl) for (const a of Array.from(clrMapEl.attributes)) clrMap[a.localName] = a.value;
  const master: Master = {
    placeholders: mDefs.phs,
    elements: mDefs.els,
    bg: await readBg(mctx, mcSld),
    title: readLevels(kid(tx, 'titleStyle')) ?? [],
    body: readLevels(kid(tx, 'bodyStyle')) ?? [],
    other: readLevels(kid(tx, 'otherStyle')) ?? [],
  };

  // Layouts (of every master, so all slides find theirs)
  const layouts: Layout[] = [];
  const allMasterParts = masterIds.map((m) => presRels.find((r) => r.id === rAttr(m, 'id'))?.path).filter((p): p is string => !!p);
  const layoutParts: string[] = [];
  for (const mp of allMasterParts.length ? allMasterParts : [masterPart]) {
    const rels = mp === masterPart ? masterRels : parseRels(await text(zip, relsPath(mp)), mp);
    for (const r of rels) if (r.type === REL.layout && !layoutParts.includes(r.path)) layoutParts.push(r.path);
  }
  for (const lp of layoutParts) {
    const xml = await text(zip, lp);
    if (!xml) continue;
    const d = parseXml(xml);
    const lrels = parseRels(await text(zip, relsPath(lp)), lp);
    const lctx = ctxFor(lp, lrels);
    const cSld = find(d, 'cSld');
    const defs = await readPhDefs(lctx, path(cSld, 'spTree'));
    inheritGeo(defs.phs, master.placeholders);
    layouts.push({
      id: lp,
      name: attr(cSld, 'name') || 'Layout',
      type: attr(d.documentElement, 'type') ?? undefined,
      placeholders: defs.phs,
      elements: defs.els,
      bg: await readBg(lctx, cSld),
      showMasterSp: attr(d.documentElement, 'showMasterSp') !== '0',
    });
  }

  // Default text style
  const defaultText = readLevels(find(presDoc, 'defaultTextStyle')) ?? [];

  // Slides
  const slides: Slide[] = [];
  const slideRid = new Map<string, string>();
  const slideRels = new Map<string, Rel[]>();
  const timingXml = new Map<string, string>();
  const origAnims = new Map<string, Anim[]>();
  for (const sid of kids(find(presDoc, 'sldIdLst'), 'sldId')) {
    const rid = rAttr(sid, 'id') ?? '';
    const rel = presRels.find((r) => r.id === rid);
    if (!rel) continue;
    const xml = await text(zip, rel.path);
    if (!xml) continue;
    const d = parseXml(xml);
    const rels = parseRels(await text(zip, relsPath(rel.path)), rel.path);
    const sctx = ctxFor(rel.path, rels);
    const sld = d.documentElement;
    const cSld = kid(sld, 'cSld');
    const elements = await readTree(sctx, path(cSld, 'spTree')!);
    const slide: Slide = {
      id: uid('s'),
      layout: rels.find((r) => r.type === REL.layout)?.path ?? layouts[0]?.id ?? '',
      elements,
      anims: [],
      part: rel.path,
    };
    const bg = await readBg(sctx, cSld);
    if (bg) slide.bg = bg;
    if (attr(sld, 'show') === '0') slide.hidden = true;
    const tr = readTransition(sld, unsupported);
    if (tr.t) slide.transition = tr.t;
    const timing = kid(sld, 'timing');
    slide.anims = readTiming(timing, elements, unsupported);
    if (timing) timingXml.set(slide.id, serialize(timing));
    const notesRel = rels.find((r) => r.type === REL.notes);
    if (notesRel) {
      const nx = await text(zip, notesRel.path);
      if (nx) {
        const nd = parseXml(nx);
        const bodySp = findAll(nd, 'sp').find((sp) => attr(find(sp, 'ph'), 'type') === 'body');
        const t = kids(find(bodySp, 'txBody'), 'p')
          .map((p) => findAll(p, 't').map((x) => x.textContent).join(''))
          .join('\n')
          .trim();
        if (t) slide.notes = t;
      }
    }
    if (rels.some((r) => r.type === REL.comments || r.type.endsWith('/comments') || r.type.endsWith('/modernComment'))) unsupported.add('Slide comments (kept unchanged, not shown)');
    slideRid.set(slide.id, rid);
    slideRels.set(slide.id, rels);
    origAnims.set(slide.id, slide.anims);
    slides.push(slide);
  }
  if (find(presDoc, 'custShowLst')?.firstElementChild) unsupported.add('Custom slide shows (kept)');

  const pres: Pres = {
    w, h,
    theme: themeInfo.theme,
    clrMap,
    master,
    layouts: layouts.length ? layouts : [{ id: '', name: 'Blank', placeholders: [], elements: [], showMasterSp: true }],
    slides,
    defaultText,
    unsupported: [...unsupported],
  };
  // Placeholders without their own position sit where their layout puts them.
  for (const s of slides) {
    const lay = pres.layouts.find((l) => l.id === s.layout);
    for (const e of s.elements) {
      if ((e.kind !== 'shape' && e.kind !== 'image') || !e.ph || e.w || e.h) continue;
      const g = inherited(pres, lay, e.ph).geo;
      if (g) Object.assign(e, g);
    }
  }
  // Everything read is pristine until edited (immer keeps untouched objects by identity).
  const origin = new WeakMap<object, string>();
  const partAnims = new Map<string, Anim[]>();
  for (const s of slides) {
    partAnims.set(s.part!, s.anims);
    pristine.add(s);
    pristine.add(s.anims);
    for (const a of s.anims) pristine.add(a);
    if (s.transition) pristine.add(s.transition);
    if (s.bg) pristine.add(s.bg);
    walk(s.elements, (e) => {
      pristine.add(e);
      origin.set(e, s.part!);
    });
  }
  return {
    pres,
    media,
    pkg: { zip, presPart, masterPart, themePart, pristine, slideRid, slideRels, timingXml, origAnims, mediaPart, origTheme: themeInfo.theme, origSize: { w, h }, origin, partAnims },
  };
}
