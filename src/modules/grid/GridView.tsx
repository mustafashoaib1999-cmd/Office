import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { registerZoom, zoomTo } from '../../services/zoom';
import { ArrowDownAZ, ArrowUpAZ, ClipboardPaste, Copy, Eraser, Scissors, Trash2, EyeOff, Eye, MoveHorizontal, MoveVertical, FilterX, BetweenHorizontalStart, BetweenVerticalStart } from 'lucide-react';
import { useTick } from '../../state/tick';
import { openContextMenu, type MenuItem } from '../../components/Menu';
import { Popover, type Anchor } from '../../components/Popover';
import { runCommand } from '../../services/commands';
import { type GridSession, sel, setSel, selectCell, extendTo, useGridView, canPointAt } from './session';
import { Geo, drawSheet, readColors, cssFont, fillHandleRect, filterButtonRect, formulaRefs, REF_COLORS, type DrawState } from './render';
import {
  beginEdit, cancelEdit, commitEdit, move, moveWithin, selectAll, selectColumns, selectRows, copySelection, pasteText, autofitCols, autofitRows,
  dataEdge, isWholeCols, isWholeRows, nav,
} from './actions';
import { type Range, MAX_ROWS, MAX_COLS, mergeAt, norm, a1, rangeA1, inRange } from './model';

type Drag =
  | { kind: 'select' }
  | { kind: 'cols'; anchor: number }
  | { kind: 'rows'; anchor: number }
  | { kind: 'fill'; src: Range; to: Range | null }
  | { kind: 'resizeCol'; col: number; start: number; startW: number; cols: number[] }
  | { kind: 'resizeRow'; row: number; start: number; startH: number; rows: number[] }
  | { kind: 'ref'; anchor: { r: number; c: number } };

const RESIZE_SLOP = 4;

