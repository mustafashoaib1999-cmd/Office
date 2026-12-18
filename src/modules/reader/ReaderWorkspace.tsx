import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { registerZoom } from '../../services/zoom';
import { useShallow } from 'zustand/react/shallow';
import { ChevronDown, ChevronUp, FolderOpen, Lock, Trash2, X } from 'lucide-react';
import { unlockPdf } from './unlock';
import { openContextMenu, type MenuItem } from '../../components/Menu';
import { canUndoPages, deletePages, undoPages } from './pageActions';
import { AppIcon } from '../../components/AppIcon';
import { AnnotationMode, RenderingCancelledException, TextLayer, type PageViewport, type RenderTask } from 'pdfjs-dist';
import { Ribbon } from '../../components/Ribbon';
import { DocTabs } from '../../app/DocTabs';
import { StatusBar } from '../../app/StatusBar';
import { useWorkspace } from '../../state/workspace';
import { openPath, openWithDialog } from '../../services/documents';
import { relativeTime, greeting } from '../home/Home';
import { dirname } from '../../core/path';
import { toast } from '../../state/ui';
import { readerRibbon } from './ribbon';
import { HighlightLayer, NoteLayer, SelectionBar } from './ReaderAnnots';
import { ReaderComments } from './ReaderComments';
import { addNote, highlightSelection, syncHidden, toScreen, useAnnotUi } from './annotActions';
import { annotsOf, drawAnnots, useAnnots } from './annotations';
import { scrollBehavior } from '../../services/motion';
import { fitZoom, matchPieces, type Match } from './pdf';
import {
  CSS_PER_PT, getReaderDoc, goToPage, pageAt, pageBox, pageText, pageTops, runFind, stepFind, stepZoom, useReader,
  type ReaderDoc, type ReaderView,
} from './session';

export function ReaderWorkspace() {
  const activeId = useWorkspace((s) => s.activeByKind.reader);
  const tabs = useMemo(() => readerRibbon(), []);
  const d = getReaderDoc(activeId);
  const v = useReader((s) => (activeId ? s.views[activeId] : undefined));
  // Ctrl+Z undoes a page deletion (text boxes keep their own undo).
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z' || e.defaultPrevented) return;
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, [contenteditable="true"], .modal')) return;
      if (!activeId || !canUndoPages(activeId)) return;
      e.preventDefault();
      void undoPages(activeId);
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [activeId]);
  // Re-render the ribbon when the annotation tool, colour or count changes.
  useAnnotUi((s) => `${s.tool}:${s.color}`);
  useAnnots((s) => (activeId ? s.byDoc[activeId]?.length ?? 0 : 0));
  return (
    <div className="module-shell anim-module">
      <DocTabs kind="reader" />
      {d && v ? (
        <>
          <Ribbon tabs={tabs} accent="var(--reader)" />
          <div className="canvas-wrap reader-area">
            {v.thumbs && <Thumbnails d={d} v={v} key={`t-${d.id}`} />}
            <Pages d={d} v={v} key={d.id} />
            {v.find.open && <ReaderFind d={d} v={v} key={`f-${d.id}`} />}
            {v.comments && <ReaderComments d={d} key={`c-${d.id}`} />}
            {d.protection?.encrypted && <ProtectedBar d={d} key={`p-${d.id}-${v.rev}`} />}
          </div>
          <ReaderStatus d={d} v={v} />
        </>
      ) : (
        <ReaderStart />
      )}
    </div>
  );
}

/** Notice for encrypted PDFs: what is protected, and the way to unlock it. */
function ProtectedBar({ d }: { d: ReaderDoc }) {
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  const how = d.password !== undefined ? 'opened with a password' : d.protection?.restricted ? 'restricted by its author' : 'encrypted';
  return (
    <div className="reader-protected anim-pop" role="status">
      <Lock size={14} />
      <span>
        This PDF is {how}. You can read it, but not change it.
      </span>
      <button className="btn" onClick={() => void unlockPdf(d.id)}>
        Unlock…
      </button>
      <button className="icon-btn" aria-label="Hide" title="Hide" onClick={() => setHidden(true)}>
        <X size={14} />
      </button>
    </div>
  );
}

