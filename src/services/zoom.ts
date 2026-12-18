/**
 * One zoom controller for every app, so zoom behaves the same in Docs, Sheets and PDF:
 *  - Ctrl + Plus / Ctrl + = / numpad +   zoom in
 *  - Ctrl + Minus / numpad -             zoom out
 *  - Ctrl + 0                            back to 100%
 *  - Ctrl + mouse wheel                  zoom in steps, around the pointer
 *  - touchpad pinch (two fingers)        smooth zoom, around the fingers
 * Step changes are animated with a short ease-out, like a desktop office suite.
 */
import { useWorkspace, type ModuleId } from '../state/workspace';
import { useUi } from '../state/ui';
import { reducedMotion } from './motion';

export interface ZoomTarget {
  /** Current zoom in percent (100 = actual size). */
  get(): number;
  /** Apply a zoom in percent. */
  set(pct: number): void;
  /** Ctrl+0: back to the default view. */
  reset(): void;
  min: number;
  max: number;
  /** Next zoom for a step in or out; defaults to the next multiple of 10%. */
  step?(pct: number, dir: 1 | -1): number;
  /** The scrolling element, so the point under the pointer can stay put while zooming. */
  scroller?(): HTMLElement | null;
  /** Expensive targets (PDF rendering) skip the per-frame animation. */
  animate?: boolean;
}

const targets = new Map<ModuleId, ZoomTarget>();

export function registerZoom(module: ModuleId, t: ZoomTarget): () => void {
  targets.set(module, t);
  return () => {
    if (targets.get(module) === t) targets.delete(module);
  };
}

function active(): ZoomTarget | null {
  return targets.get(useWorkspace.getState().module) ?? null;
}

const clamp = (t: ZoomTarget, v: number) => Math.min(t.max, Math.max(t.min, v));

export function defaultStep(pct: number, dir: 1 | -1): number {
  const r = Math.round(pct);
  return dir > 0 ? Math.floor(r / 10) * 10 + 10 : Math.ceil(r / 10) * 10 - 10;
}

type Point = { x: number; y: number };

/** Change zoom while keeping the content under `at` (client coordinates) in place. */
function apply(t: ZoomTarget, next: number, at?: Point) {
  const prev = t.get();
  next = clamp(t, next);
  if (Math.abs(next - prev) < 0.01) return;
  const el = t.scroller?.() ?? null;
  let fix: (() => void) | null = null;
  if (el) {
    const r = el.getBoundingClientRect();
    const px = (at ? at.x : r.left + r.width / 2) - r.left;
    const py = (at ? at.y : r.top) - r.top;
    const cx = el.scrollLeft + px;
    const cy = el.scrollTop + py;
    const ratio = next / prev;
    fix = () => {
      el.scrollLeft = cx * ratio - px;
      el.scrollTop = cy * ratio - py;
    };
  }
  t.set(next);
  // React commits the new size before the next frame; then restore the anchor point.
  if (fix) requestAnimationFrame(fix);
}

let anim = 0;
/** Animate from the current zoom to `to` over ~160 ms. */
export function zoomTo(to: number, at?: Point, t = active()) {
  if (!t) return;
  cancelAnimationFrame(anim);
  to = clamp(t, to);
  if (t.animate === false || reducedMotion()) {
    apply(t, to, at);
    return;
  }
  const from = t.get();
  const start = performance.now();
  const D = 160;
  const frame = (now: number) => {
    const k = Math.min(1, (now - start) / D);
    const e = 1 - Math.pow(1 - k, 3);
    const v = k >= 1 ? to : from + (to - from) * e;
    apply(t, k >= 1 ? v : Math.round(v * 10) / 10, at);
    if (k < 1) anim = requestAnimationFrame(frame);
  };
  anim = requestAnimationFrame(frame);
}

/** One step in or out (keyboard, ribbon and status bar buttons, mouse wheel notch). */
export function zoomStep(dir: 1 | -1, at?: Point, t = active()) {
  if (!t) return;
  const cur = t.get();
  zoomTo((t.step ?? defaultStep)(cur, dir), at, t);
}

export function zoomReset(t = active()) {
  if (!t) return;
  cancelAnimationFrame(anim);
  t.reset();
}