export function GridView({ s }: { s: GridSession }) {
  useTick((t) => t.n);
  const book = s.book;
  const sheet = book.active;
  const zoom = useGridView((v) => v.zoom) / 100;
  const headings = useGridView((v) => v.headings);
  useGridView((v) => v.showFormulas);
  const editing = useGridView((v) => (v.editing && v.editing.id === s.id && v.editing.sheet === sheet ? v.editing : null));
  useGridView((v) => v.clip);
  useGridView((v) => v.v);

  const wrapRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imeRef = useRef<HTMLTextAreaElement>(null);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const [size, setSize] = useState({ w: 800, h: 500 });
  const [extent, setExtent] = useState({ rows: 1000, cols: 52 });
  const drag = useRef<Drag | null>(null);
  const [overlay, setOverlay] = useState<{ fillTo: Range | null; guide: DrawState['guide'] }>({ fillTo: null, guide: null });
  const [filterMenu, setFilterMenu] = useState<{ col: number; anchor: Anchor } | null>(null);
  const lastPointer = useRef<{ x: number; y: number } | null>(null);
  const autoScroll = useRef<number | null>(null);

  const used = book.used(sheet);
  const cur = sel(s);
  const rowsExtent = Math.min(MAX_ROWS, Math.max(extent.rows, used.rows + 60, cur.focus.r + 40));
  const colsExtent = Math.min(MAX_COLS, Math.max(extent.cols, used.cols + 15, cur.focus.c + 10));

  const geo = useCallback(() => {
    const el = scrollRef.current;
    return new Geo(book, book.active, zoom, el?.scrollLeft ?? 0, el?.scrollTop ?? 0, size.w, size.h, headings, rowsExtent);
  }, [book, zoom, size, headings, rowsExtent]);

  // ------------------------------------------------------------ drawing
  const draw = useCallback(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const dpr = window.devicePixelRatio || 1;
    const W = Math.round(size.w * dpr);
    const H = Math.round(size.h * dpr);
    if (cv.width !== W || cv.height !== H) {
      cv.width = W;
      cv.height = H;
    }
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const g = geo();
    const st = useGridView.getState();
    const ed = st.editing && st.editing.id === s.id && st.editing.sheet === book.active ? st.editing : null;
    const c0 = sel(s);
    const refs = ed ? formulaRefs(ed.text).map((r, i) => ({ range: r.range, color: REF_COLORS[i % REF_COLORS.length] })) : [];
    drawSheet(
      ctx,
      g,
      {
        sel: c0.range,
        active: { r: c0.r, c: c0.c },
        editing: !!ed,
        fillTo: overlayRef.current.fillTo,
        clip: st.clip && st.clip.id === s.id && st.clip.sheet === book.active ? st.clip.range : null,
        refs,
        showFormulas: st.showFormulas,
        guide: overlayRef.current.guide,
      },
      readColors(wrapRef.current ?? document.body),
    );
  }, [geo, size, s, book]);
  const overlayRef = useRef(overlay);
  overlayRef.current = overlay;

  useLayoutEffect(() => {
    draw();
  });

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // Restore this sheet's scroll position when switching sheets / tabs.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const sc = s.scroll[sheet];
    if (el && sc) {
      el.scrollLeft = sc.x;
      el.scrollTop = sc.y;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet, s]);

  const onScroll = () => {
    const el = scrollRef.current!;
    s.scroll[book.active] = { x: el.scrollLeft, y: el.scrollTop };
    if (el.scrollTop + el.clientHeight * 3 > el.scrollHeight && extent.rows < MAX_ROWS) setExtent((e) => ({ ...e, rows: Math.min(MAX_ROWS, Math.max(e.rows, rowsExtent) + 1000) }));
    if (el.scrollLeft + el.clientWidth * 2 > el.scrollWidth && extent.cols < MAX_COLS) setExtent((e) => ({ ...e, cols: Math.min(MAX_COLS, Math.max(e.cols, colsExtent) + 26) }));
    requestAnimationFrame(draw);
  };

  // Keep the focus cell in view after keyboard moves.
  const ensureVisible = useCallback(
    (r: number, c: number) => {
      const el = scrollRef.current;
      if (!el) return;
      const g = geo();
      const z = g.z;
      if (r >= g.fr) {
        const top = (g.rows.pos(r) - g.rows.pos(g.fr)) * z;
        const viewH = g.h - g.hh - g.fh;
        if (top < el.scrollTop) el.scrollTop = top;
        else if (top + g.rh(r) > el.scrollTop + viewH) el.scrollTop = top + g.rh(r) - viewH;
      }
      if (c >= g.fc) {
        const left = (g.cols.pos(c) - g.cols.pos(g.fc)) * z;
        const viewW = g.w - g.hw - g.fw;
        if (left < el.scrollLeft) el.scrollLeft = left;
        else if (left + g.cw(c) > el.scrollLeft + viewW) el.scrollLeft = Math.min(left, left + g.cw(c) - viewW);
      }
    },
    [geo],
  );
  const revealFocus = () => {
    requestAnimationFrame(() => {
      const c0 = sel(s);
      ensureVisible(c0.focus.r, c0.focus.c);
    });
  };
  // Reveal after external selection changes (Name box, Go To, Find).
  const reveal = useGridView((v) => v.v);
  useEffect(() => {
    if (!drag.current) {
      const c0 = sel(s);
      ensureVisible(c0.focus.r, c0.focus.c);
    }
  }, [reveal, ensureVisible, s]);

  // ------------------------------------------------------------ focus
  const focusGrid = useCallback(() => {
    const ed = useGridView.getState().editing;
    if (ed && ed.id === s.id && ed.from === 'cell') editorRef.current?.focus();
    else if (!ed) imeRef.current?.focus({ preventScroll: true });
  }, [s]);
  useEffect(() => {
    const t = setTimeout(focusGrid, 30);
    return () => clearTimeout(t);
  }, [focusGrid, s.id]);
  useEffect(() => {
    if (!editing) {
      if (document.activeElement === editorRef.current || document.activeElement === document.body) imeRef.current?.focus({ preventScroll: true });
    } else if (editing.from === 'cell' && editorRef.current && document.activeElement !== editorRef.current) {
      editorRef.current.focus();
      editorRef.current.setSelectionRange(editing.caret, editing.caret);
    }
  }, [editing?.from, !!editing]); // eslint-disable-line react-hooks/exhaustive-deps

  // ------------------------------------------------------------ pointer
  const local = (e: { clientX: number; clientY: number }) => {
    const r = scrollRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const hit = (x: number, y: number) => {
    const g = geo();
    if (x < g.hw && y < g.hh) return { area: 'corner' as const, g };
    if (y < g.hh) {
      const c = g.colAt(x);
      // Resize handle: near the right edge of a column (or the left edge of the next).
      const right = g.x(c) + g.cw(c);
      if (Math.abs(x - right) <= RESIZE_SLOP) return { area: 'colEdge' as const, c, g };
      const left = g.x(c);
      if (Math.abs(x - left) <= RESIZE_SLOP && c > 0) return { area: 'colEdge' as const, c: g.cols.prev(c - 1), g };
      return { area: 'colHeader' as const, c, g };
    }
    if (x < g.hw) {
      const r = g.rowAt(y);
      const bottom = g.y(r) + g.rh(r);
      if (Math.abs(y - bottom) <= RESIZE_SLOP) return { area: 'rowEdge' as const, r, g };
      if (Math.abs(y - g.y(r)) <= RESIZE_SLOP && r > 0) return { area: 'rowEdge' as const, r: g.rows.prev(r - 1), g };
      return { area: 'rowHeader' as const, r, g };
    }
    const r = g.rowAt(y);
    const c = g.colAt(x);
    const c0 = sel(s);
    const fh = fillHandleRect(g, c0.range);
    if (!useGridView.getState().editing && x >= fh.x && x <= fh.x + fh.w && y >= fh.y && y <= fh.y + fh.h) return { area: 'fill' as const, r, c, g };
    const f = book.sheets[book.active].filter;
    if (f && r === f.range.r1 && c >= f.range.c1 && c <= f.range.c2) {
      const b = filterButtonRect(g, r, c);
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return { area: 'filter' as const, r, c, g, b };
    }
    return { area: 'cell' as const, r, c, g };
  };

  /** While typing a formula, clicking a cell inserts its reference at the caret. */
  const insertRef = (range: Range) => {
    const ed = useGridView.getState().editing;
    if (!ed) return;
    const sheetPrefix = ed.sheet !== book.active ? `${quoteSheet(book.sheets[book.active].name)}!` : '';
    const ref = sheetPrefix + rangeA1(norm(range));
    const start = ed.ref ? ed.ref.start : ed.caret;
    const end = ed.ref ? ed.ref.end : ed.caret;
    const text = ed.text.slice(0, start) + ref + ed.text.slice(end);
    useGridView.getState().set({
      editing: { ...ed, text, caret: start + ref.length, ref: { start, end: start + ref.length, anchor: ed.ref?.anchor ?? { r: range.r1, c: range.c1 } } },
    });
    requestAnimationFrame(() => {
      const t = ed.from === 'bar' ? (document.querySelector('.fx-input') as HTMLTextAreaElement | null) : editorRef.current;
      t?.focus();
      t?.setSelectionRange(start + ref.length, start + ref.length);
    });
  };

  const pointing = () => {
    const ed = useGridView.getState().editing;
    return !!ed && ed.id === s.id && (canPointAt(ed.text, ed.caret) || (!!ed.ref && ed.ref.end === ed.caret));
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const { x, y } = local(e);
    const h = hit(x, y);
    const ed = useGridView.getState().editing;
    if (ed && ed.id === s.id) {
      if (pointing() && h.area === 'cell') {
        e.preventDefault();
        const m = mergeAt(book.sheets[book.active], h.r, h.c);
        drag.current = { kind: 'ref', anchor: { r: h.r, c: h.c } };
        insertRef(m ?? { r1: h.r, c1: h.c, r2: h.r, c2: h.c });
        scrollRef.current!.setPointerCapture(e.pointerId);
        return;
      }
      commitEdit();
    }
    e.preventDefault();
    imeRef.current?.focus({ preventScroll: true });
    scrollRef.current!.setPointerCapture(e.pointerId);
    lastPointer.current = { x, y };
    const c0 = sel(s);
    switch (h.area) {
      case 'corner':
        setSel(s, { ...c0, range: { r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: MAX_COLS - 1 } });
        return;
      case 'colEdge': {
        const cols = isWholeCols(c0.range) && h.c >= c0.range.c1 && h.c <= c0.range.c2 ? rangeList(c0.range.c1, c0.range.c2) : [h.c];
        drag.current = { kind: 'resizeCol', col: h.c, start: x, startW: h.g.cols.sizeOf(h.c), cols };
        setOverlay({ fillTo: null, guide: { axis: 'x', at: x } });
        return;
      }
      case 'rowEdge': {
        const rows = isWholeRows(c0.range) && h.r >= c0.range.r1 && h.r <= c0.range.r2 ? rangeList(c0.range.r1, c0.range.r2) : [h.r];
        drag.current = { kind: 'resizeRow', row: h.r, start: y, startH: h.g.rows.sizeOf(h.r), rows };
        setOverlay({ fillTo: null, guide: { axis: 'y', at: y } });
        return;
      }
      case 'colHeader': {
        const anchor = e.shiftKey ? c0.range.c1 : h.c;
        if (e.shiftKey && isWholeCols(c0.range)) {
          const a = c0.c;
          setSel(s, { ...c0, range: { r1: 0, r2: MAX_ROWS - 1, c1: a, c2: h.c }, focus: { r: c0.r, c: h.c } });
        } else setSel(s, { r: firstVisibleRow(h.g), c: h.c, range: { r1: 0, r2: MAX_ROWS - 1, c1: h.c, c2: h.c }, focus: { r: 0, c: h.c } });
        drag.current = { kind: 'cols', anchor: e.shiftKey ? anchor : h.c };
        return;
      }
      case 'rowHeader': {
        if (e.shiftKey && isWholeRows(c0.range)) setSel(s, { ...c0, range: { c1: 0, c2: MAX_COLS - 1, r1: c0.r, r2: h.r }, focus: { r: h.r, c: c0.c } });
        else setSel(s, { r: h.r, c: firstVisibleCol(h.g), range: { c1: 0, c2: MAX_COLS - 1, r1: h.r, r2: h.r }, focus: { r: h.r, c: 0 } });
        drag.current = { kind: 'rows', anchor: e.shiftKey ? c0.r : h.r };
        return;
      }
      case 'fill':
        drag.current = { kind: 'fill', src: book.clipToUsed(book.active, c0.range), to: null };
        return;
      case 'filter': {
        const r = scrollRef.current!.getBoundingClientRect();
        setFilterMenu({ col: h.c, anchor: { x: r.left + h.b.x, y: r.top + h.b.y, h: h.b.h } });
        drag.current = null;
        return;
      }
      case 'cell':
        nav.tabCol = null;
        if (e.shiftKey) extendTo(s, h.r, h.c);
        else selectCell(s, h.r, h.c);
        drag.current = { kind: 'select' };
        return;
    }
  };

  const dragTo = (x: number, y: number) => {
    const d = drag.current;
    if (!d) return;
    const g = geo();
    const r = g.rowAt(Math.max(g.hh + 1, y));
    const c = g.colAt(Math.max(g.hw + 1, x));
    const c0 = sel(s);
    switch (d.kind) {
      case 'select':
        if (r !== c0.focus.r || c !== c0.focus.c) extendTo(s, r, c);
        break;
      case 'cols':
        setSel(s, { ...c0, range: { r1: 0, r2: MAX_ROWS - 1, c1: d.anchor, c2: c }, focus: { r: c0.focus.r, c } });
        break;
      case 'rows':
        setSel(s, { ...c0, range: { c1: 0, c2: MAX_COLS - 1, r1: d.anchor, r2: r }, focus: { r, c: c0.focus.c } });
        break;
      case 'ref':
        insertRef({ r1: d.anchor.r, c1: d.anchor.c, r2: r, c2: c });
        break;
      case 'fill': {
        const src = d.src;
        // Extend in the dominant direction only, like desktop spreadsheets.
        const dr = r > src.r2 ? r - src.r2 : r < src.r1 ? r - src.r1 : 0;
        const dc = c > src.c2 ? c - src.c2 : c < src.c1 ? c - src.c1 : 0;
        let to: Range | null = null;
        if (Math.abs(dr) * 1.0 >= Math.abs(dc) && dr) to = dr > 0 ? { ...src, r2: r } : { ...src, r1: r };
        else if (dc) to = dc > 0 ? { ...src, c2: c } : { ...src, c1: c };
        d.to = to;
        setOverlay({ fillTo: to, guide: null });
        break;
      }
      case 'resizeCol': {
        const w = Math.max(0, d.startW + (x - d.start) / g.z);
        setOverlay({ fillTo: null, guide: { axis: 'x', at: g.x(d.col) + w * g.z } });
        break;
      }
      case 'resizeRow': {
        const h = Math.max(0, d.startH + (y - d.start) / g.z);
        setOverlay({ fillTo: null, guide: { axis: 'y', at: g.y(d.row) + h * g.z } });
        break;
      }
    }
  };

  const stopAutoScroll = () => {
    if (autoScroll.current !== null) {
      clearInterval(autoScroll.current);
      autoScroll.current = null;
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const { x, y } = local(e);
    const d = drag.current;
    if (!d) {
      const h = hit(x, y);
      const el = scrollRef.current!;
      el.style.cursor =
        h.area === 'colEdge' ? 'col-resize' : h.area === 'rowEdge' ? 'row-resize' : h.area === 'fill' ? 'crosshair' : h.area === 'colHeader' ? 's-resize' : h.area === 'rowHeader' ? 'e-resize' : h.area === 'filter' || h.area === 'corner' ? 'default' : 'cell';
      return;
    }
    lastPointer.current = { x, y };
    dragTo(x, y);
    // Auto-scroll when dragging past the edges.
    const g = geo();
    const outside = x > g.w - 4 || y > g.h - 4 || (x < g.hw + g.fw && d.kind !== 'resizeCol' && d.kind !== 'rows') || (y < g.hh + g.fh && d.kind !== 'resizeRow' && d.kind !== 'cols');
    if (outside && d.kind !== 'resizeCol' && d.kind !== 'resizeRow' && autoScroll.current === null) {
      autoScroll.current = window.setInterval(() => {
        const p = lastPointer.current;
        const el = scrollRef.current;
        if (!p || !el || !drag.current) return stopAutoScroll();
        const gg = geo();
        const step = 20;
        if (p.x > gg.w - 4) el.scrollLeft += step;
        else if (p.x < gg.hw + gg.fw && el.scrollLeft > 0) el.scrollLeft -= step;
        if (p.y > gg.h - 4) el.scrollTop += step;
        else if (p.y < gg.hh + gg.fh && el.scrollTop > 0) el.scrollTop -= step;
        dragTo(p.x, p.y);
      }, 40);
    } else if (!outside) stopAutoScroll();
  };

  const onPointerUp = (e: React.PointerEvent) => {
    stopAutoScroll();
    const d = drag.current;
    drag.current = null;
    try {
      scrollRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      /* not captured */
    }
    if (!d) return;
    const { x, y } = local(e);
    const g = geo();
    if (d.kind === 'resizeCol') {
      const w = Math.max(0, Math.round(d.startW + (x - d.start) / g.z));
      setOverlay({ fillTo: null, guide: null });
      if (w !== d.startW) {
        if (w === 0) book.setHidden(book.active, 'col', d.cols, true);
        else book.setColWidth(book.active, d.cols, w);
      }
    } else if (d.kind === 'resizeRow') {
      const h = Math.max(0, Math.round(d.startH + (y - d.start) / g.z));
      setOverlay({ fillTo: null, guide: null });
      if (h !== d.startH) {
        if (h === 0) book.setHidden(book.active, 'row', d.rows, true);
        else book.setRowHeight(book.active, d.rows, h);
      }
    } else if (d.kind === 'fill') {
      setOverlay({ fillTo: null, guide: null });
      if (d.to) {
        const to = d.to;
        const inside = to.r1 >= d.src.r1 && to.r2 <= d.src.r2 && to.c1 >= d.src.c1 && to.c2 <= d.src.c2;
        if (!inside) {
          book.fill(book.active, d.src, to);
          const c0 = sel(s);
          setSel(s, { ...c0, range: { r1: Math.min(to.r1, d.src.r1), c1: Math.min(to.c1, d.src.c1), r2: Math.max(to.r2, d.src.r2), c2: Math.max(to.c2, d.src.c2) } });
        }
      }
    } else if (d.kind === 'select' || d.kind === 'cols' || d.kind === 'rows') {
      // Format Painter: apply the copied format to what was just selected.
      const painter = useGridView.getState().painter;
      if (painter) {
        useGridView.getState().set({ painter: null });
        book.setStyle(book.active, sel(s).range, () => ({ ...(painter.style as object) }), 'Format Painter');
      }
    } else if (d.kind === 'ref') {
      const ed = useGridView.getState().editing;
      if (ed?.from === 'bar') (document.querySelector('.fx-input') as HTMLTextAreaElement | null)?.focus();
      else editorRef.current?.focus();
    }
    if (d.kind !== 'ref' && !useGridView.getState().editing) imeRef.current?.focus({ preventScroll: true });
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    const { x, y } = local(e);
    const h = hit(x, y);
    const c0 = sel(s);
    if (h.area === 'colEdge') {
      const cols = isWholeCols(c0.range) && h.c >= c0.range.c1 && h.c <= c0.range.c2 ? rangeList(c0.range.c1, c0.range.c2) : [h.c];
      autofitCols(s, cols, (st) => cssFont(st, 1));
    } else if (h.area === 'rowEdge') {
      const rows = isWholeRows(c0.range) && h.r >= c0.range.r1 && h.r <= c0.range.r2 ? rangeList(c0.range.r1, c0.range.r2) : [h.r];
      autofitRows(s, rows);
    } else if (h.area === 'cell') {
      beginEdit(s, null, 'edit');
    } else if (h.area === 'fill') {
      // Double-click the fill handle: fill down as far as the column to the left has data.
      const src = book.clipToUsed(book.active, c0.range);
      const probe = src.c1 > 0 ? src.c1 - 1 : src.c2 + 1;
      let r = src.r2;
      while (r + 1 < MAX_ROWS && !book.isEmpty(book.active, r + 1, probe)) r++;
      if (r > src.r2) book.fill(book.active, src, { ...src, r2: r });
    }
  };

  // Ctrl+wheel and touchpad pinch are handled by the shared zoom controller (services/zoom).
  useEffect(
    () =>
      registerZoom('grid', {
        get: () => useGridView.getState().zoom,
        set: (z) => useGridView.getState().set({ zoom: z }),
        reset: () => zoomTo(100),
        min: 10,
        max: 400,
        scroller: () => scrollRef.current,
      }),
    [],
  );

  // ------------------------------------------------------------ context menu
  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    const { x, y } = local(e);
    const h = hit(x, y);
    const c0 = sel(s);
    if (useGridView.getState().editing) commitEdit();
    if (h.area === 'cell' || h.area === 'fill' || h.area === 'filter') {
      if (!inRange(c0.range, h.r, h.c)) selectCell(s, h.r, h.c);
    } else if (h.area === 'colHeader' && !(isWholeCols(c0.range) && h.c >= c0.range.c1 && h.c <= c0.range.c2)) {
      setSel(s, { r: 0, c: h.c, range: { r1: 0, r2: MAX_ROWS - 1, c1: h.c, c2: h.c }, focus: { r: 0, c: h.c } });
    } else if (h.area === 'rowHeader' && !(isWholeRows(c0.range) && h.r >= c0.range.r1 && h.r <= c0.range.r2)) {
      setSel(s, { r: h.r, c: 0, range: { c1: 0, c2: MAX_COLS - 1, r1: h.r, r2: h.r }, focus: { r: h.r, c: 0 } });
    }
    const g = sel(s).range;
    const cmd = (label: string, id: string, icon?: MenuItem['icon'], shortcut?: string): MenuItem => ({ label, icon, shortcut, onSelect: () => void runCommand(id) });
    const common: MenuItem[] = [
      cmd('Cut', 'grid.cut', Scissors, 'Ctrl+X'),
      cmd('Copy', 'grid.copy', Copy, 'Ctrl+C'),
      cmd('Paste', 'grid.paste', ClipboardPaste, 'Ctrl+V'),
      cmd('Paste values', 'grid.pasteValues', undefined, 'Ctrl+Shift+V'),
      { separator: true },
    ];
    let items: MenuItem[];
    if (isWholeCols(g)) {
      items = [
        ...common,
        cmd('Insert columns', 'grid.insertCols', BetweenVerticalStart),
        cmd('Delete columns', 'grid.deleteCols', Trash2),
        cmd('Clear contents', 'grid.clearContents', Eraser, 'Delete'),
        { separator: true },
        cmd('Column width…', 'grid.colWidth', MoveHorizontal),
        cmd('AutoFit column width', 'grid.autofitCols'),
        cmd('Hide', 'grid.hideCols', EyeOff),
        cmd('Unhide', 'grid.unhideCols', Eye),
      ];
    } else if (isWholeRows(g)) {
      items = [
        ...common,
        cmd('Insert rows', 'grid.insertRows', BetweenHorizontalStart),
        cmd('Delete rows', 'grid.deleteRows', Trash2),
        cmd('Clear contents', 'grid.clearContents', Eraser, 'Delete'),
        { separator: true },
        cmd('Row height…', 'grid.rowHeight', MoveVertical),
        cmd('AutoFit row height', 'grid.autofitRows'),
        cmd('Hide', 'grid.hideRows', EyeOff),
        cmd('Unhide', 'grid.unhideRows', Eye),
      ];
    } else {
      items = [
        ...common,
        cmd('Insert rows above', 'grid.insertRows', BetweenHorizontalStart),
        cmd('Insert columns left', 'grid.insertCols', BetweenVerticalStart),
        cmd('Delete rows', 'grid.deleteRows', Trash2),
        cmd('Delete columns', 'grid.deleteCols', Trash2),
        cmd('Clear contents', 'grid.clearContents', Eraser, 'Delete'),
        { separator: true },
        cmd('Sort A to Z', 'grid.sortAsc', ArrowDownAZ),
        cmd('Sort Z to A', 'grid.sortDesc', ArrowUpAZ),
        ...(book.sheets[book.active].filter ? [cmd('Clear filter', 'grid.clearFilter', FilterX)] : []),
        { separator: true },
        cmd(book.sheets[book.active].merges.some((m) => inRange(m, sel(s).r, sel(s).c)) ? 'Unmerge cells' : 'Merge & center', book.sheets[book.active].merges.some((m) => inRange(m, sel(s).r, sel(s).c)) ? 'grid.unmerge' : 'grid.merge'),
        cmd('Format as…', 'grid.formatCells', undefined, 'Ctrl+1'),
      ];
    }
    openContextMenu(e, items);
  };

  // ------------------------------------------------------------ keyboard (not editing)
  const visibleRows = () => {
    const g = geo();
    return Math.max(1, g.scrolledRows().length - 1);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const k = e.key;
    const done = () => {
      e.preventDefault();
      revealFocus();
    };
    const c0 = sel(s);
    switch (k) {
      case 'ArrowUp':
      case 'ArrowDown':
      case 'ArrowLeft':
      case 'ArrowRight': {
        if (e.altKey) return;
        const dr = k === 'ArrowUp' ? -1 : k === 'ArrowDown' ? 1 : 0;
        const dc = k === 'ArrowLeft' ? -1 : k === 'ArrowRight' ? 1 : 0;
        nav.tabCol = null;
        move(s, dr, dc, { extend: e.shiftKey, jump: ctrl });
        return done();
      }
      case 'Enter':
        if (ctrl || e.altKey) return;
        moveWithin(s, e.shiftKey ? -1 : 1, 0);
        return done();
      case 'Tab':
        if (ctrl) return;
        moveWithin(s, 0, e.shiftKey ? -1 : 1);
        return done();
      case 'Home': {
        const g = geo();
        const target = ctrl ? { r: g.rows.next(g.fr), c: g.cols.next(g.fc) } : { r: e.shiftKey ? c0.focus.r : c0.r, c: g.cols.next(0) };
        if (e.shiftKey) extendTo(s, target.r, target.c);
        else selectCell(s, target.r, target.c);
        return done();
      }
      case 'End': {
        if (!ctrl) return;
        const u = book.used(book.active);
        if (e.shiftKey) extendTo(s, Math.max(0, u.rows), Math.max(0, u.cols));
        else selectCell(s, Math.max(0, u.rows), Math.max(0, u.cols));
        return done();
      }
      case 'PageDown':
      case 'PageUp': {
        const n = visibleRows() * (k === 'PageDown' ? 1 : -1);
        if (e.altKey) move(s, 0, Math.sign(n) * 10, { extend: e.shiftKey });
        else if (ctrl) {
          const next = book.active + Math.sign(n);
          if (next >= 0 && next < book.sheets.length) book.setActive(next);
        } else {
          move(s, n, 0, { extend: e.shiftKey });
          const el = scrollRef.current!;
          el.scrollTop += n * 22 * zoom;
        }
        return done();
      }
      case 'Delete':
        if (ctrl) return;
        void runCommand('grid.clearContents');
        e.preventDefault();
        return;
      case 'Backspace':
        if (ctrl) return;
        e.preventDefault();
        beginEdit(s, '', 'enter');
        return;
      case 'F2':
        e.preventDefault();
        beginEdit(s, null, 'edit');
        return;
      case 'Escape':
        if (useGridView.getState().clip) {
          useGridView.getState().set({ clip: null });
          e.preventDefault();
        }
        return;
      case ' ':
        if (ctrl && !e.shiftKey) {
          selectColumns(s);
          return done();
        }
        if (e.shiftKey && !ctrl) {
          selectRows(s);
          return done();
        }
        if (ctrl && e.shiftKey) {
          selectAll(s);
          return done();
        }
        return;
      case 'a':
      case 'A':
        if (ctrl && !e.shiftKey && !e.altKey) {
          selectAll(s);
          return done();
        }
        return;
    }
  };

  const startTyping = (text: string) => {
    if (imeRef.current) imeRef.current.value = '';
    if (!text) return;
    const ed = useGridView.getState().editing;
    if (ed && ed.id === s.id) {
      // Keys typed before the cell editor took focus belong to the same entry.
      const t = ed.text.slice(0, ed.caret) + text + ed.text.slice(ed.caret);
      useGridView.getState().set({ editing: { ...ed, text: t, caret: ed.caret + text.length, ref: null } });
      editorRef.current?.focus();
      return;
    }
    beginEdit(s, text, 'enter');
  };

  // ------------------------------------------------------------ cell editor
  const g = geo();
  const editRect = (() => {
    if (!editing) return null;
    const m = mergeAt(book.sheets[book.active], editing.r, editing.c);
    return g.rect(m ?? { r1: editing.r, c1: editing.c, r2: editing.r, c2: editing.c });
  })();
  const editStyle = editing ? book.style(book.active, editing.r, editing.c) : undefined;

  const onEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    const ed = useGridView.getState().editing;
    if (!ed) return;
    const ctrl = e.ctrlKey || e.metaKey;
    // Text editing keys stay inside the editor.
    if (ctrl && /^[zyacvx]$/i.test(e.key)) {
      e.stopPropagation();
      return;
    }
    const finish = (dr: number, dc: number, all = false) => {
      e.preventDefault();
      commitEdit(all);
      if (!all) moveWithin(s, dr, dc);
      revealFocus();
      imeRef.current?.focus({ preventScroll: true });
    };
    switch (e.key) {
      case 'Enter':
        if (e.altKey) {
          e.preventDefault();
          const t = e.currentTarget;
          const pos = t.selectionStart;
          const text = ed.text.slice(0, pos) + '\n' + ed.text.slice(t.selectionEnd);
          useGridView.getState().set({ editing: { ...ed, text, caret: pos + 1, ref: null } });
          requestAnimationFrame(() => editorRef.current?.setSelectionRange(pos + 1, pos + 1));
          return;
        }
        return finish(e.shiftKey ? -1 : 1, 0, ctrl);
      case 'Tab':
        return finish(0, e.shiftKey ? -1 : 1);
      case 'Escape':
        e.preventDefault();
        e.stopPropagation();
        cancelEdit();
        imeRef.current?.focus({ preventScroll: true });
        return;
      case 'F2':
        e.preventDefault();
        useGridView.getState().set({ editing: { ...ed, mode: ed.mode === 'edit' ? 'enter' : 'edit' } });
        return;
      case 'F4': {
        e.preventDefault();
        const t = toggleAbsolute(ed.text, e.currentTarget.selectionStart);
        if (t) {
          useGridView.getState().set({ editing: { ...ed, text: t.text, caret: t.caret, ref: null } });
          requestAnimationFrame(() => editorRef.current?.setSelectionRange(t.caret, t.caret));
        }
        return;
      }
      case 'ArrowUp':
      case 'ArrowDown':
      case 'ArrowLeft':
      case 'ArrowRight': {
        if (ed.mode === 'edit') return;
        const dr = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
        const dc = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
        if (pointing()) {
          // Point at a cell with the arrow keys while typing a formula.
          e.preventDefault();
          const base = ed.ref ? lastRefCell(ed) : { r: ed.r, c: ed.c };
          const gg = geo();
          const r = Math.max(0, gg.rows.step(base.r, dr));
          const c = Math.max(0, gg.cols.step(base.c, dc));
          if (e.shiftKey && ed.ref) insertRef({ r1: ed.ref.anchor.r, c1: ed.ref.anchor.c, r2: r, c2: c });
          else {
            insertRef({ r1: r, c1: c, r2: r, c2: c });
            const after = useGridView.getState().editing!;
            useGridView.getState().set({ editing: { ...after, ref: after.ref ? { ...after.ref, anchor: { r, c } } : null } });
          }
          lastRef.current = { r, c };
          return;
        }
        return finish(dr, dc);
      }
    }
  };
  const lastRef = useRef<{ r: number; c: number } | null>(null);
  const lastRefCell = (ed: NonNullable<typeof editing>) => lastRef.current ?? { r: ed.r, c: ed.c };

  const onEditorChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const ed = useGridView.getState().editing;
    if (!ed) return;
    lastRef.current = null;
    useGridView.getState().set({ editing: { ...ed, text: e.target.value, caret: e.target.selectionStart, ref: null } });
  };
  const onEditorSelect = (e: React.SyntheticEvent<HTMLTextAreaElement>) => {
    const ed = useGridView.getState().editing;
    const t = e.currentTarget;
    if (ed && ed.caret !== t.selectionStart) {
      const keepRef = ed.ref && ed.ref.end === t.selectionStart;
      useGridView.getState().set({ editing: { ...ed, caret: t.selectionStart, ref: keepRef ? ed.ref : null } });
    }
  };

  // Size the in-cell editor to its text (grows right and down, like a desktop spreadsheet).
  const editorBox = (() => {
    if (!editing || !editRect) return null;
    const cv = canvasRef.current?.getContext('2d');
    const font = cssFont(editStyle, zoom);
    let w = editRect.w;
    let lines = 1;
    if (cv) {
      cv.font = font;
      const parts = editing.text.split('\n');
      lines = parts.length;
      for (const p of parts) w = Math.max(w, cv.measureText(p).width + 14 * zoom);
    }
    w = Math.min(w, Math.max(editRect.w, size.w - editRect.x - 4));
    const lineH = (editStyle?.size ?? 11) * (4 / 3) * zoom * 1.25;
    const h = Math.max(editRect.h, lines * lineH + 6 * zoom);
    return { x: editRect.x, y: editRect.y, w, h, font };
  })();

  const spacerW = g.hw + g.fw + (g.cols.pos(colsExtent) - g.cols.pos(g.fc)) * zoom;
  const spacerH = g.hh + g.fh + (g.rows.pos(rowsExtent) - g.rows.pos(g.fr)) * zoom;
  const imePos = (() => {
    const R = g.rect({ r1: cur.r, c1: cur.c, r2: cur.r, c2: cur.c });
    return { left: Math.max(0, Math.min(size.w - 2, R.x)), top: Math.max(0, Math.min(size.h - 2, R.y)) };
  })();

  return (
    <div className="grid-wrap" ref={wrapRef}>
      <canvas ref={canvasRef} className="grid-canvas" style={{ width: size.w, height: size.h }} aria-hidden />
      <div
        ref={scrollRef}
        className="grid-scroll"
        onScroll={onScroll}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={onDoubleClick}
        onContextMenu={onContextMenu}
        data-testid="grid-surface"
      >
        <div style={{ width: spacerW, height: spacerH }} />
      </div>
      <textarea
        ref={imeRef}
        className="grid-ime"
        aria-label={`Cell ${a1(cur.r, cur.c)}`}
        aria-roledescription="spreadsheet cell"
        style={imePos}
        spellCheck={false}
        autoComplete="off"
        onKeyDown={onKeyDown}
        onInput={(e) => {
          if ((e.nativeEvent as InputEvent).isComposing) return;
          startTyping(e.currentTarget.value);
        }}
        onCompositionEnd={(e) => startTyping(e.currentTarget.value)}
        onCopy={(e) => {
          e.preventDefault();
          const out = copySelection(s, false);
          e.clipboardData.setData('text/plain', out.text);
          e.clipboardData.setData('text/html', out.html);
        }}
        onCut={(e) => {
          e.preventDefault();
          const out = copySelection(s, true);
          e.clipboardData.setData('text/plain', out.text);
          e.clipboardData.setData('text/html', out.html);
        }}
        onPaste={(e) => {
          e.preventDefault();
          pasteText(s, e.clipboardData.getData('text/plain'));
        }}
      />
      {editing && editorBox && (
        <textarea
          ref={editorRef}
          className="grid-editor"
          aria-label="Cell editor"
          spellCheck={false}
          value={editing.text}
          onChange={onEditorChange}
          onSelect={onEditorSelect}
          onKeyDown={onEditorKeyDown}
          onFocus={() => {
            const ed = useGridView.getState().editing;
            if (ed && ed.from !== 'cell') useGridView.getState().set({ editing: { ...ed, from: 'cell' } });
          }}
          style={{
            left: editorBox.x,
            top: editorBox.y,
            width: editorBox.w,
            height: editorBox.h,
            font: editorBox.font,
            fontWeight: editStyle?.bold ? 'bold' : undefined,
            color: editStyle?.color ?? '#000',
            background: editStyle?.fill ?? '#fff',
            textAlign: editing.text.startsWith('=') ? 'left' : (editStyle?.h ?? 'left'),
            textDecoration: [editStyle?.underline ? 'underline' : '', editStyle?.strike ? 'line-through' : ''].filter(Boolean).join(' ') || undefined,
          }}
        />
      )}
      {filterMenu && <FilterMenu s={s} col={filterMenu.col} anchor={filterMenu.anchor} onClose={() => { setFilterMenu(null); imeRef.current?.focus({ preventScroll: true }); }} />}
    </div>
  );
}

