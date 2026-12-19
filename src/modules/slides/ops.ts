/** Pure helpers that build or copy model objects (used by the store and by tests). */
import { type Anim, type Elem, type Layout, type Pres, type ShapeElem, type Slide, type TextBody, inherited, uid, walk } from './model';

/** Empty slide with the layout's content placeholders (not date/footer/number). */
export function slideFromLayout(p: Pres, layout: Layout | undefined): Slide {
  const l = layout ?? p.layouts[0];
  const elements: Elem[] = [];
  for (const ph of l?.placeholders ?? []) {
    if (ph.type === 'dt' || ph.type === 'ftr' || ph.type === 'sldNum' || ph.type === 'hdr') continue;
    const inh = inherited(p, l, ph);
    const s: ShapeElem = {
      kind: 'shape',
      id: uid(),
      name: ph.type === 'title' || ph.type === 'ctrTitle' ? 'Title' : ph.type === 'subTitle' ? 'Subtitle' : 'Content',
      geom: 'rect',
      ph: { type: ph.type, ...(ph.idx !== undefined ? { idx: ph.idx } : {}) },
      x: inh.geo?.x ?? ph.x,
      y: inh.geo?.y ?? ph.y,
      w: inh.geo?.w ?? ph.w,
      h: inh.geo?.h ?? ph.h,
      text: { paras: [{ runs: [] }], bodyX: '<a:bodyPr xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"/>' },
    };
    elements.push(s);
  }
  return { id: uid('s'), layout: l?.id ?? '', elements, anims: [] };
}

/** Deep copy with new ids. Kept file XML stays only on raw content (it has nothing else). */
export function cloneElem(e: Elem, keepXml = false): Elem {
  const c = structuredClone(e) as Elem;
  const fresh = (x: Elem) => {
    x.id = uid();
    delete x.nid;
    if (!keepXml && x.kind !== 'raw') delete x.xml;
    if (x.kind === 'group') x.children.forEach(fresh);
  };
  fresh(c);
  return c;
}

/**
 * Copy of a slide. Elements keep their identity (so an untouched copy writes the same XML);
 * the writer copies charts and notes along with it.
 */
export function duplicateSlide(s: Slide): Slide {
  return { ...s, id: uid('s'), part: undefined, from: s.part ?? s.from };
}

export function emptyBody(): TextBody {
  return { paras: [{ runs: [] }] };
}

/** Remove elements (and their animations) by id, at any depth. */
export function removeElems(s: Slide, ids: Set<string>) {
  const strip = (list: Elem[]): Elem[] =>
    list
      .filter((e) => !ids.has(e.id))
      .map((e) => (e.kind === 'group' ? { ...e, children: strip(e.children) } : e))
      .filter((e) => e.kind !== 'group' || e.children.length > 0);
  s.elements = strip(s.elements);
  const alive = new Set<string>();
  walk(s.elements, (e) => alive.add(e.id));
  if (s.anims.some((a) => !alive.has(a.target))) s.anims = s.anims.filter((a: Anim) => alive.has(a.target));
}

/** Bounding box of elements. */
export function bounds(els: Elem[]): { x: number; y: number; w: number; h: number } {
  const x1 = Math.min(...els.map((e) => e.x)), y1 = Math.min(...els.map((e) => e.y));
  const x2 = Math.max(...els.map((e) => e.x + e.w)), y2 = Math.max(...els.map((e) => e.y + e.h));
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/** Move/scale an element and (for groups) its children. */
export function setFrame(e: Elem, f: { x: number; y: number; w: number; h: number }) {
  if (e.kind === 'group') {
    const sx = e.w ? f.w / e.w : 1, sy = e.h ? f.h / e.h : 1;
    for (const c of e.children) setFrame(c, { x: f.x + (c.x - e.x) * sx, y: f.y + (c.y - e.y) * sy, w: c.w * sx, h: c.h * sy });
  }
  if (e.kind === 'table' && e.w && e.h) {
    const sx = f.w / e.w, sy = f.h / e.h;
    if (Math.abs(sx - 1) > 1e-6) e.cols = e.cols.map((c) => c * sx);
    if (Math.abs(sy - 1) > 1e-6) e.rows = e.rows.map((r) => ({ ...r, h: r.h * sy }));
  }
  e.x = f.x;
  e.y = f.y;
  e.w = f.w;
  e.h = f.h;
}

/** Scale every slide's content (slide size change, "ensure fit"). */
export function scaleDeck(p: Pres, w: number, h: number) {
  const sx = w / p.w, sy = h / p.h;
  const s = Math.min(sx, sy);
  const ox = (w - p.w * s) / 2, oy = (h - p.h * s) / 2;
  const map = (f: { x: number; y: number; w: number; h: number }) => ({ x: ox + f.x * s, y: oy + f.y * s, w: f.w * s, h: f.h * s });
  const scaleText = (t: TextBody | undefined) => {
    if (!t || Math.abs(s - 1) < 1e-6) return;
    for (const para of t.paras) for (const r of para.runs) if (r.sz) r.sz = Math.max(1, Math.round(r.sz * s * 10) / 10);
  };
  for (const sl of p.slides)
    for (const e of sl.elements) {
      setFrame(e, map(e));
      walk([e], (x) => {
        if (x.kind === 'shape') scaleText(x.text);
        if (x.kind === 'table') x.rows.forEach((r) => r.cells.forEach((c) => scaleText(c.text)));
      });
    }
  const scalePh = (l: { placeholders: { x: number; y: number; w: number; h: number }[] }) => {
    for (const ph of l.placeholders) Object.assign(ph, { x: ph.x * sx, y: ph.y * sy, w: ph.w * sx, h: ph.h * sy });
  };
  scalePh(p.master);
  p.layouts.forEach(scalePh);
  for (const l of [p.master, ...p.layouts]) for (const e of l.elements) setFrame(e, { x: e.x * sx, y: e.y * sy, w: e.w * sx, h: e.h * sy });
  p.w = w;
  p.h = h;
}
