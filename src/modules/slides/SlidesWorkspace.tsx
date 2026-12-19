/** Slides: ribbon, thumbnails | canvas | format pane, status bar, slide show and PDF/print output. */
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { useShallow } from 'zustand/react/shallow';
import { FolderOpen, Info, X, Play, ChevronDown, ChevronUp } from 'lucide-react';
import { Ribbon } from '../../components/Ribbon';
import { DocTabs } from '../../app/DocTabs';
import { StatusBar } from '../../app/StatusBar';
import { AppIcon } from '../../components/AppIcon';
import { useWorkspace } from '../../state/workspace';
import { bumpTick } from '../../state/tick';
import { useUi } from '../../state/ui';
import { runCommand } from '../../services/commands';
import { newDocument, openPath, openWithDialog } from '../../services/documents';
import { zoomStep } from '../../services/zoom';
import { relativeTime, greeting } from '../home/Home';
import { dirname } from '../../core/path';
import { BUILTIN_THEMES, findElem, type Theme } from './model';
import { SlideBox } from './render';
import { Canvas, focusArea, startEditing } from './Canvas';
import { Thumbs } from './Thumbs';
import { Panel } from './Panel';
import { Slideshow, Preview } from './Slideshow';
import { slidesRibbon } from './ribbon';
import { getDoc, select, undo, redo, useSlides, curSlide, type SlidesDoc } from './store';
import { isLineGeom } from './geometry';
import { setNextTheme } from './adapter';
import * as act from './actions';
import { textEditor } from './textEdit';

// Ribbon buttons re-evaluate their state whenever a presentation or view setting changes.
useSlides.subscribe(() => bumpTick());

export function SlidesWorkspace() {
  const activeId = useWorkspace((s) => s.activeByKind.slides);
  const tabs = useMemo(() => slidesRibbon(), []);
  const d = useSlides((s) => (activeId ? s.docs[activeId] : undefined));
  const opening = useWorkspace((s) => !!activeId && s.docs.some((x) => x.id === activeId));
  const thumbs = useSlides((s) => s.thumbs);
  const panel = useSlides((s) => s.panel);
  useKeys(d);
  usePrint(d);
  return (
    <div className="module-shell anim-module slides-module">
      <DocTabs kind="slides" />
      {activeId && d ? (
        <>
          <Ribbon tabs={tabs} accent="var(--slides)" />
          <Unsupported d={d} />
          <div className="sl-main">
            {thumbs && <Thumbs d={d} key={`t-${d.id}`} />}
            <Canvas d={d} key={`c-${d.id}`} />
            {panel && <Panel d={d} />}
          </div>
          <SlidesStatus d={d} />
          <Preview />
          <PrintDeck />
        </>
      ) : activeId && opening ? (
        <div className="sl-loading" aria-busy="true">
          <span className="spinner" /> Opening presentation…
        </div>
      ) : (
        <SlidesStart />
      )}
      <Slideshow />
    </div>
  );
}

/* ------------------------------------------------------------------ unsupported features */