function rangeList(a: number, b: number) {
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}
function firstVisibleRow(g: Geo) {
  return g.rowAt(g.hh + g.fh + 1);
}
function firstVisibleCol(g: Geo) {
  return g.colAt(g.hw + g.fw + 1);
}

export function quoteSheet(name: string) {
  return /^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) && !/^[A-Za-z]{1,3}\d+$/.test(name) ? name : `'${name.replace(/'/g, "''")}'`;
}

/** F4: cycle A1 → $A$1 → A$1 → $A1 → A1 for the reference at the caret. */
export function toggleAbsolute(text: string, caret: number): { text: string; caret: number } | null {
  const re = /\$?[A-Za-z]{1,3}\$?\d{1,7}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const start = m.index;
    const end = start + m[0].length;
    if (caret < start || caret > end) continue;
    const parts = /^(\$?)([A-Za-z]{1,3})(\$?)(\d+)$/.exec(m[0])!;
    const state = (parts[1] ? 2 : 0) + (parts[3] ? 1 : 0); // 0: A1, 3: $A$1, 1: A$1, 2: $A1
    const next = state === 0 ? 3 : state === 3 ? 1 : state === 1 ? 2 : 0;
    const ref = `${next & 2 ? '$' : ''}${parts[2]}${next & 1 ? '$' : ''}${parts[4]}`;
    return { text: text.slice(0, start) + ref + text.slice(end), caret: start + ref.length };
  }
  return null;
}

