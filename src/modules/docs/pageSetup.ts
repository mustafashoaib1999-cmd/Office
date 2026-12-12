import { create } from 'zustand';

/** All lengths are in twips (1/1440 inch), the unit DOCX uses. 15 twips = 1 CSS px at 96 dpi. */
export interface PageSetup {
  width: number;
  height: number;
  orientation: 'portrait' | 'landscape';
  margins: { top: number; right: number; bottom: number; left: number };
  /** Plain-text header/footer repeated on every page; `{page}` and `{pages}` are fields. */
  header?: HeaderFooter;
  footer?: HeaderFooter;
  /** Newspaper columns (2 or 3); absent means one. */
  columns?: number;
}

export interface HeaderFooter {
  text: string;
  align: 'left' | 'center' | 'right';
}

export const PAPER = {
  Letter: { width: 12240, height: 15840, label: 'Letter (8.5″ × 11″)' },
  A4: { width: 11906, height: 16838, label: 'A4 (210 × 297 mm)' },
  Legal: { width: 12240, height: 20160, label: 'Legal (8.5″ × 14″)' },
  A5: { width: 8391, height: 11906, label: 'A5 (148 × 210 mm)' },
  Executive: { width: 10440, height: 15120, label: 'Executive (7.25″ × 10.5″)' },
} as const;
export type PaperName = keyof typeof PAPER;

export const MARGINS = {
  Normal: { top: 1440, right: 1440, bottom: 1440, left: 1440, label: 'Normal (1″)' },
  Narrow: { top: 720, right: 720, bottom: 720, left: 720, label: 'Narrow (0.5″)' },
  Moderate: { top: 1440, right: 1080, bottom: 1440, left: 1080, label: 'Moderate (1″ / 0.75″)' },
  Wide: { top: 1440, right: 2880, bottom: 1440, left: 2880, label: 'Wide (1″ / 2″)' },
} as const;
export type MarginName = keyof typeof MARGINS;

export const DEFAULT_PAGE: PageSetup = {
  width: PAPER.Letter.width,
  height: PAPER.Letter.height,
  orientation: 'portrait',
  margins: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
};

export const twipsToPx = (t: number) => t / 15;

/** Identify a paper preset regardless of orientation. */
export function paperName(p: PageSetup): PaperName | null {
  const [a, b] = [Math.min(p.width, p.height), Math.max(p.width, p.height)];
  for (const [name, s] of Object.entries(PAPER)) if (Math.abs(s.width - a) < 30 && Math.abs(s.height - b) < 30) return name as PaperName;
  return null;
}

export function marginName(p: PageSetup): MarginName | null {
  for (const [name, m] of Object.entries(MARGINS)) {
    const pm = p.margins;
    if (pm.top === m.top && pm.bottom === m.bottom && pm.left === m.left && pm.right === m.right) return name as MarginName;
  }
  return null;
}

export function withPaper(p: PageSetup, name: PaperName): PageSetup {
  const s = PAPER[name];
  return p.orientation === 'landscape' ? { ...p, width: s.height, height: s.width } : { ...p, width: s.width, height: s.height };
}

export function withOrientation(p: PageSetup, o: 'portrait' | 'landscape'): PageSetup {
  if (p.orientation === o) return p;
  return { ...p, orientation: o, width: p.height, height: p.width };
}

export function withMargins(p: PageSetup, name: MarginName): PageSetup {
  const { label: _l, ...m } = MARGINS[name];
  return { ...p, margins: m };
}

/** Page setup per Docs session. */
export const usePageSetup = create<{ pages: Record<string, PageSetup> }>(() => ({ pages: {} }));

export function getPage(id: string): PageSetup {
  return usePageSetup.getState().pages[id] ?? DEFAULT_PAGE;
}
export function setPage(id: string, p: PageSetup): void {
  usePageSetup.setState((s) => ({ pages: { ...s.pages, [id]: p } }));
}
export function clearPage(id: string): void {
  usePageSetup.setState((s) => {
    const pages = { ...s.pages };
    delete pages[id];
    return { pages };
  });
}
