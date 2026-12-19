/** Editing operations on the active presentation (used by the ribbon, menus, keys and canvas). */
import {
  type Anim, type AnimEffect, type Background, type Cell, type Color, type Dir, type Elem, type Fill, type GroupElem, type ImageElem,
  type Line, type Para, type Pres, type Run, type ShapeElem, type Slide, type TableElem, type TextBody, type Theme, type TransitionType,
  findElem, inherited, layoutOf, uid, walk,
} from './model';
import { bounds, cloneElem, duplicateSlide, removeElems, scaleDeck, setFrame, slideFromLayout } from './ops';
import { active, addMedia, curSlide, edit, getDoc, select, selected, useSlides, type SlidesDoc } from './store';
import { isLineGeom } from './geometry';
import { toast } from '../../state/ui';
import { textEditor, editorRunFlag, editorRunAttrs } from './textEdit';

const A = () => active();

/* ------------------------------------------------------------------ slides */

export function addSlide(layoutId?: string, at?: number) {
  const d = A();
  if (!d) return;
  const pos = at ?? Math.min(d.pres.slides.length, d.cur + 1);
  const cur = curSlide(d);
  // Like PowerPoint: after a title slide comes "Title and Content"; otherwise the current layout.
  let layout = layoutId ? d.pres.layouts.find((l) => l.id === layoutId) : undefined;
  if (!layout && cur) {
    const cl = layoutOf(d.pres, cur);
    layout = cl?.type === 'title' ? (d.pres.layouts.find((l) => l.type === 'obj') ?? cl) : cl;
  }
  layout ??= d.pres.layouts.find((l) => (d.pres.slides.length ? l.type === 'obj' : l.type === 'title')) ?? d.pres.layouts[0];
  const s = slideFromLayout(d.pres, layout);
  edit(d.id, (p) => void p.slides.splice(pos, 0, s), undefined, { cur: pos, slideSel: [pos], sel: [] });
}

export function duplicateSlides(idx?: number[]) {
  const d = A();
  if (!d) return;
  const list = [...(idx ?? d.slideSel)].sort((a, b) => a - b);
  const at = list[list.length - 1] + 1;
  edit(d.id, (p) => void p.slides.splice(at, 0, ...list.map((i) => duplicateSlide(p.slides[i]))), undefined, { cur: at, slideSel: list.map((_, i) => at + i), sel: [] });
}

export function deleteSlides(idx?: number[]) {
  const d = A();
  if (!d || !d.pres.slides.length) return;
  const del = new Set(idx ?? d.slideSel);
  const first = Math.min(...del);
  edit(d.id, (p) => void (p.slides = p.slides.filter((_, i) => !del.has(i))), undefined, { cur: Math.max(0, Math.min(first, d.pres.slides.length - del.size - 1)), slideSel: [], sel: [] });
}

export function moveSlides(idx: number[], to: number) {
  const d = A();
  if (!d) return;
  const list = [...idx].sort((a, b) => a - b);
  const moving = list.map((i) => d.pres.slides[i]);
  const rest = d.pres.slides.filter((_, i) => !list.includes(i));
  const before = list.filter((i) => i < to).length;
  const at = Math.max(0, Math.min(rest.length, to - before));
  if (list.every((i, k) => i === at + k)) return;
  edit(d.id, (p) => void (p.slides = [...rest.slice(0, at), ...moving, ...rest.slice(at)] as never), undefined, { cur: at, slideSel: moving.map((_, k) => at + k) });
}

export function setLayout(layoutId: string) {
  const d = A();
  if (!d) return;
  const lay = d.pres.layouts.find((l) => l.id === layoutId);
  if (!lay) return;
  edit(d.id, (p) => {
    for (const i of d.slideSel) {
      const s = p.slides[i];
      if (!s) continue;
      s.layout = layoutId;
      const used = new Set<string>();
      const drop = new Set<string>();
      for (const e of s.elements) {
        if ((e.kind !== 'shape' && e.kind !== 'image') || !e.ph) continue;
        const ph = lay.placeholders.find((x) => !used.has(`${x.type}:${x.idx}`) && (x.idx === e.ph!.idx || x.type === e.ph!.type || (e.ph!.type === 'ctrTitle' && x.type === 'title') || (e.ph!.type === 'title' && x.type === 'ctrTitle')));
        if (ph) {
          used.add(`${ph.type}:${ph.idx}`);
          e.ph = { type: ph.type, ...(ph.idx !== undefined ? { idx: ph.idx } : {}) };
          Object.assign(e, { x: ph.x, y: ph.y, w: ph.w, h: ph.h });
        } else if (e.kind === 'shape' && !e.text?.paras.some((pp) => pp.runs.some((r) => r.t))) {
          // An empty placeholder the new layout does not have goes away (one with content stays).
          drop.add(e.id);
        }
      }
      if (drop.size) {
        s.elements = s.elements.filter((e) => !drop.has(e.id));
        s.anims = s.anims.filter((a) => !drop.has(a.target));
      }
      const fresh = slideFromLayout(p, lay).elements.filter((e) => e.kind === 'shape' && e.ph && !used.has(`${e.ph.type}:${e.ph.idx}`));
      s.elements.push(...fresh);
    }
  });
}

