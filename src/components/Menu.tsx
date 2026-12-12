import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { Check, type LucideIcon } from 'lucide-react';
import { Popover, type Anchor } from './Popover';
import { formatShortcut } from '../core/shortcuts';

export interface MenuItem {
  label?: string;
  icon?: LucideIcon;
  shortcut?: string;
  hint?: string;
  disabled?: boolean;
  danger?: boolean;
  checked?: boolean;
  separator?: boolean;
  onSelect?: () => void;
}

export function MenuList({ items, onClose }: { items: MenuItem[]; onClose: () => void }) {
  const [focus, setFocus] = useState(-1);
  const ref = useRef<HTMLDivElement>(null);
  const selectable = items.map((it, i) => (!it.separator && !it.disabled ? i : -1)).filter((i) => i >= 0);

  useEffect(() => {
    ref.current?.focus();
  }, []);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const cur = selectable.indexOf(focus);
      const next = e.key === 'ArrowDown' ? (cur + 1) % selectable.length : (cur - 1 + selectable.length) % selectable.length;
      setFocus(selectable[next] ?? -1);
    } else if (e.key === 'Enter' && focus >= 0) {
      e.preventDefault();
      items[focus].onSelect?.();
      onClose();
    }
  };

  return (
    <div className="menu" ref={ref} tabIndex={-1} onKeyDown={onKey}>
      {items.map((it, i) =>
        it.separator ? (
          <div key={i} className="menu-sep" role="separator" />
        ) : (
          <button
            key={i}
            role="menuitem"
            className={`menu-item${it.danger ? ' danger' : ''}${focus === i ? ' focused' : ''}`}
            disabled={it.disabled}
            title={it.hint}
            onMouseEnter={() => setFocus(i)}
            onClick={() => {
              it.onSelect?.();
              onClose();
            }}
          >
            <span className="menu-icon">{it.checked ? <Check size={15} /> : it.icon ? <it.icon size={15} /> : null}</span>
            <span className="menu-label">{it.label}</span>
            {it.shortcut && <span className="menu-shortcut">{formatShortcut(it.shortcut)}</span>}
          </button>
        ),
      )}
    </div>
  );
}

export function DropdownMenu({ anchor, items, onClose }: { anchor: Anchor; items: MenuItem[]; onClose: () => void }) {
  return (
    <Popover anchor={anchor} onClose={onClose}>
      <MenuList items={items} onClose={onClose} />
    </Popover>
  );
}

// ---- global context menu ----

interface CtxState {
  anchor: Anchor | null;
  items: MenuItem[];
}
const useCtx = create<CtxState>(() => ({ anchor: null, items: [] }));

export function openContextMenu(e: { clientX: number; clientY: number; preventDefault(): void }, items: MenuItem[]) {
  e.preventDefault();
  useCtx.setState({ anchor: { x: e.clientX, y: e.clientY }, items });
}

export function ContextMenuHost() {
  const { anchor, items } = useCtx();
  if (!anchor) return null;
  const close = () => useCtx.setState({ anchor: null, items: [] });
  return <DropdownMenu anchor={anchor} items={items} onClose={close} />;
}