/** The scrolling column of pages. Only pages near the viewport are rendered. */
function Pages({ d, v }: { d: ReaderDoc; v: ReaderView }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const tool = useAnnotUi((s) => s.tool);
  const [selBar, setSelBar] = useState<{ x: number; y: number } | null>(null);
  const closeSelBar = useCallback(() => setSelBar(null), []);
  const [scrollTop, setScrollTop] = useState(0);
  const patch = useReader((s) => s.patch);

  // Effective zoom: a fit mode follows the window size; otherwise the chosen percentage.
  const first = d.sizes[0] ?? { w: 612 * CSS_PER_PT, h: 792 * CSS_PER_PT };
  const swap = v.rotation % 180 !== 0;
  const zoom = v.fit && box.w ? fitZoom(v.fit, box.w, box.h, swap ? first.h : first.w, swap ? first.w : first.h) : v.zoom;
  useEffect(() => {
    if (v.fit && Math.abs(zoom - v.zoom) > 0.0005) patch(d.id, { zoom });
  }, [zoom, v.fit, v.zoom, d.id, patch]);

  const { tops, total } = useMemo(() => pageTops(d, zoom, v.rotation), [d, zoom, v.rotation]);
  const width = useMemo(() => Math.max(...d.sizes.map((_, i) => pageBox(d, i, zoom, v.rotation).w)), [d, zoom, v.rotation]);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setBox({ w: el.clientWidth, h: el.clientHeight });
    el.focus({ preventScroll: true });
    return () => ro.disconnect();
  }, []);

  // Keep the same spot of the same page in view when the zoom or rotation changes.
  const anchor = useRef<{ page: number; frac: number } | null>(null);
  const layoutKey = `${zoom.toFixed(4)}:${v.rotation}`;
  const lastKey = useRef(layoutKey);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || lastKey.current === layoutKey) return;
    lastKey.current = layoutKey;
    const a = anchor.current;
    if (a) {
      const h = pageBox(d, a.page, zoom, v.rotation).h;
      el.scrollTop = tops[a.page] + a.frac * h - el.clientHeight / 3;
    }
  }, [layoutKey, d, tops, zoom, v.rotation]);

  // Requested navigation (page box, thumbnails, find results).
  const lastGoto = useRef(0);
  useEffect(() => {
    const g = v.goto;
    const el = scroller.current;
    if (!g || !el || g.seq === lastGoto.current) return;
    lastGoto.current = g.seq;
    if (!g.match) {
      // Glide to nearby pages; jump straight to far ones so a long document isn't drawn on the way.
      const to = tops[g.page] - PAGE_TOP_MARGIN;
      const near = Math.abs(to - el.scrollTop) < el.clientHeight * 3;
      el.scrollTo({ top: to, behavior: near ? scrollBehavior() : 'auto' });
      return;
    }
    // A search result: scroll so that its highlight is visible once the page has rendered.
    const pageTop = tops[g.page];
    if (pageTop > el.scrollTop + el.clientHeight - 80 || pageTop + pageBox(d, g.page, zoom, v.rotation).h < el.scrollTop + 40) {
      el.scrollTop = pageTop - PAGE_TOP_MARGIN;
    }
  }, [v.goto, tops, d, zoom, v.rotation]);

  const onScroll = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    setScrollTop(el.scrollTop);
    const probe = el.scrollTop + el.clientHeight / 3;
    const page = pageAt(tops, probe);
    const h = pageBox(d, page, zoom, v.rotation).h || 1;
    anchor.current = { page, frac: Math.min(1, Math.max(0, (probe - tops[page]) / h)) };
    if (page !== useReader.getState().views[d.id]?.page) patch(d.id, { page });
  }, [tops, d, zoom, v.rotation, patch]);
  useEffect(onScroll, [onScroll]);

  // Ctrl+wheel, pinch and Ctrl +/-/0 go through the shared zoom controller (services/zoom).
  useEffect(
    () =>
      registerZoom('reader', {
        get: () => (useReader.getState().views[d.id]?.zoom ?? 1) * 100,
        set: (z) => patch(d.id, { zoom: z / 100, fit: null }),
        reset: () => patch(d.id, { zoom: 1, fit: null }),
        step: (z, dir) => stepZoom(z / 100, dir) * 100,
        min: 25,
        max: 500,
        scroller: () => scroller.current,
        // Pages re-render only after zooming pauses (PdfPage waits 120 ms, showing the stretched
        // image meanwhile), so the step animation stays smooth even for large files.
        animate: true,
      }),
    [d.id, patch],
  );

  const onKey = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape' && useAnnotUi.getState().tool !== 'select') {
      useAnnotUi.getState().set({ tool: 'select' });
      return;
    }
    const el = scroller.current!;
    if (e.key === 'Home') {
      e.preventDefault();
      el.scrollTop = 0;
    } else if (e.key === 'End') {
      e.preventDefault();
      el.scrollTop = el.scrollHeight;
    } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && el.scrollWidth <= el.clientWidth) {
      // With no horizontal scrolling, left/right move by a page like most PDF viewers.
      e.preventDefault();
      goToPage(d.id, v.page + (e.key === 'ArrowRight' ? 1 : -1));
    }
  };

  // Render pages within one screen above and below the visible area.
  const margin = box.h || 800;
  const firstVis = pageAt(tops, scrollTop - margin);
  const lastVis = pageAt(tops, scrollTop + (box.h || 800) + margin);
  const current = v.find.index >= 0 ? v.find.matches[v.find.index] : undefined;
  const spacerW = Math.max(box.w, width + 2 * PAGE_SIDE);
  const pages = [];
  for (let i = firstVis; i <= lastVis; i++) {
    const b = pageBox(d, i, zoom, v.rotation);
    pages.push(
      <PdfPage
        key={i}
        d={d}
        index={i}
        zoom={zoom}
        rotation={v.rotation}
        top={tops[i]}
        // Centre a page in the visible width when it fits there; a wider page (zoomed in, or a
        // landscape page among portrait ones) starts at the left edge and scrolls sideways.
        // Centring in the whole strip would push narrow pages off to the right.
        left={box.w && b.w + 2 * PAGE_SIDE <= box.w ? (box.w - b.w) / 2 : box.w ? PAGE_SIDE : (spacerW - b.w) / 2}
        w={b.w}
        h={b.h}
        query={v.find.open ? v.find.query : ''}
        matches={v.find.open ? v.find.matches : EMPTY}
        current={current && current.page === i ? current : undefined}
        rev={v.rev}
      />,
    );
  }

  return (
    <div
      ref={scroller}
      className="reader-scroll"
      tabIndex={0}
      role="document"
      aria-label={`${d.title ?? 'PDF'}, ${d.sizes.length} ${d.sizes.length === 1 ? 'page' : 'pages'}`}
      onScroll={onScroll}
      onKeyDown={onKey}
      data-tool={tool}
      onMouseDown={(e) => {
        // The selection bar is a portal, but React still bubbles its events through here.
        if ((e.target as HTMLElement).closest('.annot-selbar')) return;
        setSelBar(null);
        if (!(e.target as HTMLElement).closest('.annot-pop, .annot-note')) {
          const ui = useAnnotUi.getState();
          if (ui.open) ui.set({ open: null });
        }
      }}
      onMouseUp={(e) => {
        if ((e.target as HTMLElement).closest('.annot-selbar, .annot-pop')) return;
        // Let the browser finish the selection first.
        setTimeout(() => {
          const sel = window.getSelection();
          if (!sel || sel.isCollapsed || !scroller.current?.contains(sel.anchorNode)) return;
          if (useAnnotUi.getState().tool === 'highlight') {
            highlightSelection(d.id);
            return;
          }
          const rects = sel.getRangeAt(0).getClientRects();
          const r = rects[rects.length - 1] ?? sel.getRangeAt(0).getBoundingClientRect();
          const first = rects[0] ?? r;
          if (r) setSelBar({ x: (first.left + r.right) / 2, y: Math.min(first.top, r.top) });
        }, 0);
      }}
      onClick={(e) => {
        const pageEl = (e.target as HTMLElement).closest<HTMLElement>('.pdf-page');
        if (!pageEl || (e.target as HTMLElement).closest('.annot-pop, .annot-note, .annot-selbar')) return;
        const b = pageEl.getBoundingClientRect();
        const x = e.clientX - b.left;
        const y = e.clientY - b.top;
        const page = Number(pageEl.dataset.page) - 1;
        if (useAnnotUi.getState().tool === 'note') {
          addNote(d.id, page, x, y);
          return;
        }
        if (!window.getSelection()?.isCollapsed) return;
        // Clicking a highlight selects it (colour, comment, delete); then other tools' shapes.
        const inside = (r: number[], pad: number) => {
          const s = toScreen(d, page, r, zoom, v.rotation);
          return !!s && x >= s[0] - pad && x <= s[0] + s[2] + pad && y >= s[1] - pad && y <= s[1] + s[3] + pad;
        };
        const onPage = annotsOf(d.id).filter((a) => a.page === page);
        const hit =
          onPage.find((a) => a.kind === 'highlight' && a.rects?.some((r) => inside(r, 1))) ??
          // The smallest shape under the pointer, so one inside another can be picked.
          onPage
            .filter((a) => a.kind === 'other' && a.rect && inside(a.rect, 2))
            .sort((a, b) => (a.rect![2] - a.rect![0]) * (a.rect![3] - a.rect![1]) - (b.rect![2] - b.rect![0]) * (b.rect![3] - b.rect![1]))[0];
        if (hit) useAnnotUi.getState().set({ open: { doc: d.id, id: hit.id } });
      }}
    >
      <div className="reader-spacer" style={{ height: total, width: spacerW }}>
        {pages}
      </div>
      {selBar && tool === 'select' && <SelectionBar docId={d.id} at={selBar} onClose={closeSelBar} />}
    </div>
  );
}