export function toggleHidden() {
  const d = A();
  if (!d) return;
  const hide = !curSlide(d)?.hidden;
  edit(d.id, (p) => d.slideSel.forEach((i) => p.slides[i] && (p.slides[i].hidden = hide || undefined)));
}

/* ------------------------------------------------------------------ insert */

function place(d: SlidesDoc, e: Elem) {
  const s = curSlide(d);
  if (!s) {
    toast('info', 'Add a slide first');
    return;
  }
  edit(d.id, (p) => void p.slides[d.cur].elements.push(e), undefined, { sel: [e.id], editing: null });
}

export function insertShape(geom: string, f?: { x: number; y: number; w: number; h: number }) {
  const d = A();
  if (!d) return;
  const { w: W, h: H } = d.pres;
  const line = isLineGeom(geom);
  const fr = f ?? (line ? { x: W / 2 - 100, y: H / 2, w: 200, h: 0 } : { x: W / 2 - 80, y: H / 2 - 60, w: 160, h: 120 });
  const s: ShapeElem = {
    kind: 'shape',
    id: uid(),
    name: geom,
    geom: geom === 'arrow' ? 'straightConnector1' : geom,
    ...fr,
    fill: line ? undefined : { type: 'solid', color: 'accent1' },
    line: line ? { color: 'tx1', w: 1.5, ...(geom === 'arrow' || geom === 'straightConnector1' ? { tail: 'triangle' as const } : {}) } : { color: 'accent1/shade:50000', w: 1 },
    ...(line ? { cxn: true } : { text: { paras: [{ algn: 'ctr', runs: [] }], anchor: 'ctr' as const }, styleText: 'lt1' as Color }),
  };
  if (!line) s.text = { paras: [{ algn: 'ctr', runs: [], x: undefined }], anchor: 'ctr' };
  if (!line) s.styleText = 'lt1';
  place(d, s);
}

export function insertTextBox(f?: { x: number; y: number; w: number; h: number }) {
  const d = A();
  if (!d) return;
  const fr = f ?? { x: d.pres.w / 2 - 150, y: d.pres.h / 2 - 20, w: 300, h: 40 };
  const s: ShapeElem = { kind: 'shape', id: uid(), name: 'TextBox', geom: 'rect', txBox: true, ...fr, fill: { type: 'none' }, text: { paras: [{ runs: [] }], wrap: true } };
  place(d, s);
  select(d.id, { editing: s.id });
}

const TABLE_STYLE = '{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}';

export function insertTable(rows: number, cols: number) {
  const d = A();
  if (!d) return;
  const W = Math.min(d.pres.w - 80, cols * 140);
  const rh = 30;
  const cell = (): Cell => ({ text: { paras: [{ runs: [] }] } });
  const t: TableElem = {
    kind: 'table',
    id: uid(),
    name: 'Table',
    x: (d.pres.w - W) / 2,
    y: Math.max(40, (d.pres.h - rows * rh) / 2),
    w: W,
    h: rows * rh,
    cols: Array.from({ length: cols }, () => W / cols),
    rows: Array.from({ length: rows }, () => ({ h: rh, cells: Array.from({ length: cols }, cell) })),
    firstRow: true,
    bandRow: true,
    styleId: TABLE_STYLE,
  };
  // Explicit theme fills too, so other apps that lack the built-in style show the same look.
  t.rows.forEach((r, i) => r.cells.forEach((c) => (c.fill = { type: 'solid', color: i === 0 ? 'accent1' : i % 2 ? 'accent1/tint:40000' : 'accent1/tint:20000' })));
  t.rows[0].cells.forEach((c) => (c.text = { paras: [{ runs: [], x: undefined }] }));
  place(d, t);
}

