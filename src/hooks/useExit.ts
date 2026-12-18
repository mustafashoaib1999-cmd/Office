import { useEffect, useState } from 'react';
import { reducedMotion } from '../services/motion';

/**
 * Keeps a panel mounted for a short exit animation after `open` turns false.
 * Returns whether to render it and whether it is on its way out (add a `leaving` class).
 */
export function useExit(open: boolean, ms = 160): { mounted: boolean; leaving: boolean } {
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    if (!mounted) return;
    if (reducedMotion()) {
      setMounted(false);
      return;
    }
    const t = setTimeout(() => setMounted(false), ms);
    return () => clearTimeout(t);
  }, [open, mounted, ms]);
  return { mounted: open || mounted, leaving: !open && mounted };
}