// ------------------------------------------------------------------ input
let pinch: { factor: number; at: Point } | null = null;
let pinchFrame = 0;

function onWheel(e: WheelEvent) {
  if (!e.ctrlKey) return;
  // Always stop the web view from zooming the whole window (the app chrome must stay put).
  e.preventDefault();
  const t = active();
  if (!t) return;
  const at = { x: e.clientX, y: e.clientY };
  // A mouse wheel notch is a large whole number of pixels (or lines); a touchpad pinch sends
  // many small fractional deltas, which zoom smoothly in proportion to the finger movement.
  // (Windows Precision Touchpads arrive in Chromium/WebView2 as ctrl+wheel with deltaY = -100*ln(scale),
  // so one event is a few pixels; a wheel notch is ~100 px, or a fraction of that under display
  // scaling such as 125%, so size alone tells them apart.)
  const notch = e.deltaMode !== 0 || Math.abs(e.deltaY) >= 50;
  if (notch) {
    zoomStep(e.deltaY < 0 ? 1 : -1, at, t);
    return;
  }
  cancelAnimationFrame(anim);
  // Cap one event's effect so a burst of events can't jump the zoom.
  const f = Math.min(1.5, Math.max(1 / 1.5, Math.exp(-e.deltaY * 0.01)));
  pinch = pinch ? { factor: pinch.factor * f, at } : { factor: f, at };
  if (!pinchFrame) {
    pinchFrame = requestAnimationFrame(() => {
      pinchFrame = 0;
      const p = pinch;
      pinch = null;
      if (!p) return;
      const cur = t.get();
      apply(t, Math.round(cur * p.factor * 10) / 10, p.at);
    });
  }
}

function onKey(e: KeyboardEvent) {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  let dir: 1 | -1 | 0 | null = null;
  if (e.code === 'NumpadAdd' || e.key === '+' || e.key === '=' || e.code === 'Equal') dir = 1;
  else if (e.code === 'NumpadSubtract' || e.key === '-' || e.key === '_' || e.code === 'Minus') dir = -1;
  else if (e.code === 'Digit0' || e.code === 'Numpad0') dir = 0;
  if (dir === null) return;
  // Always stop the web view from scaling the whole window, even when nothing zooms.
  e.preventDefault();
  const ui = useUi.getState();
  if (ui.dialogs.length || ui.paletteOpen) return;
  const t = active();
  if (!t) return; // Home, Settings: nothing to zoom
  e.stopImmediatePropagation();
  if (dir === 0) zoomReset(t);
  else zoomStep(dir, undefined, t);
}

// Safari/WebKit on Apple systems reports pinch as gesture events instead of ctrl+wheel.
let gestureBase = 0;
function onGestureStart(e: Event) {
  const t = active();
  if (!t) return;
  e.preventDefault();
  gestureBase = t.get();
}
function onGestureChange(e: Event) {
  const t = active();
  const g = e as Event & { scale?: number; clientX?: number; clientY?: number };
  if (!t || !gestureBase || !g.scale) return;
  e.preventDefault();
  apply(t, gestureBase * g.scale, g.clientX != null ? { x: g.clientX, y: g.clientY ?? 0 } : undefined);
}

/**
 * Pinch reported by the native side (Linux: a GTK gesture on the web view, see pinch.rs).
 * `scale` is relative to the start of the gesture; x/y are window coordinates.
 */
let nativeBase = 0;
export function nativePinch(p: { phase: 'begin' | 'change' | 'end'; scale: number; x: number; y: number }): void {
  const t = active();
  if (p.phase === 'end' || !t) {
    nativeBase = 0;
    return;
  }
  if (p.phase === 'begin' || !nativeBase) nativeBase = t.get();
  if (p.phase === 'change' && p.scale > 0) apply(t, nativeBase * p.scale, { x: p.x, y: p.y });
}

let installed = false;
export function installZoomInput() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('wheel', onWheel, { passive: false, capture: true });
  window.addEventListener('keydown', onKey, { capture: true });
  window.addEventListener('gesturestart', onGestureStart as EventListener, { passive: false });
  window.addEventListener('gesturechange', onGestureChange as EventListener, { passive: false });
  window.addEventListener('gestureend', () => (gestureBase = 0));
}