function imageSize(url: string): Promise<{ w: number; h: number }> {
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => res({ w: img.naturalWidth || 400, h: img.naturalHeight || 300 });
    img.onerror = () => res({ w: 400, h: 300 });
    img.src = url;
  });
}

export async function insertImage(bytes: Uint8Array, mime: string, name = 'Picture', at?: { x: number; y: number }) {
  const d = A();
  if (!d) return;
  if (!/^image\/(png|jpeg|gif|bmp|webp|svg\+xml)$/.test(mime)) {
    toast('error', 'This picture format is not supported', 'Use a PNG, JPEG, GIF, BMP, WebP or SVG picture.');
    return;
  }
  const key = `new:${uid('m')}`;
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
  addMedia(d.id, key, { bytes, mime, url });
  const sz = await imageSize(url);
  // Fit inside 80% of the slide at 96 dpi.
  let w = sz.w * 0.75, h = sz.h * 0.75;
  const k = Math.min(1, (d.pres.w * 0.8) / w, (d.pres.h * 0.8) / h);
  w *= k;
  h *= k;
  const im: ImageElem = { kind: 'image', id: uid(), name, media: key, x: at ? at.x - w / 2 : (d.pres.w - w) / 2, y: at ? at.y - h / 2 : (d.pres.h - h) / 2, w, h, descr: name };
  place(getDoc(d.id)!, im);
}

/* ------------------------------------------------------------------ selection */

const top = (d: SlidesDoc) => curSlide(d)?.elements ?? [];

export function selectAll() {
  const d = A();
  if (d) select(d.id, { sel: top(d).map((e) => e.id), editing: null });
}

export function deleteSelection() {
  const d = A();
  if (!d || !d.sel.length) return;
  const ids = new Set(d.sel);
  edit(d.id, (p) => removeElems(p.slides[d.cur], ids), undefined, { sel: [], editing: null });
}

/** Transform each selected element (at any depth). */
export function editSelected(fn: (e: Elem, p: Pres) => void, key?: string, ids?: string[]) {
  const d = A();
  if (!d) return;
  const list = ids ?? d.sel;
  if (!list.length) return;
  edit(d.id, (p) => {
    const s = p.slides[d.cur];
    for (const id of list) {
      const e = findElem(s.elements, id);
      if (e) fn(e, p);
    }
  }, key);
}

export function nudge(dx: number, dy: number) {
  editSelected((e) => setFrame(e, { x: e.x + dx, y: e.y + dy, w: e.w, h: e.h }), 'nudge');
}

export function copySelection(cut = false) {
  const d = A();
  if (!d) return;
  const els = selected(d);
  if (!els.length) return false;
  const media = new Map<string, NonNullable<ReturnType<SlidesDoc['media']['get']>>>();
  walk(els, (e) => {
    if (e.kind === 'image' && d.media.has(e.media)) media.set(e.media, d.media.get(e.media)!);
    if (e.kind === 'shape' && e.fill?.type === 'image' && d.media.has(e.fill.media)) media.set(e.fill.media, d.media.get(e.fill.media)!);
  });
  useSlides.getState().set({ clip: { elems: els.map((e) => structuredClone(e)), media } });
  if (cut) deleteSelection();
  return true;
}

export function pasteClip() {
  const d = A();
  const clip = useSlides.getState().clip;
  if (!d || !clip) return false;
  if (clip.slides?.length) {
    const at = d.cur + 1;
    edit(d.id, (p) => void p.slides.splice(at, 0, ...clip.slides!.map((s) => ({ ...structuredClone(s), id: uid('s'), part: undefined, from: undefined, elements: s.elements.filter((e) => e.kind !== 'raw').map((e) => cloneElem(e)) }))), undefined, { cur: at });
    return true;
  }
  if (!curSlide(d)) return false;
  for (const [k, m] of clip.media) if (!d.media.has(k)) addMedia(d.id, k, { ...m, part: undefined });
  const raw = clip.elems.some((e) => e.kind === 'raw');
  const els = clip.elems.filter((e) => e.kind !== 'raw').map((e) => cloneElem(e));
  if (raw) toast('info', 'Charts and other kept objects can’t be copied', 'Duplicate the whole slide to copy them.');
  if (!els.length) return true;
  // Paste on top of the originals: offset so the copy is visible.
  const here = new Set(top(d).map((e) => `${Math.round(e.x)},${Math.round(e.y)}`));
  const off = els.some((e) => here.has(`${Math.round(e.x)},${Math.round(e.y)}`)) ? 12 : 0;
  for (const e of els) setFrame(e, { x: e.x + off, y: e.y + off, w: e.w, h: e.h });
  edit(d.id, (p) => void p.slides[d.cur].elements.push(...els), undefined, { sel: els.map((e) => e.id), editing: null });
  return true;
}

