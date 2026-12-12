import { DEFAULT_COL_W, DEFAULT_ROW_H, MAX_COLS, MAX_ROWS } from './model';

/**
 * Positions along one axis (rows or columns) with a default size, per-index overrides and hidden
 * indexes. Lookups are O(log n) in the number of overrides, so a million rows cost nothing.
 */
export class Axis {
  readonly max: number;
  private idx: number[] = []; // sorted indexes with a non-default size
  private size: number[] = []; // their size (0 when hidden)
  private prefix: number[] = []; // sum of (size - def) for overrides before idx[i]
  constructor(
    readonly def: number,
    overrides: Map<number, number>,
    hidden: Iterable<number>,
    max: number,
  ) {
    this.max = max;
    const all = new Map(overrides);
    for (const h of hidden) all.set(h, 0);
    this.idx = [...all.keys()].filter((i) => i >= 0 && i < max).sort((a, b) => a - b);
    let acc = 0;
    for (const i of this.idx) {
      this.prefix.push(acc);
      const s = all.get(i)!;
      this.size.push(s);
      acc += s - def;
    }
    this.prefix.push(acc);
  }
  /** Number of overrides strictly before index i. */
  private before(i: number): number {
    let lo = 0;
    let hi = this.idx.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (this.idx[m] < i) lo = m + 1;
      else hi = m;
    }
    return lo;
  }
  /** Start position of index i (unscaled px). */
  pos(i: number): number {
    return i * this.def + this.prefix[this.before(i)];
  }
  sizeOf(i: number): number {
    const k = this.before(i);
    return this.idx[k] === i ? this.size[k] : this.def;
  }
  hidden(i: number): boolean {
    return this.sizeOf(i) === 0;
  }
  /** Index at position p (unscaled px); hidden indexes are skipped. */
  at(p: number): number {
    if (p <= 0) return this.next(0);
    let lo = 0;
    let hi = this.max - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (this.pos(m) <= p) lo = m;
      else hi = m - 1;
    }
    return this.sizeOf(lo) ? lo : this.next(lo);
  }
  /** First visible index ≥ i (or the last index). */
  next(i: number): number {
    while (i < this.max - 1 && this.sizeOf(i) === 0) i++;
    return i;
  }
  /** Last visible index ≤ i (or 0). */
  prev(i: number): number {
    while (i > 0 && this.sizeOf(i) === 0) i--;
    return i;
  }
  /** Step n visible indexes from i (negative = backwards), clamped. */
  step(i: number, n: number): number {
    const d = Math.sign(n);
    let left = Math.abs(n);
    let j = i;
    while (left > 0) {
      const k = j + d;
      if (k < 0 || k >= this.max) break;
      j = k;
      if (this.sizeOf(j)) left--;
    }
    return this.sizeOf(j) ? j : i;
  }
}

export const colAxis = (widths: Map<number, number>, hidden: Iterable<number>) => new Axis(DEFAULT_COL_W, widths, hidden, MAX_COLS);
export const rowAxis = (heights: Map<number, number>, hidden: Iterable<number>) => new Axis(DEFAULT_ROW_H, heights, hidden, MAX_ROWS);
