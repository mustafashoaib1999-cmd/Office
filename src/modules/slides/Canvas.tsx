/** The editing canvas: one slide, scaled to fit, with selection, move, resize, rotate, crop and drawing. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Scissors, Copy, ClipboardPaste, CopyPlus, Trash2, BringToFront, SendToBack, Group, Ungroup, Type, Crop, Paintbrush, Plus, LayoutTemplate } from 'lucide-react';
import { type Elem, type Inherited, type Pres, type ShapeElem, type TableElem, type TextBody, findElem, walk } from './model';
import { SlideContent, makeCtx, type RenderCtx } from './render';
import { TextEditor } from './textEdit';
import { useSlides, edit, select, type SlidesDoc } from './store';
import { setFrame, bounds } from './ops';
import { isLineGeom } from './geometry';
import * as act from './actions';
import { registerZoom } from '../../services/zoom';
import { openContextMenu, type MenuItem } from '../../components/Menu';
import { runCommand } from '../../services/commands';

type Frame = { x: number; y: number; w: number; h: number };

/** Where keyboard input goes: the slide or the thumbnail list. */
export const focusArea = { current: 'canvas' as 'canvas' | 'thumbs' };

/** Text typed on a selected shape starts editing with it; a click places the caret. */
const pendingEdit: { text?: string; at?: { x: number; y: number }; all?: boolean } = {};
export function startEditing(d: SlidesDoc, id: string, opts: typeof pendingEdit = {}) {
  Object.assign(pendingEdit, { text: undefined, at: undefined, all: undefined }, opts);
  select(d.id, { sel: [id.split(':')[0]], editing: id, cropping: null });
}

const canEditText = (e: Elem | undefined) => !!e && ((e.kind === 'shape' && !e.cxn && !isLineGeom(e.geom)) || e.kind === 'table');

function setBody(p: Pres, slide: number, key: string, b: TextBody) {
  const [id, r, c] = key.split(':');
  const e = findElem(p.slides[slide].elements, id);
  if (!e) return;
  if (e.kind === 'shape') e.text = b;
  else if (e.kind === 'table' && r !== undefined) {
    const cell = e.rows[+r]?.cells[+c];
    if (cell) cell.text = b;
  }
}

function bodyOf(e: Elem | undefined, key: string): TextBody | undefined {
  const [, r, c] = key.split(':');
  if (!e) return undefined;
  if (e.kind === 'shape') return e.text ?? { paras: [{ runs: [] }] };
  if (e.kind === 'table') return e.rows[+r]?.cells[+c]?.text;
  return undefined;
}

type Gesture =
  | { kind: 'move'; start: { x: number; y: number }; frames: Map<string, Frame>; moved: boolean; key: string; wasSelected: boolean; id: string; client: { x: number; y: number } }
  | { kind: 'resize'; handle: string; start: { x: number; y: number }; frames: Map<string, Frame>; box: Frame; key: string; rot: number }
  | { kind: 'line'; end: 'a' | 'b'; id: string; other: { x: number; y: number }; key: string }
  | { kind: 'rotate'; id: string; c: { x: number; y: number }; key: string }
  | { kind: 'crop'; handle: string; id: string; start: { x: number; y: number }; f: Frame; crop: { l: number; t: number; r: number; b: number }; key: string }
  | { kind: 'marquee'; a: { x: number; y: number }; b: { x: number; y: number }; add: boolean }
  | { kind: 'draw'; a: { x: number; y: number }; b: { x: number; y: number }; tool: string };

const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;
const HX: Record<string, number> = { nw: -1, n: 0, ne: 1, e: 1, se: 1, s: 0, sw: -1, w: -1 };
const HY: Record<string, number> = { nw: -1, n: -1, ne: -1, e: 0, se: 1, s: 1, sw: 1, w: 0 };