export function duplicateSelection() {
  if (copySelection()) pasteClip();
}

export function copySlides() {
  const d = A();
  if (!d) return;
  useSlides.getState().set({ clip: { elems: [], slides: d.slideSel.map((i) => structuredClone(d.pres.slides[i])), media: new Map(d.media) } });
}

/* ------------------------------------------------------------------ arrange */

export function zOrder(how: 'front' | 'back' | 'forward' | 'backward') {
  const d = A();
  if (!d || !d.sel.length) return;
  const sel = new Set(d.sel);
  edit(d.id, (p) => {
    const list = p.slides[d.cur].elements;
    const picked = list.filter((e) => sel.has(e.id));
    const rest = list.filter((e) => !sel.has(e.id));
    if (how === 'front') p.slides[d.cur].elements = [...rest, ...picked];
    else if (how === 'back') p.slides[d.cur].elements = [...picked, ...rest];
    else {
      const arr = [...list];
      const idxs = arr.map((e, i) => (sel.has(e.id) ? i : -1)).filter((i) => i >= 0);
      if (how === 'forward') for (const i of idxs.reverse()) { if (i < arr.length - 1 && !sel.has(arr[i + 1].id)) [arr[i], arr[i + 1]] = [arr[i + 1], arr[i]]; }
      else for (const i of idxs) { if (i > 0 && !sel.has(arr[i - 1].id)) [arr[i], arr[i - 1]] = [arr[i - 1], arr[i]]; }
      p.slides[d.cur].elements = arr;
    }
  });
}

export type AlignHow = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

export function align(how: AlignHow) {
  const d = A();
  if (!d) return;
  const els = selected(d);
  if (!els.length) return;
  const box = els.length === 1 ? { x: 0, y: 0, w: d.pres.w, h: d.pres.h } : bounds(els);
  editSelected((e) => {
    const f = { x: e.x, y: e.y, w: e.w, h: e.h };
    if (how === 'left') f.x = box.x;
    if (how === 'center') f.x = box.x + (box.w - e.w) / 2;
    if (how === 'right') f.x = box.x + box.w - e.w;
    if (how === 'top') f.y = box.y;
    if (how === 'middle') f.y = box.y + (box.h - e.h) / 2;
    if (how === 'bottom') f.y = box.y + box.h - e.h;
    setFrame(e, f);
  });
}

export function distribute(axis: 'h' | 'v') {
  const d = A();
  if (!d) return;
  const els = selected(d);
  if (els.length < 3) return toast('info', 'Select three or more objects to distribute');
  const k = axis === 'h' ? 'x' : 'y', s = axis === 'h' ? 'w' : 'h';
  const sorted = [...els].sort((a, b) => a[k] - b[k]);
  const b = bounds(els);
  const total = sorted.reduce((a, e) => a + e[s], 0);
  const gap = ((axis === 'h' ? b.w : b.h) - total) / (sorted.length - 1);
  let pos = axis === 'h' ? b.x : b.y;
  const target = new Map<string, number>();
  for (const e of sorted) {
    target.set(e.id, pos);
    pos += e[s] + gap;
  }
  editSelected((e) => setFrame(e, { x: axis === 'h' ? target.get(e.id)! : e.x, y: axis === 'v' ? target.get(e.id)! : e.y, w: e.w, h: e.h }));
}

export function group() {
  const d = A();
  if (!d) return;
  const sel = new Set(d.sel);
  const els = top(d).filter((e) => sel.has(e.id));
  if (els.length < 2) return toast('info', 'Select two or more objects to group');
  if (els.some((e) => e.kind === 'raw' || e.kind === 'table')) return toast('info', 'Tables, charts and kept objects can’t be grouped here');
  const g: GroupElem = { kind: 'group', id: uid(), name: 'Group', ...bounds(els), children: els };
  edit(d.id, (p) => {
    const list = p.slides[d.cur].elements;
    const at = list.findIndex((e) => sel.has(e.id));
    p.slides[d.cur].elements = list.filter((e) => !sel.has(e.id));
    p.slides[d.cur].elements.splice(Math.min(at, p.slides[d.cur].elements.length), 0, g);
  }, undefined, { sel: [g.id] });
}