const EMPTY: Match[] = [];
const PAGE_TOP_MARGIN = 12;
const PAGE_SIDE = 20;

/** Canvas pixel budget per page: large zooms on big pages would exceed WebView limits. */
const MAX_CANVAS_PIXELS = 16_000_000;

interface PageProps {
  d: ReaderDoc;
  index: number;
  zoom: number;
  rotation: number;
  top: number;
  left: number;
  w: number;
  h: number;
  query: string;
  matches: Match[];
  current?: Match;
  /** Display revision: bumped when the PDF shown is replaced. */
  rev: number;
}

const PdfPage = memo(function PdfPage({ d, index, zoom, rotation, top, left, w, h, query, matches, current, rev }: PageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  /** One span per text item, as pdf.js created them (empty items have spans that are not in the page). */
  const divs = useRef<HTMLElement[]>([]);
  const [rendered, setRendered] = useState(false);
  const [textVersion, setTextVersion] = useState(0);
  const [failed, setFailed] = useState(false);
  /** The page as pdf.js drew it, before highlights; kept so highlights can be redrawn cheaply. */
  const clean = useRef<{ c: HTMLCanvasElement; vp: PageViewport; ratio: number } | null>(null);

  // Highlights are painted into the page image with "multiply" blending, like a marker pen.
  // (CSS mix-blend-mode over the canvas is not reliable in WebKitGTK, where the text came out
  // washed over instead of showing through.) The DOM layer above only outlines the selected one.
  const marks = useAnnots((s) => s.byDoc[d.id]);
  const paint = useCallback(() => {
    const cl = clean.current;
    const canvas = canvasRef.current;
    if (!cl || !canvas) return;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(cl.c, 0, 0);
    const list = annotsOf(d.id).filter((a) => a.page === index && a.kind === 'highlight');
    if (list.length)
      drawAnnots(ctx, list, (r) => {
        const [x1, y1] = cl.vp.convertToViewportPoint(r[0], r[1]) as number[];
        const [x2, y2] = cl.vp.convertToViewportPoint(r[2], r[3]) as number[];
        return [x1 * cl.ratio, y1 * cl.ratio, x2 * cl.ratio, y2 * cl.ratio];
      });
  }, [d.id, index]);
  useEffect(paint, [paint, marks]);

  // Render after a short pause so that fast scrolling and zooming stay smooth.
  useEffect(() => {
    let task: RenderTask | null = null;
    let textLayer: TextLayer | null = null;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const page = await d.pdf.getPage(index + 1);
        if (cancelled) return;
        const viewport = page.getViewport({ scale: zoom * CSS_PER_PT, rotation: (d.baseRotation[index] + rotation) % 360 });
        const canvas = canvasRef.current!;
        let ratio = window.devicePixelRatio || 1;
        const pixels = viewport.width * viewport.height * ratio * ratio;
        if (pixels > MAX_CANVAS_PIXELS) ratio *= Math.sqrt(MAX_CANVAS_PIXELS / pixels);
        // Draw into a fresh canvas and swap it in, so the old image stays visible while drawing.
        const off = document.createElement('canvas');
        off.width = Math.max(1, Math.floor(viewport.width * ratio));
        off.height = Math.max(1, Math.floor(viewport.height * ratio));
        syncHidden(d);
        task = page.render({ canvas: off, canvasContext: off.getContext('2d')!, viewport, transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined, annotationMode: AnnotationMode.ENABLE_STORAGE });
        await task.promise;
        if (cancelled) return;
        canvas.width = off.width;
        canvas.height = off.height;
        clean.current = { c: off, vp: viewport, ratio: off.width / viewport.width };
        paint();
        setRendered(true);

        const text = textRef.current!;
        const content = await page.getTextContent();
        if (cancelled) return;
        text.replaceChildren();
        text.style.setProperty('--total-scale-factor', String(viewport.scale));
        textLayer = new TextLayer({ textContentSource: content, container: text, viewport });
        await textLayer.render();
        if (cancelled) return;
        divs.current = textLayer.textDivs;
        // The page text used for searching is built from the same items, so spans line up.
        await pageText(d, index);
        setTextVersion((n) => n + 1);
      } catch (e) {
        if (e instanceof RenderingCancelledException || cancelled) return;
        console.error(`page ${index + 1}`, e);
        setFailed(true);
      }
    }, rendered ? 120 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      task?.cancel();
      textLayer?.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, index, zoom, rotation, rev]);

  // Search highlights: wrap the matched part of each text span.
  useEffect(() => {
    const text = textRef.current;
    const pt = d.texts[index];
    if (!text || !pt) return;
    const spans = divs.current;
    // Restore plain text first (previous highlights).
    spans.forEach((s, i) => {
      if (s.childElementCount && pt.items[i] !== undefined) s.textContent = pt.items[i];
    });
    if (!query) return;
    let currentEl: HTMLElement | null = null;
    const byItem = new Map<number, { a: number; b: number; cur: boolean }[]>();
    for (const m of matches) {
      if (m.page !== index) continue;
      const cur = !!current && m.start === current.start && m.end === current.end;
      for (const [item, a, b] of matchPieces(pt, m)) {
        if (!byItem.has(item)) byItem.set(item, []);
        byItem.get(item)!.push({ a, b, cur });
      }
    }
    for (const [item, parts] of byItem) {
      const span = spans[item];
      const str = pt.items[item];
      if (!span || str === undefined) continue;
      span.textContent = '';
      let pos = 0;
      for (const p of parts.sort((x, y) => x.a - y.a)) {
        if (p.a < pos) continue;
        if (p.a > pos) span.append(str.slice(pos, p.a));
        const mark = document.createElement('span');
        mark.className = `hl${p.cur ? ' current' : ''}`;
        mark.textContent = str.slice(p.a, p.b);
        span.append(mark);
        if (p.cur && !currentEl) currentEl = mark;
        pos = p.b;
      }
      if (pos < str.length) span.append(str.slice(pos));
    }
    if (currentEl) (currentEl as HTMLElement).scrollIntoView({ block: 'center', inline: 'nearest' });
  }, [d, index, query, matches, current, textVersion]);

  return (
    <div className="pdf-page" style={{ top, left, width: w, height: h }} data-page={index + 1} aria-label={`Page ${index + 1}`}>
      <canvas ref={canvasRef} className={rendered ? 'ready' : ''} style={{ width: w, height: h }} />
      {!rendered && !failed && <div className="pdf-page-loading">{index + 1}</div>}
      {failed && <div className="pdf-page-loading">Page {index + 1} could not be displayed</div>}
      <HighlightLayer d={d} index={index} zoom={zoom} rotation={rotation} />
      <div ref={textRef} className="textLayer" style={{ '--total-scale-factor': zoom * CSS_PER_PT } as React.CSSProperties} />
      <NoteLayer d={d} index={index} zoom={zoom} rotation={rotation} />
    </div>
  );
});

