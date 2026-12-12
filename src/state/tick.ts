import { create } from 'zustand';

/** Bumped whenever editor selection/formatting changes so ribbon buttons re-evaluate state. */
export const useTick = create<{ n: number }>(() => ({ n: 0 }));
let pending = false;
export function bumpTick(): void {
  if (pending) return;
  pending = true;
  const schedule = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (f: () => void) => setTimeout(f, 0);
  schedule(() => {
    pending = false;
    useTick.setState((s) => ({ n: s.n + 1 }));
  });
}