export function ungroup() {
  const d = A();
  if (!d) return;
  const groups = top(d).filter((e) => d.sel.includes(e.id) && e.kind === 'group') as GroupElem[];
  if (!groups.length) return;
  const ids = groups.flatMap((g) => g.children.map((c) => c.id));
  edit(d.id, (p) => {
    const out: Elem[] = [];
    for (const e of p.slides[d.cur].elements) {
      if (e.kind === 'group' && d.sel.includes(e.id)) out.push(...e.children);
      else out.push(e);
    }
    p.slides[d.cur].elements = out;
    // Animations on the group move to its first child.
    for (const a of p.slides[d.cur].anims) {
      const g = groups.find((x) => x.id === a.target);
      if (g) a.target = g.children[0].id;
    }
  }, undefined, { sel: ids });
}

/* ------------------------------------------------------------------ formatting */

export function textBodies(e: Elem): TextBody[] {
  if (e.kind === 'shape') return e.text ? [e.text] : [];
  if (e.kind === 'table') return e.rows.flatMap((r) => r.cells.map((c) => c.text));
  if (e.kind === 'group') return e.children.flatMap(textBodies);
  return [];
}

function ensureText(e: Elem): TextBody[] {
  if (e.kind === 'shape' && !e.text && !e.cxn && !isLineGeom(e.geom)) e.text = { paras: [{ runs: [] }] };
  return textBodies(e);
}

function allRuns(e: Elem): Run[] {
  return textBodies(e).flatMap((t) => t.paras.flatMap((p) => p.runs));
}

export type RunProp = 'b' | 'i' | 'u' | 's';

/** Inherited look of the first run (for the ribbon when a whole shape is selected). */
export function effectiveRun(d: SlidesDoc, e: Elem): Run & { sz: number; font: string } {
  const lay = layoutOf(d.pres, curSlide(d)!);
  const ph = e.kind === 'shape' || e.kind === 'image' ? e.ph : undefined;
  const inh = inherited(d.pres, lay, ph);
  const body = textBodies(e)[0];
  const p = body?.paras[0];
  const lv = { ...inh.levels[p?.lvl ?? 0], ...body?.lst?.[p?.lvl ?? 0] };
  const r = p?.runs[0];
  const font = r?.font ?? lv.font ?? '+mn-lt';
  const f = font === '+mj-lt' ? d.pres.theme.fonts.major : font === '+mn-lt' ? d.pres.theme.fonts.minor : font;
  return { ...lv, ...r, t: r?.t ?? '', sz: r?.sz ?? lv.sz ?? 18, font: f };
}

export function toggleRun(k: RunProp) {
  const ed = textEditor();
  if (ed) {
    ed.chain().focus().patchRun({ [k]: !editorRunFlag(k) }).run();
    return;
  }
  const d = A();
  if (!d) return;
  const els = selected(d);
  const on = els.length > 0 && els.every((e) => allRuns(e).length > 0 && allRuns(e).every((r) => r[k] ?? (k === 'b' ? effectiveRun(d, e).b : false)));
  editSelected((e) => {
    for (const t of ensureText(e)) for (const p of t.paras) for (const r of p.runs) r[k] = !on;
  });
}

export function runActive(k: RunProp): boolean {
  const ed = textEditor();
  if (ed) return !!editorRunFlag(k);
  const d = A();
  if (!d) return false;
  const els = selected(d);
  return els.length > 0 && els.every((e) => {
    const runs = allRuns(e);
    return runs.length > 0 && runs.every((r) => r[k] ?? (k === 'b' || k === 'i' ? !!effectiveRun(d, e)[k] : false));
  });
}

export function setRunProp(patch: Partial<Pick<Run, 'sz' | 'font' | 'color'>>, key?: string) {
  const ed = textEditor();
  if (ed) {
    ed.chain().focus().patchRun(patch).run();
    return;
  }
  editSelected((e) => {
    for (const t of ensureText(e)) {
      for (const p of t.paras) {
        for (const r of p.runs) Object.assign(r, patch);
        if (patch.sz && !p.runs.length) p.endSz = patch.sz;
      }
      if (patch.sz) delete t.fontScale;
    }
    if (patch.color && e.kind === 'shape') e.styleText = undefined;
  }, key);
}

