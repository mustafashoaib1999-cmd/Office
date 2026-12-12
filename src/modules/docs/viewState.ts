import { create } from 'zustand';

interface DocsView {
  zoom: number;
  fontColor: string;
  highlight: string;
  spellcheck: boolean;
  readMode: boolean;
  set(p: Partial<Omit<DocsView, 'set' | 'zoomBy'>>): void;
  zoomBy(d: number): void;
}

export const useDocsView = create<DocsView>((set, get) => ({
  zoom: 100,
  fontColor: '#C00000',
  highlight: '#FFF176',
  spellcheck: true,
  readMode: false,
  set: (p) => set(p),
  zoomBy: (d) => set({ zoom: Math.min(300, Math.max(30, get().zoom + d)) }),
}));
