import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { Check, ChevronRight, type LucideIcon } from 'lucide-react';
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
  /** Items shown below this one when it is opened (click, Enter or →). */
  submenu?: MenuItem[];
}

/** Items with an open submenu are followed by their children, indented. */
function flatten(items: MenuItem[], open: Set<number>): { it: MenuItem; depth: number; key: string; parent?: number }[] {
  const out: { it: MenuItem; depth: number; key: string; parent?: number }[] = [];
  items.forEach((it, i) => {
    out.push({ it, depth: 0, key: String(i) });
    if (it.submenu && open.has(i)) it.submenu.forEach((c, j) => out.push({ it: c, depth: 1, key: `${i}.${j}`, parent: i }));
  });
  return out;
}

export function MenuList({ items, onClose }: { items: MenuItem[]; onClose: () => void }) {
  const [focus, setFocus] = useState(-1);
  const [open, setOpen] = useState<Set<number>>(() => new Set());
  const ref = useRef<HTMLDivElement>(null);
  const rows = flatten(items, open);
  const selectable = rows.map((r, i) => (!r.it.separator && !r.it.disabled ? i : -1)).filter((i) => i >= 0);

  useEffect(() => {
    ref.current?.focus();
  }, []);

  const toggle = (i: number, on?: boolean) =>
    setOpen((o) => {
      const n = new Set(o);
      if (on ?? !n.has(i)) n.add(i);
      else n.delete(i);
      return n;
    });

  const activate = (r: (typeof rows)[number]) => {
    if (r.it.submenu) return toggle(Number(r.key));
    r.it.onSelect?.();
    onClose();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const cur = selectable.indexOf(focus);
      const next = e.key === 'ArrowDown' ? (cur + 1) % selectable.length : (cur - 1 + selectable.length) % selectable.length;
      setFocus(selectable[next] ?? -1);
    } else if (e.key === 'Enter' && focus >= 0) {
      e.preventDefault();
      activate(rows[focus]);
    } else if (e.key === 'ArrowRight' && focus >= 0 && rows[focus].it.submenu) {
      e.preventDefault();
      toggle(Number(rows[focus].key), true);
    } else if (e.key === 'ArrowLeft' && focus >= 0) {
      const r = rows[focus];
      const p = r.parent ?? (r.it.submenu ? Number(r.key) : undefined);
      if (p !== undefined) {
        e.preventDefault();
        toggle(p, false);
        setFocus(rows.findIndex((x) => x.key === String(p)));
      }
    }
  };

  return (
    <div className="menu" ref={ref} tabIndex={-1} onKeyDown={onKey} role="menu">
      {rows.map((r, i) =>
        r.it.separator ? (
          <div key={r.key} className="menu-sep" role="separator" />
        ) : (
          <button
            key={r.key}
            role="menuitem"
            aria-haspopup={r.it.submenu ? 'menu' : undefined}
            aria-expanded={r.it.submenu ? open.has(Number(r.key)) : undefined}
            className={`menu-item${r.it.danger ? ' danger' : ''}${focus === i ? ' focused' : ''}${r.depth ? ' sub' : ''}`}
            disabled={r.it.disabled}
            title={r.it.hint}
            onMouseEnter={() => setFocus(i)}
            onClick={() => activate(r)}
          >
            <span className="menu-icon">{r.it.checked ? <Check size={15} /> : r.it.icon ? <r.it.icon size={15} /> : null}</span>
            <span className="menu-label">{r.it.label}</span>
            {r.it.shortcut && <span className="menu-shortcut">{formatShortcut(r.it.shortcut)}</span>}
            {r.it.submenu && <ChevronRight size={14} className={`menu-chev${open.has(Number(r.key)) ? ' open' : ''}`} />}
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
