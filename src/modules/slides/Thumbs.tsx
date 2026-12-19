/** Slide thumbnails: select (Ctrl/Shift for several), drag to reorder, right-click for slide actions. */
import { memo, useEffect, useRef, useState } from 'react';
import { Plus, CopyPlus, Trash2, EyeOff, Eye, LayoutTemplate, Copy, ClipboardPaste, Sparkles } from 'lucide-react';
import type { Media, Pres, Slide } from './model';
import { SlideBox } from './render';
import { select, useSlides, type SlidesDoc } from './store';
import * as act from './actions';
import { openContextMenu } from '../../components/Menu';
import { focusArea } from './Canvas';

const W = 168;

/** Renders the slide only while it is (nearly) on screen: large decks stay fast. */
type ThumbProps = { pres: Pres; slide: Slide; media: Map<string, Media>; width: number };
/** Re-render only when this slide or the deck's look changed, not on edits to other slides. */
export const sameLook = (a: ThumbProps, b: ThumbProps) =>
  a.slide === b.slide && a.media === b.media && a.width === b.width && a.pres.theme === b.pres.theme && a.pres.master === b.pres.master &&
  a.pres.layouts === b.pres.layouts && a.pres.w === b.pres.w && a.pres.h === b.pres.h && a.pres.clrMap === b.pres.clrMap && a.pres.defaultText === b.pres.defaultText;

const Thumb = memo(function Thumb({ pres, slide, media, width }: ThumbProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [vis, setVis] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') return setVis(true);
    const io = new IntersectionObserver((es) => setVis(es.some((x) => x.isIntersecting)), { rootMargin: '400px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const h = (pres.h / pres.w) * width;
  return (
    <div ref={ref} className="sl-thumb-img" style={{ width, height: h }}>
      {vis && <SlideBox pres={pres} slide={slide} media={media} width={width} />}
    </div>
  );
}, sameLook);

export function Thumbs({ d }: { d: SlidesDoc }) {
  const list = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ from: number[]; over: number; y0: number; on: boolean } | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;
  const { pres, cur, slideSel } = d;

  // Keep the current slide in view.
  useEffect(() => {
    list.current?.querySelector(`[data-slide="${cur}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [cur]);

  const click = (e: React.PointerEvent | React.MouseEvent, i: number) => {
    focusArea.current = 'thumbs';
    if (e.shiftKey) {
      const a = Math.min(cur, i), b = Math.max(cur, i);
      select(d.id, { slideSel: Array.from({ length: b - a + 1 }, (_, k) => a + k) });
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      const has = slideSel.includes(i);
      const next = has ? slideSel.filter((x) => x !== i) : [...slideSel, i];
      if (next.length) select(d.id, { slideSel: next, ...(has && i === cur ? { cur: next[0] } : {}) });
      return;
    }
    if (i !== cur) select(d.id, { cur: i });
    else if (slideSel.length > 1 && !slideSel.includes(i)) select(d.id, { slideSel: [i] });
  };

  const overIndex = (clientY: number): number => {
    const items = Array.from(list.current?.querySelectorAll<HTMLElement>('[data-slide]') ?? []);
    for (let i = 0; i < items.length; i++) {
      const r = items[i].getBoundingClientRect();
      if (clientY < r.top + r.height / 2) return i;
    }
    return items.length;
  };

  const onDown = (e: React.PointerEvent, i: number) => {
    if (e.button !== 0) return;
    const multi = e.shiftKey || e.ctrlKey || e.metaKey;
    click(e, i);
    if (multi) return;
    const from = slideSel.includes(i) && slideSel.length > 1 ? slideSel : [i];
    setDrag({ from, over: i, y0: e.clientY, on: false });
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const g = dragRef.current;
    if (!g) return;
    if (!g.on && Math.abs(e.clientY - g.y0) < 5) return;
    // Scroll while dragging near the edges.
    const r = list.current!.getBoundingClientRect();
    if (e.clientY < r.top + 30) list.current!.scrollTop -= 12;
    else if (e.clientY > r.bottom - 30) list.current!.scrollTop += 12;
    setDrag({ ...g, on: true, over: overIndex(e.clientY) });
  };
  const onUp = () => {
    const g = dragRef.current;
    setDrag(null);
    if (g?.on) act.moveSlides(g.from, g.over);
  };

  const menu = (e: React.MouseEvent, i: number) => {
    e.preventDefault();
    focusArea.current = 'thumbs';
    if (!slideSel.includes(i)) select(d.id, { cur: i });
    const hidden = pres.slides[i]?.hidden;
    const n = slideSel.includes(i) ? slideSel.length : 1;
    openContextMenu(e, [
      { label: 'New slide', icon: Plus, onSelect: () => act.addSlide() },
      { label: n > 1 ? `Duplicate ${n} slides` : 'Duplicate slide', icon: CopyPlus, shortcut: 'Ctrl+D', onSelect: () => act.duplicateSlides() },
      { label: n > 1 ? `Delete ${n} slides` : 'Delete slide', icon: Trash2, shortcut: 'Delete', onSelect: () => act.deleteSlides() },
      { separator: true },
      { label: 'Copy', icon: Copy, shortcut: 'Ctrl+C', onSelect: () => act.copySlides() },
      { label: 'Paste', icon: ClipboardPaste, shortcut: 'Ctrl+V', disabled: !useSlides.getState().clip?.slides, onSelect: () => act.pasteClip() },
      { separator: true },
      { label: 'Layout', icon: LayoutTemplate, submenu: pres.layouts.map((l) => ({ label: l.name, onSelect: () => act.setLayout(l.id) })) },
      { label: hidden ? 'Show slide' : 'Hide slide', icon: hidden ? Eye : EyeOff, onSelect: () => act.toggleHidden() },
    ]);
  };

  return (
    <div className="sl-thumbs" ref={list} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} role="listbox" aria-label="Slides" aria-multiselectable="true" data-testid="slide-thumbs">
      {pres.slides.map((s, i) => (
        <div key={s.id} className="sl-thumb-row" data-slide={i}>
          {drag?.on && drag.over === i && <div className="sl-drop" />}
          <span className="sl-thumb-n">
            {i + 1}
            {s.transition && s.transition.type !== 'none' && <Sparkles size={10} aria-label="Has a transition" />}
          </span>
          <div
            className={`sl-thumb${i === cur ? ' current' : ''}${slideSel.includes(i) && slideSel.length > 1 ? ' selected' : ''}${s.hidden ? ' hidden-slide' : ''}${drag?.on && drag.from.includes(i) ? ' dragging' : ''}`}
            role="option"
            aria-selected={i === cur}
            aria-label={`Slide ${i + 1}`}
            onPointerDown={(e) => onDown(e, i)}
            onContextMenu={(e) => menu(e, i)}
          >
            <Thumb pres={pres} slide={s} media={d.media} width={W} />
          </div>
        </div>
      ))}
      {drag?.on && drag.over === pres.slides.length && <div className="sl-drop end" />}
      <button className="sl-thumb-add" onClick={() => act.addSlide(undefined, pres.slides.length)} title="New slide at the end">
        <Plus size={16} />
      </button>
    </div>
  );
}