export function Canvas({ d }: { d: SlidesDoc }) {
  const wrap = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 500 });
  const zoom = useSlides((s) => s.zoom);
  const tool = useSlides((s) => s.tool);
  const [g, setG] = useState<Gesture | null>(null);
  const gRef = useRef<Gesture | null>(null);
  gRef.current = g;
  const [guides, setGuides] = useState<{ x: number[]; y: number[] }>({ x: [], y: [] });
  const pres = d.pres;
  const slide = pres.slides[d.cur];

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const natW = pres.w * (4 / 3), natH = pres.h * (4 / 3);
  const fitK = Math.max(0.05, Math.min((size.w - 56) / natW, (size.h - 56) / natH));
  const k = zoom === 'fit' ? fitK : zoom / 100;
  const ppt = k * (4 / 3);
  const pageW = pres.w * ppt, pageH = pres.h * ppt;
  const stageW = Math.max(size.w, pageW + 56), stageH = Math.max(size.h, pageH + 56);
  const left = (stageW - pageW) / 2, top = (stageH - pageH) / 2;

  const kRef = useRef(k);
  kRef.current = k;
  useEffect(
    () =>
      registerZoom('slides', {
        get: () => kRef.current * 100,
        set: (z) => useSlides.getState().set({ zoom: Math.round(z) }),
        reset: () => useSlides.getState().set({ zoom: 'fit' }),
        min: 10,
        max: 400,
        scroller: () => wrap.current,
      }),
    [],
  );

  const toPt = useCallback(
    (e: { clientX: number; clientY: number }) => {
      const r = page.current!.getBoundingClientRect();
      return { x: (e.clientX - r.left) / ppt, y: (e.clientY - r.top) / ppt };
    },
    [ppt],
  );

  const els = slide?.elements ?? [];
  const sel = d.sel;
  const selEls = useMemo(() => sel.map((id) => (slide ? findElem(slide.elements, id) : undefined)).filter((e): e is Elem => !!e), [sel, slide]);

  // ---------------------------------------------------------------- snapping
  const snap = (box: Frame, moving: Set<string>, alt: boolean) => {
    if (alt) return { dx: 0, dy: 0, gx: [] as number[], gy: [] as number[] };
    const tol = 6 / ppt;
    const xs = [0, pres.w / 2, pres.w], ys = [0, pres.h / 2, pres.h];
    for (const e of els) {
      if (moving.has(e.id)) continue;
      xs.push(e.x, e.x + e.w / 2, e.x + e.w);
      ys.push(e.y, e.y + e.h / 2, e.y + e.h);
    }
    const best = (vals: number[], cands: number[]) => {
      let b: { d: number; at: number } | null = null;
      for (const v of vals) for (const c of cands) {
        const dd = c - v;
        if (Math.abs(dd) <= tol && (!b || Math.abs(dd) < Math.abs(b.d))) b = { d: dd, at: c };
      }
      return b;
    };
    const bx = best([box.x, box.x + box.w / 2, box.x + box.w], xs);
    const by = best([box.y, box.y + box.h / 2, box.y + box.h], ys);
    return { dx: bx?.d ?? 0, dy: by?.d ?? 0, gx: bx ? [bx.at] : [], gy: by ? [by.at] : [] };
  };

  // ---------------------------------------------------------------- pointer
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || !slide) return;
    focusArea.current = 'canvas';
    wrap.current?.focus({ preventScroll: true });
    const p = toPt(e);
    if (tool) {
      e.preventDefault();
      setG({ kind: 'draw', a: p, b: p, tool });
      (e.target as Element).setPointerCapture?.(e.pointerId);
      return;
    }
    const target = e.target as HTMLElement;
    const chain: string[] = [];
    for (let n: HTMLElement | null = target.closest('[data-eid]'); n && n !== page.current; n = n.parentElement?.closest('[data-eid]') ?? null) {
      const id = n.getAttribute('data-eid')!;
      if (!chain.includes(id)) chain.push(id);
    }
    let id = chain[chain.length - 1];
    if (id && chain.length > 1 && (sel.includes(id) || chain.slice(0, -1).some((c) => sel.includes(c)))) {
      // Click into an already selected group: select the shape inside it.
      id = chain[chain.length - 2];
    }
    if (!id) {
      if (d.editing || d.cropping) select(d.id, { editing: null, cropping: null });
      setG({ kind: 'marquee', a: p, b: p, add: e.shiftKey || e.ctrlKey || e.metaKey });
      if (!(e.shiftKey || e.ctrlKey || e.metaKey)) select(d.id, { sel: [], editing: null });
      (e.target as Element).setPointerCapture?.(e.pointerId);
      return;
    }
    const el = findElem(slide.elements, id);
    // Double-click: edit text (or the clicked table cell), crop a picture.
    if (e.detail >= 2 && el) {
      if (canEditText(el)) {
        const td = target.closest('td[data-cell]');
        const key = el.kind === 'table' ? (td ? `${el.id}:${td.getAttribute('data-cell')}` : null) : el.id;
        if (key) {
          startEditing(d, key, { at: { x: e.clientX, y: e.clientY } });
          e.preventDefault();
          return;
        }
      }
      if (el.kind === 'image') {
        select(d.id, { sel: [el.id], cropping: el.id, editing: null });
        return;
      }
    }
    const wasSelected = sel.includes(id);
    let nextSel = sel;
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      nextSel = wasSelected ? sel.filter((x) => x !== id) : [...sel, id];
    } else if (!wasSelected) nextSel = [id];
    if (nextSel !== sel || d.editing) select(d.id, { sel: nextSel, editing: null, cropping: d.cropping === id ? d.cropping : null });
    if (!nextSel.includes(id)) return;
    const frames = new Map<string, Frame>();
    for (const sid of nextSel) {
      const x = findElem(slide.elements, sid);
      if (x) frames.set(sid, { x: x.x, y: x.y, w: x.w, h: x.h });
    }
    e.preventDefault();
    setG({ kind: 'move', start: p, frames, moved: false, key: `move${Date.now()}`, wasSelected: wasSelected && nextSel.length === 1, id, client: { x: e.clientX, y: e.clientY } });
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };

  const onHandleDown = (e: React.PointerEvent, handle: string) => {
    e.stopPropagation();
    e.preventDefault();
    if (!slide) return;
    const p = toPt(e);
    const key = `${handle}${Date.now()}`;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    if (d.cropping) {
      const im = findElem(slide.elements, d.cropping);
      if (im?.kind === 'image') setG({ kind: 'crop', handle, id: im.id, start: p, f: { x: im.x, y: im.y, w: im.w, h: im.h }, crop: im.crop ?? { l: 0, t: 0, r: 0, b: 0 }, key });
      return;
    }
    if (handle === 'rot') {
      const el = selEls[0];
      setG({ kind: 'rotate', id: el.id, c: { x: el.x + el.w / 2, y: el.y + el.h / 2 }, key });
      return;
    }
    if (handle === 'a' || handle === 'b') {
      const el = selEls[0];
      const sx = el.flipH ? el.x + el.w : el.x, sy = el.flipV ? el.y + el.h : el.y;
      const ex = el.flipH ? el.x : el.x + el.w, ey = el.flipV ? el.y : el.y + el.h;
      setG({ kind: 'line', end: handle, id: el.id, other: handle === 'a' ? { x: ex, y: ey } : { x: sx, y: sy }, key });
      return;
    }
    const frames = new Map<string, Frame>();
    for (const x of selEls) frames.set(x.id, { x: x.x, y: x.y, w: x.w, h: x.h });
    setG({ kind: 'resize', handle, start: p, frames, box: bounds(selEls), key, rot: selEls.length === 1 ? (selEls[0].rot ?? 0) : 0 });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const cur = gRef.current;
    if (!cur || !slide) return;
    const p = toPt(e);
    switch (cur.kind) {
      case 'draw':
      case 'marquee':
        setG({ ...cur, b: p });
        return;
      case 'move': {
        if (!cur.moved && Math.hypot(e.clientX - cur.client.x, e.clientY - cur.client.y) < 3) return;
        let dx = p.x - cur.start.x, dy = p.y - cur.start.y;
        if (e.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
        const fr = [...cur.frames.values()];
        const box0 = { x: Math.min(...fr.map((f) => f.x)), y: Math.min(...fr.map((f) => f.y)), w: 0, h: 0 };
        box0.w = Math.max(...fr.map((f) => f.x + f.w)) - box0.x;
        box0.h = Math.max(...fr.map((f) => f.y + f.h)) - box0.y;
        const s = snap({ ...box0, x: box0.x + dx, y: box0.y + dy }, new Set(cur.frames.keys()), e.altKey);
        dx += s.dx;
        dy += s.dy;
        setGuides({ x: s.gx, y: s.gy });
        if (!cur.moved) setG({ ...cur, moved: true });
        edit(d.id, (pr) => {
          const sl = pr.slides[d.cur];
          for (const [id, f] of cur.frames) {
            const x = findElem(sl.elements, id);
            if (x) setFrame(x, { x: f.x + dx, y: f.y + dy, w: f.w, h: f.h });
          }
        }, cur.key);
        return;
      }
      case 'resize': {
        const { box, handle } = cur;
        const sx = HX[handle], sy = HY[handle];
        if (cur.frames.size === 1 && cur.rot) {
          // Rotated shape: resize in its own axes, keeping the opposite side in place.
          const [id, f] = [...cur.frames][0];
          const a = (cur.rot * Math.PI) / 180;
          const ddx = p.x - cur.start.x, ddy = p.y - cur.start.y;
          const lx = ddx * Math.cos(-a) - ddy * Math.sin(-a), ly = ddx * Math.sin(-a) + ddy * Math.cos(-a);
          const nw = Math.max(2, f.w + sx * lx), nh = Math.max(2, f.h + sy * ly);
          const dw = nw - f.w, dh = nh - f.h;
          const cx = f.x + f.w / 2 + ((sx * dw) / 2) * Math.cos(a) - ((sy * dh) / 2) * Math.sin(a);
          const cy = f.y + f.h / 2 + ((sx * dw) / 2) * Math.sin(a) + ((sy * dh) / 2) * Math.cos(a);
          edit(d.id, (pr) => {
            const x = findElem(pr.slides[d.cur].elements, id);
            if (x) setFrame(x, { x: cx - nw / 2, y: cy - nh / 2, w: nw, h: nh });
          }, cur.key);
          return;
        }
        let x1 = box.x, y1 = box.y, x2 = box.x + box.w, y2 = box.y + box.h;
        if (sx < 0) x1 = Math.min(p.x, x2 - 2);
        if (sx > 0) x2 = Math.max(p.x, x1 + 2);
        if (sy < 0) y1 = Math.min(p.y, y2 - 2);
        if (sy > 0) y2 = Math.max(p.y, y1 + 2);
        // Pictures keep their proportions from a corner (Shift frees them); shapes the other way round.
        const pics = [...cur.frames.keys()].every((id) => findElem(slide.elements, id)?.kind === 'image');
        const keep = !!sx && !!sy && (pics ? !e.shiftKey : e.shiftKey);
        if (keep && sx && sy && box.w && box.h) {
          const r = box.w / box.h;
          const w = x2 - x1, h = y2 - y1;
          if (w / h > r) {
            const nh = w / r;
            if (sy < 0) y1 = y2 - nh;
            else y2 = y1 + nh;
          } else {
            const nw = h * r;
            if (sx < 0) x1 = x2 - nw;
            else x2 = x1 + nw;
          }
        }
        const kx = box.w ? (x2 - x1) / box.w : 1, ky = box.h ? (y2 - y1) / box.h : 1;
        edit(d.id, (pr) => {
          for (const [id, f] of cur.frames) {
            const x = findElem(pr.slides[d.cur].elements, id);
            if (x) setFrame(x, { x: x1 + (f.x - box.x) * kx, y: y1 + (f.y - box.y) * ky, w: box.w ? f.w * kx : x2 - x1, h: box.h ? f.h * ky : y2 - y1 });
          }
        }, cur.key);
        return;
      }
      case 'line': {
        let q = p;
        if (e.shiftKey) {
          const ang = Math.atan2(p.y - cur.other.y, p.x - cur.other.x);
          const st = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
          const len = Math.hypot(p.x - cur.other.x, p.y - cur.other.y);
          q = { x: cur.other.x + Math.cos(st) * len, y: cur.other.y + Math.sin(st) * len };
        }
        const a = cur.end === 'a' ? q : cur.other, b = cur.end === 'a' ? cur.other : q;
        edit(d.id, (pr) => {
          const x = findElem(pr.slides[d.cur].elements, cur.id);
          if (!x) return;
          Object.assign(x, { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) });
          x.flipH = b.x < a.x || undefined;
          x.flipV = b.y < a.y || undefined;
        }, cur.key);
        return;
      }
      case 'rotate': {
        let ang = (Math.atan2(p.y - cur.c.y, p.x - cur.c.x) * 180) / Math.PI + 90;
        ang = ((ang % 360) + 360) % 360;
        if (e.shiftKey) ang = Math.round(ang / 15) * 15;
        else for (const s of [0, 90, 180, 270, 360]) if (Math.abs(ang - s) < 3) ang = s % 360;
        edit(d.id, (pr) => {
          const x = findElem(pr.slides[d.cur].elements, cur.id);
          if (x) x.rot = ang || undefined;
        }, cur.key);
        return;
      }
      case 'crop': {
        const { f, crop, handle } = cur;
        const fw = f.w / (1 - crop.l - crop.r), fh = f.h / (1 - crop.t - crop.b);
        const fx = f.x - crop.l * fw, fy = f.y - crop.t * fh;
        let x1 = f.x, y1 = f.y, x2 = f.x + f.w, y2 = f.y + f.h;
        const sx = HX[handle], sy = HY[handle];
        if (sx < 0) x1 = Math.max(fx, Math.min(p.x, x2 - 4));
        if (sx > 0) x2 = Math.min(fx + fw, Math.max(p.x, x1 + 4));
        if (sy < 0) y1 = Math.max(fy, Math.min(p.y, y2 - 4));
        if (sy > 0) y2 = Math.min(fy + fh, Math.max(p.y, y1 + 4));
        edit(d.id, (pr) => {
          const x = findElem(pr.slides[d.cur].elements, cur.id);
          if (!x || x.kind !== 'image') return;
          Object.assign(x, { x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
          x.crop = { l: (x1 - fx) / fw, t: (y1 - fy) / fh, r: (fx + fw - x2) / fw, b: (fy + fh - y2) / fh };
        }, cur.key);
        return;
      }
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const cur = gRef.current;
    setG(null);
    setGuides({ x: [], y: [] });
    if (!cur || !slide) return;
    if (cur.kind === 'draw') {
      const { a, b } = cur;
      let f = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
      const line = isLineGeom(cur.tool) || cur.tool === 'arrow';
      useSlides.getState().set({ tool: null });
      if (f.w < 3 && f.h < 3) f = line ? { x: a.x, y: a.y, w: 150, h: 0 } : cur.tool === 'text' ? { x: a.x, y: a.y, w: 300, h: 40 } : { x: a.x - 60, y: a.y - 45, w: 120, h: 90 };
      else if (e.shiftKey && !line) f.w = f.h = Math.max(f.w, f.h);
      if (cur.tool === 'text') act.insertTextBox(f);
      else if (line) {
        act.insertShape(cur.tool === 'arrow' ? 'arrow' : 'line', f);
        // Lines keep the drawn direction.
        const id = useSlides.getState().docs[d.id]?.sel[0];
        if (id && (b.x < a.x || b.y < a.y)) edit(d.id, (p) => {
          const x = findElem(p.slides[d.cur].elements, id);
          if (x) {
            x.flipH = b.x < a.x || undefined;
            x.flipV = b.y < a.y || undefined;
          }
        }, `draw${id}`);
      } else act.insertShape(cur.tool, f);
      return;
    }
    if (cur.kind === 'marquee') {
      const x1 = Math.min(cur.a.x, cur.b.x), y1 = Math.min(cur.a.y, cur.b.y), x2 = Math.max(cur.a.x, cur.b.x), y2 = Math.max(cur.a.y, cur.b.y);
      if (x2 - x1 < 2 && y2 - y1 < 2) return;
      const hits = els.filter((el) => !el.hidden && el.x >= x1 && el.y >= y1 && el.x + el.w <= x2 && el.y + el.h <= y2).map((el) => el.id);
      select(d.id, { sel: cur.add ? [...new Set([...sel, ...hits])] : hits });
      return;
    }
    if (cur.kind === 'move' && !cur.moved) {
      const el = findElem(slide.elements, cur.id);
      const empty = el?.kind === 'shape' && el.ph && !(el.text?.paras.some((p) => p.runs.some((r) => r.t)));
      // Second click on a selected text shape (or any click on an empty placeholder) edits it.
      if (el && canEditText(el) && el.kind === 'shape' && (cur.wasSelected || empty)) startEditing(d, el.id, { at: { x: e.clientX, y: e.clientY } });
      else if (el?.kind === 'table' && cur.wasSelected) {
        const td = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest('td[data-cell]');
        if (td) startEditing(d, `${el.id}:${td.getAttribute('data-cell')}`, { at: { x: e.clientX, y: e.clientY } });
      }
    }
  };

  // ---------------------------------------------------------------- context menu
  const onContextMenu = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('.sl-editing')) return;
    e.preventDefault();
    const target = (e.target as HTMLElement).closest('[data-eid]');
    const id = target?.getAttribute('data-eid');
    let ids = sel;
    if (id && !sel.includes(id)) {
      const top = els.find((x) => x.id === id || (x.kind === 'group' && findElem(x.children, id)));
      if (top) {
        ids = [top.id];
        select(d.id, { sel: ids, editing: null });
      }
    }
    const el = ids.length === 1 && slide ? findElem(slide.elements, ids[0]) : undefined;
    const has = !!ids.length;
    const clip = !!useSlides.getState().clip;
    const items: MenuItem[] = has
      ? [
          { label: 'Cut', icon: Scissors, shortcut: 'Ctrl+X', onSelect: () => act.copySelection(true) },
          { label: 'Copy', icon: Copy, shortcut: 'Ctrl+C', onSelect: () => act.copySelection() },
          { label: 'Paste', icon: ClipboardPaste, shortcut: 'Ctrl+V', disabled: !clip, onSelect: () => act.pasteClip() },
          { label: 'Duplicate', icon: CopyPlus, shortcut: 'Ctrl+D', onSelect: () => act.duplicateSelection() },
          { label: 'Delete', icon: Trash2, shortcut: 'Delete', onSelect: () => act.deleteSelection() },
          { separator: true },
          ...(canEditText(el) && el?.kind === 'shape' ? [{ label: 'Edit text', icon: Type, onSelect: () => startEditing(d, el.id, { all: false }) }] : []),
          ...(el?.kind === 'image' ? [{ label: 'Crop', icon: Crop, onSelect: () => act.toggleCrop() }] : []),
          { label: 'Bring to front', icon: BringToFront, onSelect: () => act.zOrder('front') },
          { label: 'Send to back', icon: SendToBack, onSelect: () => act.zOrder('back') },
          ...(ids.length > 1 ? [{ label: 'Group', icon: Group, shortcut: 'Ctrl+G', onSelect: () => act.group() }] : []),
          ...(el?.kind === 'group' ? [{ label: 'Ungroup', icon: Ungroup, shortcut: 'Ctrl+Shift+G', onSelect: () => act.ungroup() }] : []),
          { separator: true },
          { label: 'Format…', icon: Paintbrush, onSelect: () => useSlides.getState().set({ panel: true, panelTab: 'format' }) },
        ]
      : [
          { label: 'Paste', icon: ClipboardPaste, shortcut: 'Ctrl+V', disabled: !clip, onSelect: () => act.pasteClip() },
          { label: 'New slide', icon: Plus, onSelect: () => act.addSlide() },
          { label: 'Layout', icon: LayoutTemplate, submenu: d.pres.layouts.map((l) => ({ label: l.name, onSelect: () => act.setLayout(l.id) })) },
          { label: 'Format background…', icon: Paintbrush, onSelect: () => { select(d.id, { sel: [] }); useSlides.getState().set({ panel: true, panelTab: 'format' }); } },
        ];
    openContextMenu(e, items);
  };

  // ---------------------------------------------------------------- text editor
  const editingKey = d.editing;
  const ctx: RenderCtx = useMemo(() => {
    const base = makeCtx(pres, slide, d.media, { prompts: true });
    if (!editingKey || !slide) return base;
    const [eid] = editingKey.split(':');
    const el = findElem(slide.elements, eid);
    const body = bodyOf(el, editingKey);
    if (!body) return base;
    return {
      ...base,
      editor: {
        id: editingKey,
        render: (_e: Elem, c: RenderCtx, inh: Inherited) => {
          const pend = { ...pendingEdit };
          pendingEdit.text = pendingEdit.at = pendingEdit.all = undefined;
          return (
            <TextEditor
              key={editingKey}
              body={body}
              inh={inh}
              ctx={c}
              defColor={el?.kind === 'shape' ? (el as ShapeElem).styleText : el?.kind === 'table' && (el as TableElem).firstRow && editingKey.split(':')[1] === '0' && (el as TableElem).styleId ? 'lt1' : undefined}
              initialText={pend.text}
              selectAll={pend.all}
              clickAt={pend.at}
              onChange={(b) => edit(d.id, (p) => setBody(p, d.cur, editingKey, b), `type:${editingKey}`)}
              onExit={() => {
                select(d.id, { editing: null });
                wrap.current?.focus({ preventScroll: true });
              }}
            />
          );
        },
      },
    };
  }, [pres, slide, d.media, editingKey, d.id, d.cur]);

  // Leaving a slide or document ends text editing.
  useEffect(() => () => void 0, [d.cur]);

  // ---------------------------------------------------------------- overlay
  const box = (f: Frame, rot = 0, extra: CSSProperties = {}): CSSProperties => ({ left: f.x * ppt, top: f.y * ppt, width: Math.max(1, f.w * ppt), height: Math.max(1, f.h * ppt), transform: rot ? `rotate(${rot}deg)` : undefined, ...extra });
  const single = selEls.length === 1 ? selEls[0] : null;
  const isLine = single && single.kind === 'shape' && (single.cxn || isLineGeom(single.geom));
  const cropping = d.cropping && single?.id === d.cropping && single.kind === 'image' ? single : null;
  const showHandles = !d.editing && selEls.length > 0;
  const groupBox = selEls.length > 1 ? bounds(selEls) : null;

  return (
    <div
      className={`sl-canvas${tool ? ' drawing' : ''}`}
      ref={wrap}
      tabIndex={-1}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onContextMenu={onContextMenu}
      data-testid="slide-canvas"
    >
      <div className="sl-stage" style={{ width: stageW, height: stageH }}>
        <div className="sl-page" ref={page} style={{ left, top, width: pageW, height: pageH }}>
          {slide ? (
            <div className="sl-scale" style={{ transform: `scale(${k})` }}>
              <SlideContent slide={slide} ctx={ctx} />
            </div>
          ) : (
            <div className="sl-empty-deck">
              <p>This presentation has no slides.</p>
              <button className="btn btn-primary" onClick={() => act.addSlide()}>
                <Plus size={14} /> New slide
              </button>
            </div>
          )}
          <div className="sl-overlay">
            {cropping && (() => {
              const c = cropping.crop ?? { l: 0, t: 0, r: 0, b: 0 };
              const fw = cropping.w / (1 - c.l - c.r), fh = cropping.h / (1 - c.t - c.b);
              const url = d.media.get(cropping.media)?.url;
              return url ? <img className="sl-crop-ghost" src={url} alt="" style={box({ x: cropping.x - c.l * fw, y: cropping.y - c.t * fh, w: fw, h: fh })} /> : null;
            })()}
            {selEls.map((el) => (
              <div key={el.id} className={`sl-selbox${d.editing?.startsWith(el.id) ? ' editing' : ''}${cropping ? ' cropping' : ''}`} style={box(el, el.rot)}>
                {showHandles && single === el && !isLine && (
                  <>
                    {HANDLES.map((h) => (
                      <span key={h} className={`sl-h sl-h-${h}${cropping ? ' crop' : ''}`} onPointerDown={(e) => onHandleDown(e, h)} />
                    ))}
                    {!cropping && <span className="sl-h sl-h-rot" onPointerDown={(e) => onHandleDown(e, 'rot')} title="Rotate" />}
                  </>
                )}
              </div>
            ))}
            {showHandles && isLine && single && (() => {
              const sx = single.flipH ? single.x + single.w : single.x, sy = single.flipV ? single.y + single.h : single.y;
              const ex = single.flipH ? single.x : single.x + single.w, ey = single.flipV ? single.y : single.y + single.h;
              return (
                <>
                  <span className="sl-h sl-h-end" style={{ left: sx * ppt, top: sy * ppt }} onPointerDown={(e) => onHandleDown(e, 'a')} />
                  <span className="sl-h sl-h-end" style={{ left: ex * ppt, top: ey * ppt }} onPointerDown={(e) => onHandleDown(e, 'b')} />
                </>
              );
            })()}
            {groupBox && showHandles && (
              <div className="sl-selbox multi" style={box(groupBox)}>
                {HANDLES.map((h) => (
                  <span key={h} className={`sl-h sl-h-${h}`} onPointerDown={(e) => onHandleDown(e, h)} />
                ))}
              </div>
            )}
            {guides.x.map((x, i) => (
              <div key={`gx${i}`} className="sl-guide v" style={{ left: x * ppt }} />
            ))}
            {guides.y.map((y, i) => (
              <div key={`gy${i}`} className="sl-guide h" style={{ top: y * ppt }} />
            ))}
            {g?.kind === 'marquee' && <div className="sl-marquee" style={box({ x: Math.min(g.a.x, g.b.x), y: Math.min(g.a.y, g.b.y), w: Math.abs(g.b.x - g.a.x), h: Math.abs(g.b.y - g.a.y) })} />}
            {g?.kind === 'draw' && <div className="sl-marquee draw" style={box({ x: Math.min(g.a.x, g.b.x), y: Math.min(g.a.y, g.b.y), w: Math.abs(g.b.x - g.a.x), h: Math.abs(g.b.y - g.a.y) })} />}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Ids of every element on a slide (for tests and the animation pane). */
export function allIds(els: Elem[]): string[] {
  const out: string[] = [];
  walk(els, (e) => out.push(e.id));
  return out;
}

export { runCommand };
