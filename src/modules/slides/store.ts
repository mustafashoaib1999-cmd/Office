import { create } from 'zustand';
import { produce, enableMapSet, setAutoFreeze } from 'immer';
import type { Elem, Media, Pres, Slide } from './model';
import { findElem } from './model';
import type { Package } from './pptx/read';
import { useWorkspace } from '../../state/workspace';

enableMapSet();
// Models are replaced, never mutated in place; freezing every edit would cost time on big decks.
setAutoFreeze(false);

export interface SlidesDoc {
  id: string;
  pres: Pres;
  media: Map<string, Media>;
  pkg: Package;
  past: Pres[];
  future: Pres[];
  lastKey?: string;
  lastAt?: number;
  /** Current slide index. */
  cur: number;
  /** Selected slides in the thumbnail panel (always includes cur). */
  slideSel: number[];
  /** Selected element ids on the current slide. */
  sel: string[];
  /** Element whose text is being edited; for tables "id:r:c". */
  editing: string | null;
  cropping: string | null;
}

export interface Clip {
  elems: Elem[];
  slides?: Slide[];
  /** Media the copied items need (by key), for pasting into another presentation. */
  media: Map<string, Media>;
}

interface SlidesState {
  docs: Record<string, SlidesDoc>;
  /** View settings shared by all presentations. */
  zoom: number | 'fit';
  thumbs: boolean;
  panel: boolean;
  panelTab: 'format' | 'animations';
  /** Shape to draw on the next drag/click on the canvas. */
  tool: string | null;
  clip: Clip | null;
  show: { id: string; from: number } | null;
  /** Animation/transition preview on the canvas. */
  preview: { id: string; slide: number; kind: 'transition' | 'animations'; t: number } | null;
  infoHidden: Record<string, boolean>;
  set: (p: Partial<Omit<SlidesState, 'set'>>) => void;
}

export const useSlides = create<SlidesState>((set) => ({
  docs: {},
  zoom: 'fit',
  thumbs: true,
  panel: true,
  panelTab: 'format',
  tool: null,
  clip: null,
  show: null,
  preview: null,
  infoHidden: {},
  set: (p) => set(p),
}));

const HISTORY = 100;

export function getDoc(id: string | null | undefined): SlidesDoc | undefined {
  return id ? useSlides.getState().docs[id] : undefined;
}

export function activeId(): string | null {
  const w = useWorkspace.getState();
  return w.module === 'slides' ? (w.activeByKind.slides ?? null) : null;
}

export function active(): SlidesDoc | undefined {
  return getDoc(activeId());
}

export function patchDoc(id: string, p: Partial<SlidesDoc>) {
  useSlides.setState((s) => (s.docs[id] ? { docs: { ...s.docs, [id]: { ...s.docs[id], ...p } } } : s));
}

export function createDoc(id: string, pres: Pres, media: Map<string, Media>, pkg: Package) {
  useSlides.setState((s) => ({
    docs: { ...s.docs, [id]: { id, pres, media, pkg, past: [], future: [], cur: 0, slideSel: [0], sel: [], editing: null, cropping: null } },
  }));
}

export function disposeDoc(id: string) {
  const d = getDoc(id);
  if (!d) return;
  for (const m of d.media.values()) if (m.url) URL.revokeObjectURL(m.url);
  useSlides.setState((s) => {
    const docs = { ...s.docs };
    delete docs[id];
    return { docs, show: s.show?.id === id ? null : s.show };
  });
}

/**
 * Change the presentation. Edits with the same `key` within a second merge into one undo
 * step (typing, dragging, nudging with the arrow keys).
 */
export function edit(id: string, fn: (d: Pres) => void, key?: string, after?: Partial<SlidesDoc>) {
  const d = getDoc(id);
  if (!d) return;
  const next = produce(d.pres, fn);
  if (next === d.pres) {
    if (after) patchDoc(id, after);
    return;
  }
  const now = Date.now();
  const merge = !!key && key === d.lastKey && now - (d.lastAt ?? 0) < 1500;
  const past = merge ? d.past : [...d.past.slice(-HISTORY + 1), d.pres];
  patchDoc(id, { pres: next, past, future: [], lastKey: key, lastAt: now, ...fix(next, { ...d, ...after }) });
  useWorkspace.getState().markEdited(id);
}

/** Keep the current slide and selections valid for a presentation. */
function fix(p: Pres, d: Pick<SlidesDoc, 'cur' | 'sel' | 'slideSel' | 'editing' | 'cropping'>): Partial<SlidesDoc> {
  const cur = Math.max(0, Math.min(d.cur, p.slides.length - 1));
  const slide = p.slides[cur];
  const sel = slide ? d.sel.filter((x) => !!findElem(slide.elements, x)) : [];
  const ed = d.editing && slide && findElem(slide.elements, d.editing.split(':')[0]) ? d.editing : null;
  const slideSel = d.slideSel.filter((i) => i < p.slides.length);
  return { cur, sel, slideSel: slideSel.includes(cur) ? slideSel : [cur], editing: ed, cropping: d.cropping && sel.includes(d.cropping) ? d.cropping : null };
}

export function undo(id: string) {
  const d = getDoc(id);
  if (!d || !d.past.length) return false;
  const prev = d.past[d.past.length - 1];
  patchDoc(id, { pres: prev, past: d.past.slice(0, -1), future: [d.pres, ...d.future], lastKey: undefined, ...fix(prev, { ...d, editing: null }) });
  useWorkspace.getState().markEdited(id);
  return true;
}

export function redo(id: string) {
  const d = getDoc(id);
  if (!d || !d.future.length) return false;
  const next = d.future[0];
  patchDoc(id, { pres: next, past: [...d.past, d.pres], future: d.future.slice(1), lastKey: undefined, ...fix(next, { ...d, editing: null }) });
  useWorkspace.getState().markEdited(id);
  return true;
}

export function select(id: string, p: Partial<Pick<SlidesDoc, 'cur' | 'sel' | 'slideSel' | 'editing' | 'cropping'>>) {
  const d = getDoc(id);
  if (!d) return;
  const changingSlide = p.cur !== undefined && p.cur !== d.cur;
  patchDoc(id, {
    ...(changingSlide ? { sel: [], editing: null, cropping: null, slideSel: [p.cur!] } : {}),
    ...p,
    lastKey: undefined,
  });
}

export function addMedia(id: string, key: string, m: Media) {
  const d = getDoc(id);
  if (!d) return;
  d.media.set(key, m);
  patchDoc(id, { media: new Map(d.media) });
}

export function curSlide(d: SlidesDoc): Slide | undefined {
  return d.pres.slides[d.cur];
}

export function selected(d: SlidesDoc): Elem[] {
  const s = curSlide(d);
  if (!s) return [];
  return d.sel.map((x) => findElem(s.elements, x)).filter((e): e is Elem => !!e);
}
