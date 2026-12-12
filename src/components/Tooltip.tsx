import { useEffect, useRef, useState, type ReactElement, cloneElement } from 'react';
import { createPortal } from 'react-dom';
import { formatShortcut } from '../core/shortcuts';

export interface TipContent {
  title: string;
  shortcut?: string;
  description?: string | null;
}

/** Rich Office-style tooltip: title, shortcut and description after a short delay. */
export function Tooltip({ tip, children }: { tip: TipContent; children: ReactElement<Record<string, unknown>> }) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const show = (e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    timer.current && clearTimeout(timer.current);
    timer.current = setTimeout(() => setPos({ x: r.left, y: r.bottom + 6 }), 550);
  };
  const hide = () => {
    timer.current && clearTimeout(timer.current);
    setPos(null);
  };

  const child = cloneElement(children, {
    onMouseEnter: show,
    onMouseLeave: hide,
    onMouseDown: (e: React.MouseEvent) => {
      hide();
      (children.props.onMouseDown as ((e: React.MouseEvent) => void) | undefined)?.(e);
    },
    'aria-label': tip.title,
  });

  return (
    <>
      {child}
      {pos &&
        createPortal(
          <div
            className="tooltip anim-fade"
            role="tooltip"
            style={{ left: Math.min(pos.x, window.innerWidth - 280), top: pos.y }}
          >
            <div className="tooltip-title">
              {tip.title}
              {tip.shortcut && <span className="tooltip-key">({formatShortcut(tip.shortcut)})</span>}
            </div>
            {tip.description && <div className="tooltip-desc">{tip.description}</div>}
          </div>,
          document.body,
        )}
    </>
  );
}
