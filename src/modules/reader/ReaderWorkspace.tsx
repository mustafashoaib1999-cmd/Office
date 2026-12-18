import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { ChevronDown, ChevronUp, FolderOpen, X } from 'lucide-react';
import { AppIcon } from '../../components/AppIcon';
import { RenderingCancelledException, TextLayer, type RenderTask } from 'pdfjs-dist';
import { Ribbon } from '../../components/Ribbon';
import { DocTabs } from '../../app/DocTabs';
import { StatusBar } from '../../app/StatusBar';
import { useWorkspace } from '../../state/workspace';
import { openPath, openWithDialog } from '../../services/documents';
import { relativeTime, greeting } from '../home/Home';
import { dirname } from '../../core/path';
import { toast } from '../../state/ui';
import { readerRibbon } from './ribbon';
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
          </div>
          <ReaderStatus d={d} v={v} />
        </>
      ) : (
        <ReaderStart />
      )}
    </div>
  );
}

/** The scrolling column of pages. Only pages near the viewport are rendered. */
function Pages({ d, v }: { d: ReaderDoc; v: ReaderView }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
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
      el.scrollTop = tops[g.page] - PAGE_TOP_MARGIN;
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

  // Ctrl + mouse wheel zooms around the pointer's page.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const cur = useReader.getState().views[d.id];
      if (!cur) return;
      patch(d.id, { zoom: stepZoom(cur.zoom, e.deltaY < 0 ? 1 : -1), fit: null });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [d.id, patch]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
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
        left={(spacerW - b.w) / 2}
        w={b.w}
        h={b.h}
        query={v.find.open ? v.find.query : ''}
        matches={v.find.open ? v.find.matches : EMPTY}
        current={current && current.page === i ? current : undefined}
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
    >
      <div className="reader-spacer" style={{ height: total, width: spacerW }}>
        {pages}
      </div>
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
}

const PdfPage = memo(function PdfPage({ d, index, zoom, rotation, top, left, w, h, query, matches, current }: PageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  /** One span per text item, as pdf.js created them (empty items have spans that are not in the page). */
  const divs = useRef<HTMLElement[]>([]);
  const [rendered, setRendered] = useState(false);
  const [textVersion, setTextVersion] = useState(0);
  const [failed, setFailed] = useState(false);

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
        task = page.render({ canvas: off, canvasContext: off.getContext('2d')!, viewport, transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined });
        await task.promise;
        if (cancelled) return;
        canvas.width = off.width;
        canvas.height = off.height;
        canvas.getContext('2d')!.drawImage(off, 0, 0);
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
  }, [d, index, zoom, rotation]);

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
      <div ref={textRef} className="textLayer" style={{ '--total-scale-factor': zoom * CSS_PER_PT } as React.CSSProperties} />
    </div>
  );
});

/** Page thumbnails down the left; click to jump. */
function Thumbnails({ d, v }: { d: ReaderDoc; v: ReaderView }) {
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
  }, [d]);

  // Keep the current page's thumbnail in view.
  useEffect(() => {
    const el = list.current?.querySelector<HTMLElement>(`.thumb[data-i="${v.page}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [v.page]);

  return (
    <nav className="reader-thumbs" ref={list} aria-label="Pages">
      {d.sizes.map((s, i) => {
        const tw = 112;
        const swap = v.rotation % 180 !== 0;
        const th = Math.round(((swap ? s.w : s.h) / (swap ? s.h : s.w)) * tw);
        return (
          <button
            key={i}
            data-i={i}
            className={`thumb${v.page === i ? ' current' : ''}`}
            onClick={() => goToPage(d.id, i)}
            aria-label={`Go to page ${i + 1}`}
            aria-current={v.page === i ? 'page' : undefined}
          >
            <span className="thumb-img" style={{ width: tw, height: th }}>
              {visible.has(i) && <Thumb d={d} index={i} width={tw} rotation={v.rotation} />}
            </span>
            <span className="thumb-n">{i + 1}</span>
          </button>
        );
      })}
    </nav>
  );
}

const Thumb = memo(function Thumb({ d, index, width, rotation }: { d: ReaderDoc; index: number; width: number; rotation: number }) {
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
        task = page.render({ canvas: c, canvasContext: c.getContext('2d')!, viewport });
        await task.promise;
      } catch (e) {
        if (!(e instanceof RenderingCancelledException)) console.error(e);
      }
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [d, index, width, rotation]);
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
  return (
    <StatusBar
      left={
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