function Unsupported({ d }: { d: SlidesDoc }) {
  const hidden = useSlides((s) => !!s.infoHidden[d.id]);
  const [open, setOpen] = useState(false);
  const list = d.pres.unsupported;
  if (!list.length || hidden) return null;
  return (
    <div className="sl-info" role="status" data-testid="unsupported-bar">
      <Info size={15} />
      <div className="sl-info-text">
        <b>Kept as-is, not editable here:</b> {list.slice(0, 3).join(', ')}
        {list.length > 3 && !open && <> and {list.length - 3} more</>}. These items are shown as placeholders where possible and are saved back unchanged.
        {open && (
          <ul>
            {list.map((u) => (
              <li key={u}>{u}</li>
            ))}
          </ul>
        )}
      </div>
      {list.length > 3 && (
        <button className="btn btn-sm" onClick={() => setOpen(!open)}>
          {open ? <ChevronUp size={13} /> : <ChevronDown size={13} />} {open ? 'Less' : 'Details'}
        </button>
      )}
      <button className="icon-btn" aria-label="Dismiss" onClick={() => useSlides.getState().set({ infoHidden: { ...useSlides.getState().infoHidden, [d.id]: true } })}>
        <X size={14} />
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ status bar */

function SlidesStatus({ d }: { d: SlidesDoc }) {
  const zoom = useSlides((s) => s.zoom);
  const n = d.pres.slides.length;
  const s = curSlide(d);
  const pct = typeof zoom === 'number' ? zoom : null;
  return (
    <StatusBar
      left={
        <>
          <span className="status-item" data-testid="slide-status">{n ? `Slide ${d.cur + 1} of ${n}` : 'No slides'}</span>
          {s?.hidden && <span className="status-item muted">Hidden in slide show</span>}
          {d.sel.length > 1 && <span className="status-item muted">{d.sel.length} objects selected</span>}
          {useSlides.getState().tool && <span className="status-item muted">Click or drag on the slide to place it (Esc to cancel)</span>}
        </>
      }
      right={
        <>
          <button className="status-btn" title="Slide show from current slide (Shift+F5)" onClick={() => void runCommand('slides.showCurrent')} disabled={!n}>
            <Play size={12} /> Slide show
          </button>
          <span className="status-zoom">
            <button className="icon-btn" aria-label="Zoom out" onClick={() => zoomStep(-1)}>
              −
            </button>
            <input type="range" min={10} max={400} step={5} value={pct ?? 100} aria-label="Zoom" onChange={(e) => useSlides.getState().set({ zoom: Number(e.target.value) })} />
            <button className="icon-btn" aria-label="Zoom in" onClick={() => zoomStep(1)}>
              +
            </button>
            <button className="zoom-label status-btn" title="Fit slide to window" onClick={() => useSlides.getState().set({ zoom: 'fit' })}>
              {pct === null ? 'Fit' : `${Math.round(pct)}%`}
            </button>
          </span>
        </>
      }
    />
  );
}

/* ------------------------------------------------------------------ start screen */

function SlidesStart() {
  const recents = useWorkspace(useShallow((s) => s.recents.filter((r) => r.kind === 'slides')));
  const create = (t?: Theme) => {
    setNextTheme(t);
    newDocument('slides');
  };
  return (
    <div className="app-start anim-module" style={{ '--card': 'var(--slides)' } as CSSProperties}>
      <div className="app-start-inner">
        <h1 className="home-greeting">{greeting()}</h1>
        <h2 className="app-start-h">New</h2>
        <div className="template-row">
          <button className="template-card stagger" style={{ '--i': 0 } as CSSProperties} onClick={() => create()} data-testid="new-blank-presentation">
            <span className="template-thumb">
              <span className="paper slides-paper">
                <b />
                <i />
              </span>
            </span>
            <span>Blank presentation</span>
          </button>
          {BUILTIN_THEMES.slice(1, 5).map((t, i) => (
            <button key={t.name} className="template-card stagger" style={{ '--i': i + 1 } as CSSProperties} onClick={() => create(t)} data-theme={t.name}>
              <span className="template-thumb">
                <span className="paper slides-paper themed" style={{ background: t.colors.lt1, '--a1': t.colors.accent1, '--a2': t.colors.accent2, '--tx': t.colors.dk1 } as CSSProperties}>
                  <b />
                  <i />
                </span>
              </span>
              <span>{t.name}</span>
            </button>
          ))}
          <button className="template-card stagger" style={{ '--i': 5 } as CSSProperties} onClick={() => void openWithDialog('slides')}>
            <span className="template-thumb open-thumb">
              <FolderOpen size={34} strokeWidth={1.3} />
            </span>
            <span>Open…</span>
          </button>
        </div>
        <p className="muted app-start-note">Opens and saves PowerPoint presentations (.pptx). Legacy .ppt and OpenDocument .odp are not supported; save them as .pptx first.</p>
        <h2 className="app-start-h">Recent</h2>
        <div className="recents-table">
          <div className="recents-row header app-recents-row">
            <span />
            <span>Name</span>
            <span>Location</span>
            <span>Opened</span>
          </div>
          {recents.length === 0 && <div className="recents-empty">Presentations you open or save will appear here.</div>}
          {recents.slice(0, 12).map((r, i) => (
            <button key={r.path} className="recents-row app-recents-row stagger" style={{ '--i': i + 6 } as CSSProperties} onClick={() => void openPath(r.path)}>
              <AppIcon kind="slides" size={20} />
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

/* ------------------------------------------------------------------ keyboard */

const inField = (t: EventTarget | null) => t instanceof HTMLElement && !!t.closest('input, textarea, select, [contenteditable="true"]');
const mod = (e: KeyboardEvent) => e.ctrlKey || e.metaKey;

function useKeys(d: SlidesDoc | undefined) {
  const id = d?.id;
  useEffect(() => {
    if (!id) return;
    let pasted = false;
    const onPaste = (e: ClipboardEvent) => {
      if (inField(e.target) || useWorkspace.getState().module !== 'slides') return;
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'));
      pasted = true;
      if (file) {
        e.preventDefault();
        void file.arrayBuffer().then((b) => act.insertImage(new Uint8Array(b), file.type, file.name || 'Picture'));
      } else if (useSlides.getState().clip) {
        e.preventDefault();
        act.pasteClip();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      const ui = useUi.getState();
      if (e.defaultPrevented || ui.dialogs.length || ui.paletteOpen || ui.backstageOpen) return;
      if (useWorkspace.getState().module !== 'slides') return;
      const st = useSlides.getState();
      if (st.show || st.preview) return;
      const doc = getDoc(id);
      const k = e.key;
      if (!doc) return;
      if (inField(e.target)) {
        // The text editor has no history of its own: undo/redo go through the presentation.
        const lk = k.toLowerCase();
        if (mod(e) && (e.target as HTMLElement).closest('.sl-canvas') && (lk === 'z' || lk === 'y')) {
          e.preventDefault();
          e.stopPropagation();
          if (lk === 'y' || e.shiftKey) redo(id);
          else undo(id);
        }
        return;
      }
      const done = () => {
        e.preventDefault();
        e.stopPropagation();
      };
      const thumbs = focusArea.current === 'thumbs';

      if (mod(e) && !e.altKey) {
        const lk = k.toLowerCase();
        if (lk === 'z' && !e.shiftKey) return done(), undo(id);
        if (lk === 'y' || (lk === 'z' && e.shiftKey)) return done(), redo(id);
        if (lk === 'c') return done(), thumbs ? act.copySlides() : act.copySelection();
        if (lk === 'x') {
          done();
          if (thumbs) {
            act.copySlides();
            act.deleteSlides();
          } else act.copySelection(true);
          return;
        }
        if (lk === 'v') {
          // Let the native paste event deliver pictures from other apps; fall back to our clipboard.
          pasted = false;
          setTimeout(() => !pasted && st.clip && act.pasteClip(), 0);
          return;
        }
        if (lk === 'd') return done(), thumbs ? act.duplicateSlides() : act.duplicateSelection();
        if (lk === 'a') return done(), act.selectAll();
        if (lk === 'g') return done(), e.shiftKey ? act.ungroup() : act.group();
        if (lk === 'm') return done(), act.addSlide();
        if (lk === 'b' || lk === 'i' || lk === 'u') return done(), act.toggleRun(lk as 'b' | 'i' | 'u');
        if (k === ']' || k === '>') return done(), act.growFont(1);
        if (k === '[' || k === '<') return done(), act.growFont(-1);
        if (lk === 'l' || lk === 'e' || lk === 'r' || lk === 'j') return done(), act.setAlign(({ l: 'l', e: 'ctr', r: 'r', j: 'just' } as const)[lk]);
        return;
      }
      if (e.altKey) return;

      if (k === 'Escape') {
        if (st.tool) return done(), st.set({ tool: null });
        if (doc.cropping) return done(), select(id, { cropping: null });
        if (doc.sel.length) return done(), select(id, { sel: [] });
        return;
      }

      // The text editor is opening but has no focus yet: send the key to it instead of losing it.
      if (doc.editing) {
        const ed = textEditor();
        if (ed && !ed.isDestroyed) {
          done();
          if (k.length === 1) ed.chain().focus().insertContent(k).run();
          else if (k === 'Enter') ed.chain().focus().splitBlock().run();
          else if (k === 'Backspace') ed.chain().focus().deleteSelection().run() || ed.commands.joinBackward();
          else ed.commands.focus();
          return;
        }
      }

      if (thumbs || !doc.sel.length) {
        const n = doc.pres.slides.length;
        const go = (i: number) => n && select(id, { cur: Math.max(0, Math.min(n - 1, i)), slideSel: [Math.max(0, Math.min(n - 1, i))], sel: [] });
        if (k === 'ArrowDown' || k === 'ArrowRight' || k === 'PageDown') return done(), go(doc.cur + 1);
        if (k === 'ArrowUp' || k === 'ArrowLeft' || k === 'PageUp') return done(), go(doc.cur - 1);
        if (k === 'Home') return done(), go(0);
        if (k === 'End') return done(), go(n - 1);
        if (thumbs && (k === 'Delete' || k === 'Backspace')) return done(), act.deleteSlides();
        if (thumbs && k === 'Enter') return done(), act.addSlide();
        if (k === 'Tab' && !thumbs) {
          const els = curSlide(doc)?.elements ?? [];
          if (els.length) return done(), select(id, { sel: [els[e.shiftKey ? els.length - 1 : 0].id] });
        }
        return;
      }

      // Objects selected on the canvas.
      if (k === 'Delete' || k === 'Backspace') return done(), act.deleteSelection();
      const step = e.shiftKey ? 10 : 1;
      if (k === 'ArrowLeft') return done(), act.nudge(-step, 0);
      if (k === 'ArrowRight') return done(), act.nudge(step, 0);
      if (k === 'ArrowUp') return done(), act.nudge(0, -step);
      if (k === 'ArrowDown') return done(), act.nudge(0, step);
      if (k === 'Tab') {
        const els = curSlide(doc)?.elements ?? [];
        const i = els.findIndex((x) => x.id === doc.sel[0]);
        const next = els[(i + (e.shiftKey ? -1 : 1) + els.length) % els.length];
        if (next) return done(), select(id, { sel: [next.id] });
        return;
      }
      const s = curSlide(doc);
      const one = doc.sel.length === 1 && s ? findElem(s.elements, doc.sel[0]) : undefined;
      const editable = one && ((one.kind === 'shape' && !one.cxn && !isLineGeom(one.geom)) || one.kind === 'table');
      if (!editable || !one) return;
      const target = one.kind === 'table' ? `${one.id}:0:0` : one.id;
      if (k === 'Enter' || k === 'F2') return done(), startEditing(doc, target, { all: true });
      if (k.length === 1 && !e.ctrlKey && !e.metaKey) return done(), startEditing(doc, target, { text: k });
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('paste', onPaste);
    };
  }, [id]);
}

/* ------------------------------------------------------------------ print / PDF */

function usePrint(d: SlidesDoc | undefined) {
  const id = d?.id;
  useEffect(() => {
    if (!id) return;
    const before = () => {
      const doc = getDoc(id);
      if (!doc || useWorkspace.getState().module !== 'slides') return;
      let st = document.getElementById('tessera-print-page');
      if (!st) {
        st = document.createElement('style');
        st.id = 'tessera-print-page';
        document.head.appendChild(st);
      }
      st.textContent = `@media print { @page { size: ${doc.pres.w}pt ${doc.pres.h}pt; margin: 0; } }`;
      document.body.classList.add('printing-slides');
    };
    const after = () => document.body.classList.remove('printing-slides');
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
      after();
    };
  }, [id]);
}

/** Rendered into document.body while printing: one page per visible slide. */
export function PrintDeck() {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    const before = () => {
      if (useWorkspace.getState().module !== 'slides') return;
      const a = useWorkspace.getState().activeByKind.slides;
      if (a && getDoc(a)) flushSync(() => setId(a));
    };
    const after = () => setId(null);
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, []);
  const d = id ? getDoc(id) : undefined;
  if (!d) return null;
  const wpx = d.pres.w * (4 / 3);
  return createPortal(
    <div className="sl-print" data-testid="slides-print">
      {d.pres.slides
        .filter((s) => !s.hidden)
        .map((s) => (
          <div className="sl-print-page" key={s.id} style={{ width: `${d.pres.w}pt`, height: `${d.pres.h}pt` }}>
            <SlideBox pres={d.pres} slide={s} media={d.media} width={wpx} />
          </div>
        ))}
    </div>,
    document.body,
  );
}
