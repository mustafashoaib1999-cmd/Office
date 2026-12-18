import { create } from 'zustand';

interface DocsView {
  /** Zoom the user chose, in percent. */
  zoom: number;
  /** While on, the page shrinks to fit a narrow window (never grows past `zoom`). */
  autoFit: boolean;
  /** Largest zoom at which the page fits the window width. */
  fitWidth: number;
  fontColor: string;
  highlight: string;
  cellShading: string;
  spellcheck: boolean;
  readMode: boolean;
  ruler: boolean;
  find: null | 'find' | 'replace';
  paraShading: string;
  painter: null | { marks: { type: string; attrs: Record<string, unknown> }[]; para: Record<string, unknown> };
  set(p: Partial<Omit<DocsView, 'set' | 'zoomBy' | 'zoomTo'>>): void;
  zoomBy(d: number): void;
  zoomTo(z: number): void;
}

export const useDocsView = create<DocsView>((set, get) => ({
  zoom: 100,
  autoFit: true,
  fitWidth: 999,
  fontColor: '#C00000',
  highlight: '#FFF176',
  cellShading: '#DDEBF7',
  spellcheck: true,
  readMode: false,
  ruler: true,
  find: null,
  paraShading: '#F2F2F2',
  painter: null,
  set: (p) => set(p),
  zoomBy: (d) => get().zoomTo(shownZoom(get()) + d),
  zoomTo: (z) => set({ zoom: Math.min(500, Math.max(10, Math.round(z * 10) / 10)), autoFit: false }),
}));

/** The zoom actually shown: the chosen zoom, shrunk to fit the window while auto-fit is on. */
export function shownZoom(s: Pick<DocsView, 'zoom' | 'autoFit' | 'fitWidth'>): number {
  return s.autoFit ? Math.min(s.zoom, s.fitWidth) : s.zoom;
}
