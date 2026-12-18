import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export interface Anchor {
  x: number;
  y: number;
  /** Height of the anchor element; the popover flips above it when there is no room below. */
  h?: number;
}

/** Floating layer positioned at an anchor, closed by outside click or Escape. */
export function Popover({
  anchor,
  onClose,
  children,
  className = '',
  role = 'menu',
}: {
  anchor: Anchor;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  role?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: anchor.x, top: anchor.y + (anchor.h ?? 0), above: false });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    let left = anchor.x;
    let top = anchor.y + (anchor.h ?? 0) + 2;
    if (left + r.width > window.innerWidth - 8) left = Math.max(8, window.innerWidth - r.width - 8);
    let above = false;
    if (top + r.height > window.innerHeight - 8) {
      top = Math.max(8, anchor.y - r.height - 2);
      above = true;
    }
    setPos({ left, top, above });
  }, [anchor.x, anchor.y, anchor.h]);

  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    const blur = () => onClose();
    // Defer so the click that opened the popover doesn't close it.
    const t = setTimeout(() => document.addEventListener('mousedown', down), 0);
    document.addEventListener('keydown', key, true);
    window.addEventListener('blur', blur);
    window.addEventListener('resize', blur);
    return () => {
      clearTimeout(t);
      document.removeEventListener('mousedown', down);
      document.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', blur);
      window.removeEventListener('resize', blur);
    };
  }, [onClose]);

  return createPortal(
    <div ref={ref} role={role} className={`popover anim-pop${pos.above ? ' above' : ''} ${className}`} style={{ left: pos.left, top: pos.top }}>
      {children}
    </div>,
    document.body,
  );
}