function FilterMenu({ s, col, anchor, onClose }: { s: GridSession; col: number; anchor: Anchor; onClose: () => void }) {
  const book = s.book;
  const sheet = book.active;
  const values = book.filterValues(sheet, col);
  const f = book.sheets[sheet].filter!;
  const [hidden, setHidden] = useState<Set<string>>(new Set(f.hidden[col] ?? []));
  const [q, setQ] = useState('');
  const shown = values.filter((v) => (v || '(Blanks)').toLowerCase().includes(q.toLowerCase()));
  const allOn = shown.every((v) => !hidden.has(v));
  const sortBy = (asc: boolean) => {
    book.sort(sheet, f.range, col, asc, true);
    onClose();
  };
  return (
    <Popover anchor={anchor} onClose={onClose} className="filter-pop" role="dialog">
      <div className="filter-menu" onKeyDown={(e) => e.stopPropagation()}>
        <button className="menu-item" onClick={() => sortBy(true)}>
          <ArrowDownAZ size={15} /> <span className="menu-label">Sort A to Z</span>
        </button>
        <button className="menu-item" onClick={() => sortBy(false)}>
          <ArrowUpAZ size={15} /> <span className="menu-label">Sort Z to A</span>
        </button>
        <button
          className="menu-item"
          disabled={!(f.hidden[col] ?? []).length}
          onClick={() => {
            book.setFilterHidden(sheet, col, []);
            onClose();
          }}
        >
          <FilterX size={15} /> <span className="menu-label">Clear filter from this column</span>
        </button>
        <div className="menu-sep" />
        <input className="filter-search" placeholder="Search" aria-label="Search values" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        <div className="filter-list" role="group" aria-label="Values">
          <label className="filter-row">
            <input
              type="checkbox"
              checked={allOn}
              onChange={() => {
                const next = new Set(hidden);
                for (const v of shown) allOn ? next.add(v) : next.delete(v);
                setHidden(next);
              }}
            />
            (Select all)
          </label>
          {shown.slice(0, 1000).map((v) => (
            <label className="filter-row" key={v}>
              <input
                type="checkbox"
                checked={!hidden.has(v)}
                onChange={() => {
                  const next = new Set(hidden);
                  next.has(v) ? next.delete(v) : next.add(v);
                  setHidden(next);
                }}
              />
              {v === '' ? '(Blanks)' : v}
            </label>
          ))}
        </div>
        <div className="filter-actions">
          <button className="btn btn-sm" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn-sm btn-primary"
            onClick={() => {
              book.setFilterHidden(sheet, col, [...hidden]);
              onClose();
            }}
          >
            OK
          </button>
        </div>
      </div>
    </Popover>
  );
}

export { dataEdge };
