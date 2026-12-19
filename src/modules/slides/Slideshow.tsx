/**
 * Slide show: full screen, fits any window size or aspect ratio (letterboxed), plays slide
 * transitions and entrance animations in their click order. Also drives the editor preview.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { Anim, Media, Pres, Slide } from './model';
import { SlideContent, makeCtx } from './render';
import { useSlides, getDoc, select } from './store';
import { platform } from '../../platform';

export interface Step {
  /** Starts by itself (with/after previous at the start of the slide). */
  auto: boolean;
  items: { a: Anim; at: number }[];
  dur: number;
}

/** Click groups of a slide's animations, with each effect's start time inside its group. */
export function buildSteps(anims: Anim[]): Step[] {
  const steps: Step[] = [];
  let subStart = 0;
  let subEnd = 0;
  for (const a of anims) {
    const last = steps[steps.length - 1];
    if (!last || a.trigger === 'click') {
      steps.push({ auto: !last && a.trigger !== 'click', items: [{ a, at: a.delay }], dur: a.delay + a.dur });
      subStart = 0;
      subEnd = a.delay + a.dur;
      continue;
    }
    if (a.trigger === 'after') subStart = subEnd;
    const at = subStart + a.delay;
    last.items.push({ a, at });
    subEnd = Math.max(subEnd, at + a.dur);
    last.dur = Math.max(last.dur, subEnd);
  }
  return steps;
}

const HIDES = (a: Anim) => a.effect !== 'other' || /entrance/i.test(a.label ?? '');

/** Styles for elements of a slide after `done` steps, with step `playing` animating. */
function animState(steps: Step[], done: number, playing: number | null, pres: Pres, slide: Slide) {
  const hidden = new Set<string>();
  const anim: Record<string, CSSProperties> = {};
  steps.forEach((s, i) => {
    for (const { a, at } of s.items) {
      if (!HIDES(a)) continue;
      if (i === playing) {
        const el = slide.elements.find((e) => e.id === a.target);
        const name = a.effect === 'fly' ? 'sl-a-fly' : a.effect === 'wipe' ? `sl-a-wipe-${a.dir ?? 'b'}` : a.effect === 'zoom' ? 'sl-a-zoom' : a.effect === 'fade' ? 'sl-a-fade' : 'sl-a-appear';
        const dir = a.dir ?? 'b';
        const fx = dir === 'l' ? -((el?.x ?? 0) + (el?.w ?? 0) + 20) : dir === 'r' ? pres.w - (el?.x ?? 0) + 20 : 0;
        const fy = dir === 't' ? -((el?.y ?? 0) + (el?.h ?? 0) + 20) : dir === 'b' ? pres.h - (el?.y ?? 0) + 20 : 0;
        anim[a.target] = {
          animation: `${name} ${Math.max(1, a.effect === 'appear' ? 1 : a.dur)}ms ${a.effect === 'fly' ? 'cubic-bezier(.2,.7,.2,1)' : 'ease-out'} ${at}ms both`,
          ['--fx' as string]: `${fx}pt`,
          ['--fy' as string]: `${fy}pt`,
        };
      } else if (i >= done) hidden.add(a.target);
    }
  });
  return { hidden, anim };
}

const TRANSITION_CLASS: Record<string, string> = { fade: 'fade', push: 'push', wipe: 'wipe', cover: 'cover', split: 'split', zoom: 'zoom', other: 'fade' };

interface PlayerProps {
  pres: Pres;
  media: Map<string, Media>;
  start: number;
  /** Fit inside this box (px). */
  width: number;
  height: number;
  /** Preview: play the transition and every step by itself, then stop. */
  auto?: 'transition' | 'animations';
  onDone?: () => void;
  onIndex?: (i: number) => void;
  controls?: boolean;
  onExit?: () => void;
}