export function growFont(dir: 1 | -1) {
  const d = A();
  if (!d) return;
  const STEPS = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 54, 60, 66, 72, 80, 88, 96];
  const next = (v: number) => (dir > 0 ? (STEPS.find((s) => s > v) ?? v + 8) : ([...STEPS].reverse().find((s) => s < v) ?? Math.max(1, v - 1)));
  const ed = textEditor();
  if (ed) {
    const cur = Number(editorRunAttrs()?.sz) || 18;
    ed.chain().focus().patchRun({ sz: next(cur) }).run();
    return;
  }
  editSelected((e) => {
    const base = effectiveRun(d, e).sz;
    for (const t of ensureText(e)) for (const p of t.paras) for (const r of p.runs) r.sz = next(r.sz ?? base);
  });
}

export function clearFormatting() {
  const ed = textEditor();
  if (ed) {
    ed.chain().focus().unsetMark('run').run();
    return;
  }
  editSelected((e) => {
    for (const t of textBodies(e)) for (const p of t.paras) for (const r of p.runs) for (const k of ['b', 'i', 'u', 's', 'sz', 'font', 'color'] as const) delete r[k];
  });
}

/** Paragraph changes: applied to the paragraphs under the caret when editing, else to every paragraph. */
export function editParas(fn: (p: Para, inhMarL: number | undefined) => void) {
  const ed = textEditor();
  if (ed) {
    ed.commands.updateParas(fn);
    return;
  }
  const d = A();
  if (!d) return;
  const lay = layoutOf(d.pres, curSlide(d)!);
  editSelected((e) => {
    const ph = e.kind === 'shape' ? e.ph : undefined;
    const inh = inherited(d.pres, lay, ph);
    for (const t of ensureText(e)) for (const p of t.paras) fn(p, inh.levels[p.lvl ?? 0]?.marL);
  });
}

export function setAlign(a: NonNullable<Para['algn']>) {
  editParas((p) => void (p.algn = a));
}

export function toggleList(kind: 'char' | 'num') {
  const ed = textEditor();
  const d = A();
  if (!d) return;
  let on = false;
  if (ed) on = ed.state.selection.$from.parent.attrs.bu === kind;
  else on = selected(d).every((e) => textBodies(e).every((t) => t.paras.every((p) => p.bu === kind)));
  editParas((p, marL) => {
    if (on) p.bu = 'none';
    else {
      p.bu = kind;
      if (kind === 'char') p.buChar = p.buChar ?? '•';
      else p.numType = p.numType ?? 'arabicPeriod';
      // Text boxes have no hanging indent of their own: give the bullet room.
      if (!marL) p.st = { ...p.st, marL: 27 * ((p.lvl ?? 0) + 1), indent: -27 };
    }
  });
}

export function changeLevel(dir: 1 | -1) {
  editParas((p, marL) => {
    p.lvl = Math.max(0, Math.min(8, (p.lvl ?? 0) + dir)) || undefined;
    if (!marL && p.st?.marL !== undefined) p.st = { ...p.st, marL: 27 * ((p.lvl ?? 0) + 1) };
  });
}

export function setAnchor(a: NonNullable<TextBody['anchor']>) {
  editSelected((e) => {
    if (e.kind === 'table') e.rows.forEach((r) => r.cells.forEach((c) => (c.text.anchor = a)));
    else for (const t of ensureText(e)) t.anchor = a;
  });
}

export function setFill(f: Fill | undefined) {
  const d = A();
  const cell = d?.editing?.split(':');
  if (d && cell && cell.length === 3) {
    editSelected((e) => {
      if (e.kind === 'table') {
        const c = e.rows[+cell[1]]?.cells[+cell[2]];
        if (c) c.fill = f;
      }
    }, undefined, [cell[0]]);
    return;
  }
  editSelected((e) => {
    if (e.kind === 'shape') {
      e.fill = f;
      if (!f) e.styleFill = undefined;
    } else if (e.kind === 'table') e.rows.forEach((r) => r.cells.forEach((c) => (c.fill = f)));
  });
}

