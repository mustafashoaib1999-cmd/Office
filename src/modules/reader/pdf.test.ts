import { describe, expect, it } from 'vitest';
import { buildPageText, findInPages, fitZoom, matchPieces } from './pdf';
import { pageAt, stepZoom } from './session';

const page = (...lines: string[][]) =>
  buildPageText(lines.flatMap((items) => items.map((str, i) => ({ str, hasEOL: i === items.length - 1 }))));

describe('PDF search', () => {
  const pages = [page(['The budget for the ', 'coffee machine'], ['was approved.']), page(['Coffee break', ' at noon'])];

  it('finds text across pages, case-insensitively by default', () => {
    const m = findInPages(pages, 'coffee');
    expect(m.map((x) => x.page)).toEqual([0, 1]);
    expect(findInPages(pages, 'coffee', { matchCase: true }).map((x) => x.page)).toEqual([0]);
  });

  it('matches phrases that span text items and line ends', () => {
    expect(findInPages(pages, 'the coffee')).toHaveLength(1);
    expect(findInPages(pages, 'machine was')).toHaveLength(1);
  });

  it('honours whole words and treats the query literally', () => {
    expect(findInPages([page(['cat category (cat)'])], 'cat', { wholeWord: true })).toHaveLength(2);
    expect(findInPages([page(['a+b (x) [y]'])], '(x)')).toHaveLength(1);
    expect(findInPages(pages, '   ')).toEqual([]);
  });

  it('splits a match into per-item pieces for highlighting', () => {
    const p = pages[0];
    const [m] = findInPages([p], 'the coffee');
    expect(matchPieces(p, m)).toEqual([
      [0, 15, 19],
      [1, 0, 6],
    ]);
  });
});

describe('PDF layout helpers', () => {
  it('fits width or whole page', () => {
    expect(fitZoom('width', 832, 600, 800, 1000)).toBeCloseTo(1);
    expect(fitZoom('page', 832, 532, 800, 1000)).toBeCloseTo(0.5);
  });
  it('finds the page at a scroll offset', () => {
    const tops = [20, 1034, 2048];
    expect(pageAt(tops, 0)).toBe(0);
    expect(pageAt(tops, 1500)).toBe(1);
    expect(pageAt(tops, 99999)).toBe(2);
  });
  it('steps through zoom levels', () => {
    expect(stepZoom(1, 1)).toBe(1.1);
    expect(stepZoom(1, -1)).toBe(0.9);
    expect(stepZoom(1.03, -1)).toBe(1);
    expect(stepZoom(5, 1)).toBe(5);
  });
});