export function Player({ pres, media, start, width, height, auto, onDone, onIndex, controls, onExit }: PlayerProps) {
  const visible = useMemo(() => pres.slides.map((s, i) => ({ s, i })).filter((x) => auto || !x.s.hidden || x.i === start), [pres, auto, start]);
  const first = Math.max(0, visible.findIndex((x) => x.i === start));
  const [pos, setPos] = useState(first);
  const [done, setDone] = useState(0);
  const [playing, setPlaying] = useState<number | null>(null);
  const [trans, setTrans] = useState<{ from: number; key: number } | null>(auto === 'transition' && first > 0 ? { from: first - 1, key: 1 } : auto === 'transition' ? { from: -1, key: 1 } : null);
  const [end, setEnd] = useState(false);
  const timers = useRef<number[]>([]);
  const clear = () => {
    timers.current.forEach((t) => clearTimeout(t));
    timers.current = [];
  };
  const later = (fn: () => void, ms: number) => timers.current.push(window.setTimeout(fn, ms));
  useEffect(() => clear, []);

  const cur = visible[pos];
  const steps = useMemo(() => (cur ? buildSteps(cur.s.anims) : []), [cur]);

  useEffect(() => {
    if (cur) onIndex?.(cur.i);
  }, [cur, onIndex]);

  const play = useCallback(
    (i: number) => {
      const st = steps[i];
      if (!st) return;
      setPlaying(i);
      setDone(i);
      later(() => {
        setPlaying(null);
        setDone(i + 1);
      }, st.dur + 30);
    },
    [steps],
  );

  // Entering a slide: transition first, then the steps that start by themselves.
  useEffect(() => {
    clear();
    if (!cur) return;
    const tDur = trans ? (cur.s.transition?.type && cur.s.transition.type !== 'none' ? cur.s.transition.dur : 0) : 0;
    if (trans) later(() => setTrans(null), tDur + 20);
    const startSteps = () => {
      if (auto === 'animations' || auto === 'transition') {
        // Preview: everything in order with short pauses for clicks.
        let t = 0;
        steps.forEach((s, i) => {
          later(() => play(i), t);
          t += s.dur + 350;
        });
        if (auto === 'transition' && !steps.length) later(() => onDone?.(), 200);
        else later(() => onDone?.(), t + 200);
        if (auto === 'transition') return;
      } else if (steps[0]?.auto) play(0);
      const adv = cur.s.transition?.advAfter;
      if (adv !== undefined && !auto) {
        const total = steps.filter((s) => s.auto).reduce((a, s) => a + s.dur, 0);
        later(() => next(), Math.max(adv, total));
      }
    };
    if (tDur) later(startSteps, tDur);
    else startSteps();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pos]);

  const goto = useCallback(
    (p: number, withTransition: boolean, builtTo?: number) => {
      clear();
      setPlaying(null);
      setEnd(false);
      if (withTransition) setTrans({ from: pos, key: Date.now() });
      else setTrans(null);
      setDone(builtTo ?? 0);
      setPos(p);
    },
    [pos],
  );

  const next = useCallback(() => {
    if (end) return onExit?.();
    if (playing !== null) {
      // A click during an animation finishes it.
      clear();
      setPlaying(null);
      setDone(playing + 1);
      return;
    }
    if (done < steps.length) return play(done);
    if (pos < visible.length - 1) return goto(pos + 1, true);
    if (controls) setEnd(true);
    else onDone?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [end, playing, done, steps, pos, visible.length, play, goto, controls]);

  const prev = useCallback(() => {
    if (end) return setEnd(false);
    clear();
    setPlaying(null);
    if (done > 0 && !(done === 1 && steps[0]?.auto)) return setDone(done - 1);
    if (pos > 0) {
      const p = visible[pos - 1];
      goto(pos - 1, false, buildSteps(p.s.anims).length);
    }
  }, [end, done, steps, pos, visible, goto]);

  // Keyboard and mouse (slide show only)
  useEffect(() => {
    if (!controls) return;
    const key = (e: KeyboardEvent) => {
      const k = e.key;
      if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter', 'n', 'N'].includes(k)) next();
      else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p', 'P'].includes(k)) prev();
      else if (k === 'Home') goto(0, false);
      else if (k === 'End') goto(visible.length - 1, false, buildSteps(visible[visible.length - 1].s.anims).length);
      else if (k === 'Escape' || k === '-') onExit?.();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [controls, next, prev, goto, onExit, visible]);

  const wheel = useRef(0);
  const k = Math.min(width / (pres.w * (4 / 3)), height / (pres.h * (4 / 3)));
  const sw = pres.w * (4 / 3) * k, sh = pres.h * (4 / 3) * k;
  const layer = (slide: Slide, built: number, playingStep: number | null, cls = '', style?: CSSProperties) => {
    const st = buildSteps(slide.anims);
    const { hidden, anim } = animState(st, built, playingStep, pres, slide);
    const ctx = makeCtx(pres, slide, media, { hiddenIds: hidden, anim });
    return (
      <div className={`sl-show-layer ${cls}`} style={style} key={`${slide.id}${cls}`}>
        <div className="sl-scale" style={{ transform: `scale(${k})` }}>
          <SlideContent slide={slide} ctx={ctx} />
        </div>
      </div>
    );
  };
  const t = cur?.s.transition;
  const tcls = trans && t && t.type !== 'none' ? `t-${TRANSITION_CLASS[t.type]} d-${t.dir ?? (t.type === 'push' ? 'b' : 'r')}` : '';
  const from = trans && trans.from >= 0 ? visible[trans.from] : null;

  return (
    <div
      className="sl-show-stage"
      style={{ width: sw, height: sh, ['--tdur' as string]: `${t?.dur ?? 700}ms` }}
      onPointerUp={(e) => {
        if (!controls || (e.target as HTMLElement).closest('.sl-show-controls')) return;
        if (e.button === 0) next();
      }}
      onWheel={(e) => {
        if (!controls) return;
        const now = Date.now();
        if (now - wheel.current < 250) return;
        wheel.current = now;
        if (e.deltaY > 0) next();
        else if (e.deltaY < 0) prev();
      }}
    >
      {from && tcls && layer(from.s, buildSteps(from.s.anims).length, null, `out ${tcls}`)}
      {cur && !end && layer(cur.s, done, playing, tcls ? `in ${tcls}` : '')}
      {trans && trans.from < 0 && tcls && <div className="sl-show-layer out black" />}
      {end && (
        <div className="sl-show-end">
          <p>End of slide show. Click or press Esc to exit.</p>
        </div>
      )}
      {controls && (
        <div className="sl-show-controls">
          <button aria-label="Previous" onClick={prev}>
            <ChevronLeft size={18} />
          </button>
          <span>
            {cur ? cur.i + 1 : pres.slides.length} / {pres.slides.length}
          </span>
          <button aria-label="Next" onClick={next}>
            <ChevronRight size={18} />
          </button>
          <button aria-label="End show" onClick={() => onExit?.()}>
            <X size={18} />
          </button>
        </div>
      )}
    </div>
  );
}

/** Full-screen requests, in order (see Slideshow). */
let fsQueue: Promise<void> = Promise.resolve();

/** Full-screen show for the presentation in useSlides.show. */
export function Slideshow() {
  const show = useSlides((s) => s.show);
  const d = useSlides((s) => (show ? s.docs[show.id] : undefined));
  const [vp, setVp] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [idle, setIdle] = useState(false);
  const last = useRef(0);
  const root = useRef<HTMLDivElement>(null);

  const exit = useCallback(() => {
    const st = useSlides.getState();
    if (st.show) {
      const doc = getDoc(st.show.id);
      if (doc && last.current < doc.pres.slides.length) select(doc.id, { cur: last.current });
    }
    useSlides.getState().set({ show: null });
  }, []);


  useLayoutEffect(() => {
    if (!show) return;
    const p = platform();
    const native = !!p.setFullscreen;
    let alive = true;
    // Requests run one after another: leaving full screen for the previous show must finish
    // before this show asks for it, or its late "left full screen" would end this show.
    fsQueue = fsQueue.then(async () => {
      if (!alive) return;
      if (native) await p.setFullscreen!(true).catch(() => {});
      else await root.current?.requestFullscreen?.().catch(() => {});
    });
    const onResize = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    // Leaving full screen (Esc handled by the browser) ends the show, once this show was full
    // screen. A browser may still finish leaving full screen for the previous show just after this
    // one entered it: a loss within the first second keeps the show going in the window.
    let enteredAt = 0;
    const onFs = () => {
      if (native || !alive) return;
      if (document.fullscreenElement === root.current) enteredAt = performance.now();
      else if (enteredAt && !document.fullscreenElement && performance.now() - enteredAt > 1000) exit();
    };
    window.addEventListener('resize', onResize);
    document.addEventListener('fullscreenchange', onFs);
    onResize();
    return () => {
      alive = false;
      window.removeEventListener('resize', onResize);
      document.removeEventListener('fullscreenchange', onFs);
      fsQueue = fsQueue.then(async () => {
        if (native) await p.setFullscreen!(false).catch(() => {});
        else if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
      });
    };
  }, [show, exit]);

  useEffect(() => {
    if (!show) return;
    let t = window.setTimeout(() => setIdle(true), 2500);
    const move = () => {
      setIdle(false);
      clearTimeout(t);
      t = window.setTimeout(() => setIdle(true), 2500);
    };
    window.addEventListener('pointermove', move);
    return () => {
      clearTimeout(t);
      window.removeEventListener('pointermove', move);
    };
  }, [show]);

  const onIndex = useCallback((i: number) => void (last.current = i), []);
  if (!show || !d) return null;
  return createPortal(
    <div className={`sl-show${idle ? ' idle' : ''}`} ref={root} role="dialog" aria-label="Slide show" data-testid="slideshow">
      <Player pres={d.pres} media={d.media} start={show.from} width={vp.w} height={vp.h} controls onExit={exit} onIndex={onIndex} />
    </div>,
    document.body,
  );
}

/** Animation / transition preview on top of the editing canvas. */
export function Preview() {
  const pv = useSlides((s) => s.preview);
  const d = useSlides((s) => (pv ? s.docs[pv.id] : undefined));
  const host = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const page = document.querySelector('.sl-page') as HTMLElement | null;
    if (page) setBox({ w: page.clientWidth, h: page.clientHeight });
  }, [pv]);
  useEffect(() => {
    if (!pv) return;
    const stop = (e: KeyboardEvent | PointerEvent) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return;
      useSlides.getState().set({ preview: null });
    };
    window.addEventListener('keydown', stop);
    window.addEventListener('pointerdown', stop);
    return () => {
      window.removeEventListener('keydown', stop);
      window.removeEventListener('pointerdown', stop);
    };
  }, [pv]);
  if (!pv || !d || !box.w) return null;
  const page = document.querySelector('.sl-page') as HTMLElement | null;
  if (!page) return null;
  return createPortal(
    <div className="sl-preview" ref={host}>
      <Player key={pv.t} pres={d.pres} media={d.media} start={pv.slide} width={box.w} height={box.h} auto={pv.kind} onDone={() => useSlides.getState().set({ preview: null })} />
    </div>,
    page,
  );
}