export function setLine(patch: Partial<Line>) {
  editSelected((e) => {
    if (e.kind === 'shape') e.line = { ...(e.line ?? e.styleLine ?? { color: '#000000' }), ...patch } as Line;
    else if (e.kind === 'image') e.line = { ...(e.line ?? { color: '#000000', w: 1 }), ...patch } as Line;
  });
}

export function setGeom(geom: string) {
  editSelected((e) => {
    if (e.kind !== 'shape' || e.cxn || isLineGeom(e.geom)) return;
    e.geom = geom;
    delete e.adj;
    delete e.paths;
  });
}

/* ------------------------------------------------------------------ images */

export function toggleCrop() {
  const d = A();
  if (!d) return;
  const im = selected(d).find((e) => e.kind === 'image');
  if (!im) return toast('info', 'Select a picture to crop');
  select(d.id, { cropping: d.cropping === im.id ? null : im.id, sel: [im.id] });
}

export function resetCrop() {
  editSelected((e) => {
    if (e.kind !== 'image' || !e.crop) return;
    const c = e.crop;
    const fw = e.w / (1 - c.l - c.r), fh = e.h / (1 - c.t - c.b);
    setFrame(e, { x: e.x - c.l * fw, y: e.y - c.t * fh, w: fw, h: fh });
    delete e.crop;
  });
}

/* ------------------------------------------------------------------ tables */

function tableAt(d: SlidesDoc): { t: TableElem; r: number; c: number } | null {
  const ed = d.editing?.split(':');
  const id = ed?.[0] ?? d.sel[0];
  const s = curSlide(d);
  const t = s && id ? findElem(s.elements, id) : undefined;
  if (!t || t.kind !== 'table') return null;
  return { t, r: ed && ed.length === 3 ? +ed[1] : t.rows.length - 1, c: ed && ed.length === 3 ? +ed[2] : t.cols.length - 1 };
}

export function tableSelected(): boolean {
  const d = A();
  return !!d && !!tableAt(d);
}

export function tableOp(op: 'rowAbove' | 'rowBelow' | 'colLeft' | 'colRight' | 'delRow' | 'delCol') {
  const d = A();
  if (!d) return;
  const at = tableAt(d);
  if (!at) return toast('info', 'Click in a table first');
  const blank = (src?: Cell): Cell => ({ text: { paras: [{ runs: [] }] }, ...(src?.fill ? { fill: src.fill } : {}) });
  editSelected((e) => {
    if (e.kind !== 'table') return;
    const { r, c } = at;
    if (op === 'rowAbove' || op === 'rowBelow') {
      const i = op === 'rowAbove' ? r : r + 1;
      const src = e.rows[Math.min(r + (op === 'rowAbove' ? 0 : 0), e.rows.length - 1)];
      e.rows.splice(i, 0, { h: src.h, cells: src.cells.map((x) => blank(i === 0 ? undefined : x)) });
      e.h += src.h;
    } else if (op === 'colLeft' || op === 'colRight') {
      const i = op === 'colLeft' ? c : c + 1;
      const w = e.cols[c];
      e.cols.splice(i, 0, w);
      e.rows.forEach((row) => row.cells.splice(i, 0, blank(row.cells[c])));
      e.w += w;
    } else if (op === 'delRow') {
      if (e.rows.length <= 1) return;
      e.h -= e.rows[r].h;
      e.rows.splice(r, 1);
    } else if (op === 'delCol') {
      if (e.cols.length <= 1) return;
      e.w -= e.cols[c];
      e.cols.splice(c, 1);
      e.rows.forEach((row) => row.cells.splice(c, 1));
    }
    // Spans that no longer fit are cleared.
    for (const row of e.rows) for (const cell of row.cells) {
      delete cell.span;
      delete cell.rowSpan;
      delete cell.hMerge;
      delete cell.vMerge;
    }
  }, undefined, [at.t.id]);
  select(d.id, { editing: null, sel: [at.t.id] });
}

/* ------------------------------------------------------------------ design */

export function applyTheme(t: Theme) {
  const d = A();
  if (!d) return;
  edit(d.id, (p) => void (p.theme = { ...t, colors: { ...t.colors }, fonts: { ...t.fonts } }));
}

export function applyFonts(major: string, minor: string) {
  const d = A();
  if (!d) return;
  edit(d.id, (p) => void (p.theme = { ...p.theme, fonts: { major, minor } }));
}