/** Page thumbnails down the left; click to jump. */
function Thumbnails({ d, v }: { d: ReaderDoc; v: ReaderView }) {
  // A slimmer strip in small windows leaves the page room to fit.
  const narrow = useMedia('(max-width: 820px)');
  const list = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState<Set<number>>(() => new Set([0, 1, 2, 3, 4, 5]));

  useEffect(() => {
    const root = list.current;
    if (!root) return;
    const io = new IntersectionObserver(
      (entries) =>
        setVisible((prev) => {
          const next = new Set(prev);
          for (const e of entries) if (e.isIntersecting) next.add(Number((e.target as HTMLElement).dataset.i));
          return next.size === prev.size ? prev : next;
        }),
      { root, rootMargin: '400px 0px' },
    );
    root.querySelectorAll('.thumb').forEach((t) => io.observe(t));
    return () => io.disconnect();
  }, [d, d.sizes.length, v.rev]);

  // Keep the current page's thumbnail in view.
  useEffect(() => {
    const el = list.current?.querySelector<HTMLElement>(`.thumb[data-i="${v.page}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [v.page]);

  // Click: go to the page. Ctrl+click: add/remove from the selection. Shift+click: select a range.
  const anchorSel = useRef(v.page);
  const select = (i: number, e: React.MouseEvent | React.KeyboardEvent) => {
    const cur = v.selPages;
    let next: number[];
    if (e.shiftKey) {
      const a = anchorSel.current;
      next = Array.from({ length: Math.abs(i - a) + 1 }, (_, k) => Math.min(a, i) + k);
      if (e.ctrlKey || e.metaKey) next = [...new Set([...cur, ...next])];
    } else if (e.ctrlKey || e.metaKey) {
      next = cur.includes(i) ? cur.filter((p) => p !== i) : [...cur, i];
      anchorSel.current = i;
    } else {
      next = [i];
      anchorSel.current = i;
    }
    useReader.getState().patch(d.id, { selPages: [...new Set(next)].sort((x, y) => x - y) });
    if (!e.shiftKey && !(e.ctrlKey || e.metaKey)) goToPage(d.id, i);
  };
  const selected = (i: number) => v.selPages.length > 1 && v.selPages.includes(i);
  const menu = (i: number): MenuItem[] => {
    const pages = v.selPages.includes(i) ? v.selPages : [i];
    return [
      { label: pages.length === 1 ? `Delete page ${i + 1}` : `Delete ${pages.length} pages`, icon: Trash2, danger: true, onSelect: () => void deletePages(d.id, pages) },
      { separator: true },
      { label: 'Select all pages', onSelect: () => useReader.getState().patch(d.id, { selPages: d.sizes.map((_, k) => k) }) },
      { label: 'Clear selection', disabled: !v.selPages.length, onSelect: () => useReader.getState().patch(d.id, { selPages: [] }) },
    ];
  };

  return (
    <nav
      className={`reader-thumbs${narrow ? ' narrow' : ''}`}
      ref={list}
      aria-label="Pages"
      onKeyDown={(e) => {
        if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          void deletePages(d.id, v.selPages.length ? v.selPages : [v.page]);
        } else if (e.key === 'Escape' && v.selPages.length) {
          useReader.getState().patch(d.id, { selPages: [] });
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
          e.preventDefault();
          useReader.getState().patch(d.id, { selPages: d.sizes.map((_, k) => k) });
        }
      }}
    >
      {v.selPages.length > 1 && (
        <div className="thumbs-selbar anim-pop" role="status">
          <span>{v.selPages.length} selected</span>
          <button className="icon-btn" title="Delete selected pages (Del)" aria-label="Delete selected pages" onClick={() => void deletePages(d.id, v.selPages)}>
            <Trash2 size={15} />
          </button>
        </div>
      )}
      {d.sizes.map((s, i) => {
        const tw = narrow ? 64 : 112;
        const swap = v.rotation % 180 !== 0;
        const th = Math.round(((swap ? s.w : s.h) / (swap ? s.h : s.w)) * tw);
        return (
          <button
            key={i}
            data-i={i}
            className={`thumb${v.page === i ? ' current' : ''}${selected(i) ? ' selected' : ''}`}
            onClick={(e) => select(i, e)}
            onContextMenu={(e) => openContextMenu(e, menu(i))}
            aria-label={`Page ${i + 1}`}
            aria-current={v.page === i ? 'page' : undefined}
            aria-pressed={selected(i)}
          >
            <span className="thumb-img" style={{ width: tw, height: th }}>
              {visible.has(i) && <Thumb d={d} index={i} width={tw} rotation={v.rotation} rev={v.rev} />}
            </span>
            <span className="thumb-n">{i + 1}</span>
          </button>
        );
      })}
    </nav>
  );
}

const Thumb = memo(function Thumb({ d, index, width, rotation, rev }: { d: ReaderDoc; index: number; width: number; rotation: number; rev: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let task: RenderTask | null = null;
    let cancelled = false;
    void (async () => {
      try {
        const page = await d.pdf.getPage(index + 1);
        if (cancelled) return;
        const rot = (d.baseRotation[index] + rotation) % 360;
        const base = page.getViewport({ scale: 1, rotation: rot });
        const ratio = window.devicePixelRatio || 1;
        const viewport = page.getViewport({ scale: (width / base.width) * ratio, rotation: rot });
        const c = ref.current!;
        c.width = Math.floor(viewport.width);
        c.height = Math.floor(viewport.height);
        syncHidden(d);
        task = page.render({ canvas: c, canvasContext: c.getContext('2d')!, viewport, annotationMode: AnnotationMode.ENABLE_STORAGE });
        await task.promise;
      } catch (e) {
        if (!(e instanceof RenderingCancelledException)) console.error(e);
      }
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [d, index, width, rotation, rev]);
  return <canvas ref={ref} style={{ width: '100%', height: '100%' }} />;
});

/** Find bar (Ctrl+F) floating over the pages. */
function ReaderFind({ d, v }: { d: ReaderDoc; v: ReaderView }) {
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(v.find.query);
  const [matchCase, setMatchCase] = useState(!!v.find.opts.matchCase);
  const [wholeWord, setWholeWord] = useState(!!v.find.opts.wholeWord);
  const patch = useReader((s) => s.patch);

  useEffect(() => {
    // Seed with selected text, like other viewers.
    const sel = window.getSelection()?.toString().trim();
    if (sel && sel.length < 200 && !sel.includes('\n')) setQuery(sel);
    setTimeout(() => {
      input.current?.focus();
      input.current?.select();
    }, 0);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void runFind(d.id, query, { matchCase, wholeWord }), 180);
    return () => clearTimeout(t);
  }, [d.id, query, matchCase, wholeWord]);

  const close = () => {
    patch(d.id, (cur) => ({ find: { ...cur.find, open: false } }));
    (document.querySelector('.reader-scroll') as HTMLElement | null)?.focus({ preventScroll: true });
  };
  const next = (dir: 1 | -1) => {
    if (!v.find.matches.length) {
      if (query.trim() && !v.find.busy) toast('info', 'No matches', `"${query}" was not found.`);
      return;
    }
    stepFind(d.id, dir);
  };
  const count = v.find.matches.length;

  return (
    <div
      className="find-panel anim-drop"
      role="search"
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
          e.preventDefault();
          next(e.shiftKey ? -1 : 1);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          close();
        }
      }}
    >
      <div className="find-row">
        <input ref={input} className="input find-input" placeholder="Find in PDF" aria-label="Find" value={query} onChange={(e) => setQuery(e.target.value)} />
        <span className="find-count" aria-live="polite">
          {!query.trim() ? '' : v.find.busy ? 'Searching…' : count ? `${v.find.index + 1} of ${count}${count >= 10000 ? '+' : ''}` : 'No results'}
        </span>
        <button className={`icon-btn opt${matchCase ? ' on' : ''}`} title="Match case" aria-pressed={matchCase} onClick={() => setMatchCase(!matchCase)}>
          Aa
        </button>
        <button className={`icon-btn opt${wholeWord ? ' on' : ''}`} title="Whole words only" aria-pressed={wholeWord} onClick={() => setWholeWord(!wholeWord)}>
          <u>ab</u>
        </button>
        <button className="icon-btn" aria-label="Previous match" title="Previous (Shift+Enter)" onClick={() => next(-1)}>
          <ChevronUp size={15} />
        </button>
        <button className="icon-btn" aria-label="Next match" title="Next (Enter)" onClick={() => next(1)}>
          <ChevronDown size={15} />
        </button>
        <button className="icon-btn" aria-label="Close find" title="Close (Esc)" onClick={close}>
          <X size={15} />
        </button>
      </div>
    </div>
  );
}

function ReaderStatus({ d, v }: { d: ReaderDoc; v: ReaderView }) {
  const [draft, setDraft] = useState<string | null>(null);
  const patch = useReader((s) => s.patch);
  const pct = Math.round(v.zoom * 100);
  const n = d.sizes.length;
  const notes = useAnnots((s) => s.byDoc[d.id]?.length ?? 0);
  return (
    <StatusBar
      left={
        <>
        <span className="status-item reader-pageno">
          Page
          <input
            className="input page-input"
            aria-label="Page number"
            value={draft ?? String(v.page + 1)}
            onFocus={(e) => {
              setDraft(String(v.page + 1));
              e.currentTarget.select();
            }}
            onChange={(e) => setDraft(e.target.value.replace(/[^\d]/g, ''))}
            onBlur={() => setDraft(null)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                const p = parseInt(draft ?? '', 10);
                if (p >= 1 && p <= n) goToPage(d.id, p - 1);
                else toast('info', 'No such page', `This PDF has pages 1 to ${n}.`);
                setDraft(null);
                (document.querySelector('.reader-scroll') as HTMLElement | null)?.focus({ preventScroll: true });
              } else if (e.key === 'Escape') {
                setDraft(null);
                (document.querySelector('.reader-scroll') as HTMLElement | null)?.focus({ preventScroll: true });
              }
            }}
          />
          of {n}
        </span>
        {notes > 0 && (
          <span className="status-item" title="Highlights and notes in this PDF">
            {notes} {notes === 1 ? 'annotation' : 'annotations'}
          </span>
        )}
        </>
      }
      right={
        <span className="status-zoom">
          <button className="icon-btn" aria-label="Zoom out" onClick={() => patch(d.id, { zoom: stepZoom(v.zoom, -1), fit: null })}>
            −
          </button>
          <input
            type="range"
            min={25}
            max={500}
            step={5}
            value={pct}
            aria-label="Zoom"
            onChange={(e) => patch(d.id, { zoom: Number(e.target.value) / 100, fit: null })}
          />
          <button className="icon-btn" aria-label="Zoom in" onClick={() => patch(d.id, { zoom: stepZoom(v.zoom, 1), fit: null })}>
            +
          </button>
          <button className="zoom-label status-btn" title="Zoom to 100%" onClick={() => patch(d.id, { zoom: 1, fit: null })}>
            {pct}%
          </button>
        </span>
      }
    />
  );
}

function ReaderStart() {
  const recents = useWorkspace(useShallow((s) => s.recents.filter((r) => r.kind === 'reader')));
  return (
    <div className="app-start anim-module" style={{ '--card': 'var(--reader)' } as React.CSSProperties}>
      <div className="app-start-inner">
        <h1 className="home-greeting">{greeting()}</h1>
        <h2 className="app-start-h">Open</h2>
        <div className="template-row">
          <button className="template-card stagger" style={{ '--i': 0 } as React.CSSProperties} onClick={() => void openWithDialog('reader')}>
            <span className="template-thumb open-thumb">
              <FolderOpen size={34} strokeWidth={1.3} />
            </span>
            <span>Open PDF…</span>
          </button>
        </div>
        <p className="muted app-start-note">
          View, search, zoom, rotate and print PDF files. Editing and annotating PDFs is not supported. You can also drop a PDF on this window.
        </p>
        <h2 className="app-start-h">Recent</h2>
        <div className="recents-table">
          <div className="recents-row header app-recents-row">
            <span />
            <span>Name</span>
            <span>Location</span>
            <span>Opened</span>
          </div>
          {recents.length === 0 && <div className="recents-empty">PDFs you open will appear here.</div>}
          {recents.slice(0, 12).map((r, i) => (
            <button key={r.path} className="recents-row app-recents-row stagger" style={{ '--i': i + 1 } as React.CSSProperties} onClick={() => void openPath(r.path)}>
              <AppIcon kind="reader" size={20} />
              <span className="truncate">{r.name}</span>
              <span className="truncate muted">{dirname(r.path)}</span>
              <span className="muted">{relativeTime(r.openedAt)}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Follows a CSS media query. */
function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const update = () => setOn(mq.matches);
    mq.addEventListener('change', update);
    update();
    return () => mq.removeEventListener('change', update);
  }, [query]);
  return on;
}
