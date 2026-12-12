import { create } from 'zustand';

interface DocsView {
  zoom: number;
  fontColor: string;
  highlight: string;
  cellShading: string;
  spellcheck: boolean;
  readMode: boolean;
  ruler: boolean;
  find: null | 'find' | 'replace';
  paraShading: string;
  painter: null | { marks: { type: string; attrs: Record<string, unknown> }[]; para: Record<string, unknown> };
  set(p: Partial<Omit<DocsView, 'set' | 'zoomBy'>>): void;
  zoomBy(d: number): void;
}

export const useDocsView = create<DocsView>((set, get) => ({
  zoom: 100,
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
  zoomBy: (d) => set({ zoom: Math.min(300, Math.max(30, get().zoom + d)) }),
}));