export function setBackground(bg: Background | undefined, all = false) {
  const d = A();
  if (!d) return;
  edit(d.id, (p) => {
    const idx = all ? p.slides.map((_, i) => i) : d.slideSel;
    for (const i of idx) if (p.slides[i]) p.slides[i].bg = bg ? structuredClone(bg) : undefined;
  });
}

export function setSlideSize(w: number, h: number) {
  const d = A();
  if (!d || (Math.abs(d.pres.w - w) < 0.5 && Math.abs(d.pres.h - h) < 0.5)) return;
  edit(d.id, (p) => scaleDeck(p, w, h));
}

/* ------------------------------------------------------------------ transitions */

export function setTransition(type: TransitionType, dir?: Dir) {
  const d = A();
  if (!d) return;
  edit(d.id, (p) => {
    for (const i of d.slideSel) {
      const s = p.slides[i];
      if (!s) continue;
      const old = s.transition;
      s.transition = type === 'none' && !old?.advAfter ? undefined : { type, dur: old && old.type !== 'none' ? old.dur : type === 'push' || type === 'cover' ? 750 : 700, ...(dir ?? (old?.type === type ? old.dir : undefined) ? { dir: dir ?? old?.dir } : {}), ...(old?.advAfter !== undefined ? { advAfter: old.advAfter } : {}) };
    }
  });
}

export function setTransitionProp(patch: { dur?: number; advAfter?: number | null; dir?: Dir }) {
  const d = A();
  if (!d) return;
  edit(d.id, (p) => {
    for (const i of d.slideSel) {
      const s = p.slides[i];
      if (!s) continue;
      const t = s.transition ?? { type: 'none' as TransitionType, dur: 700 };
      const n = { ...t, ...patch, raw: undefined } as NonNullable<Slide['transition']> & { advAfter?: number | null };
      if (patch.advAfter === null) delete n.advAfter;
      if (n.type === 'other') n.type = 'fade';
      s.transition = n as Slide['transition'];
    }
  }, 'transition');
}

export function transitionToAll() {
  const d = A();
  const t = d && curSlide(d)?.transition;
  if (!d) return;
  edit(d.id, (p) => p.slides.forEach((s) => (s.transition = t ? structuredClone({ ...t }) : undefined)));
  toast('success', 'Transition applied to all slides');
}

/* ------------------------------------------------------------------ animations */

export function addAnimation(effect: AnimEffect | 'none', replace = true) {
  const d = A();
  if (!d) return;
  const ids = d.sel;
  if (!ids.length) return toast('info', 'Select an object to animate', 'Click a text box, picture or shape on the slide first.');
  edit(d.id, (p) => {
    const s = p.slides[d.cur];
    if (replace) s.anims = s.anims.filter((a) => !ids.includes(a.target));
    if (effect === 'none') return;
    for (const id of ids) {
      const a: Anim = { id: uid('a'), target: id, effect, trigger: 'click', dur: effect === 'appear' ? 1 : 500, delay: 0 };
      if (effect === 'fly') a.dir = 'b';
      if (effect === 'wipe') a.dir = 'b';
      s.anims.push(a);
    }
  });
}

export function animsOfSelection(d: SlidesDoc): Anim[] {
  const s = curSlide(d);
  return s ? s.anims.filter((a) => d.sel.includes(a.target)) : [];
}

export function setAnimProp(ids: string[], patch: Partial<Anim>) {
  const d = A();
  if (!d || !ids.length) return;
  edit(d.id, (p) => {
    for (const a of p.slides[d.cur].anims) if (ids.includes(a.id)) {
      Object.assign(a, patch);
      if (patch.effect || patch.dir) a.raw = undefined;
      if (patch.effect === 'appear') a.dur = 1;
      else if (patch.effect && a.dur <= 1) a.dur = 500;
    }
  }, 'anim');
}

export function moveAnim(id: string, dir: -1 | 1) {
  const d = A();
  if (!d) return;
  edit(d.id, (p) => {
    const list = p.slides[d.cur].anims;
    const i = list.findIndex((a) => a.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
  });
}

export function removeAnim(id: string) {
  const d = A();
  if (!d) return;
  edit(d.id, (p) => void (p.slides[d.cur].anims = p.slides[d.cur].anims.filter((a) => a.id !== id)));
}

export function makeTextBody(text: string): TextBody {
  return { paras: text.split('\n').map((l) => ({ runs: l ? [{ t: l }] : [] })) };
}
