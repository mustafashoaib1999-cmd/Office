import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronUp, Pin, type LucideIcon } from 'lucide-react';
import { useCommands, getCommand, isEnabled, disabledReason, runCommand, type Command } from '../services/commands';
import { useTick } from '../state/tick';
import { useSettings } from '../state/settings';
import { useUi } from '../state/ui';
import { Tooltip } from './Tooltip';
import { DropdownMenu, openContextMenu, type MenuItem } from './Menu';
import type { Anchor } from './Popover';

export type RibbonItem =
  | { type: 'command'; id: string; size?: 'large' | 'small'; label?: boolean }
  | { type: 'row'; items: RibbonItem[] }
  | { type: 'stack'; items: RibbonItem[] }
  | {
      type: 'select';
      id: string;
      title: string;
      width: number;
      options: () => { label: string; value: string; style?: React.CSSProperties }[];
      value: () => string;
      onChange: (v: string) => void;
      editable?: boolean;
      disabled?: () => boolean;
    }
  | {
      type: 'split';
      id: string; // command run by the main half
      icon: LucideIcon;
      size?: 'large' | 'small';
      menu: () => MenuItem[];
      swatch?: () => string | null;
    }
  | { type: 'menu'; label: string; icon: LucideIcon; size?: 'large' | 'small'; items: () => MenuItem[]; title?: string; disabled?: () => boolean; showLabel?: boolean }
  | { type: 'custom'; render: () => ReactNode };

export interface RibbonGroup {
  label: string;
  items: RibbonItem[];
}

export interface RibbonTab {
  id: string;
  label: string;
  groups: RibbonGroup[];
  /** Contextual tab (e.g. Table tools): shown only while this returns true. */
  contextual?: () => boolean;
}

function qatContext(e: React.MouseEvent, id: string) {
  const s = useSettings.getState();
  const on = s.quickAccess.includes(id);
  openContextMenu(e, [
    {
      label: on ? 'Remove from Quick Access Toolbar' : 'Add to Quick Access Toolbar',
      icon: Pin,
      onSelect: () => void s.set('quickAccess', on ? s.quickAccess.filter((x) => x !== id) : [...s.quickAccess, id]),
    },
  ]);
}

export function CommandButton({ cmd, size = 'small', showLabel }: { cmd: Command; size?: 'large' | 'small'; showLabel?: boolean }) {
  const Icon = cmd.icon;
  const enabled = isEnabled(cmd);
  const active = enabled && cmd.active?.();
  const label = showLabel ?? size === 'large';
  return (
    <Tooltip tip={{ title: cmd.label, shortcut: cmd.shortcut, description: disabledReason(cmd) ?? cmd.description }}>
      <button
        className={`rb-btn rb-${size}${active ? ' active' : ''}${cmd.plannedPhase ? ' planned' : ''}`}
        disabled={!enabled}
        aria-pressed={cmd.active ? !!active : undefined}
        onMouseDown={(e) => e.preventDefault() /* keep editor focus */}
        onClick={() => void runCommand(cmd.id)}
        onContextMenu={(e) => qatContext(e, cmd.id)}
        data-command={cmd.id}
      >
        {Icon && <Icon size={size === 'large' ? 26 : 16} strokeWidth={size === 'large' ? 1.5 : 1.75} />}
        {label && <span className="rb-label">{cmd.label}</span>}
      </button>
    </Tooltip>
  );
}

function Item({ item }: { item: RibbonItem }) {
  const [menu, setMenu] = useState<Anchor | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const openMenuAt = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setMenu({ x: r.left, y: r.top, h: r.height });
  };

  switch (item.type) {
    case 'command': {
      const cmd = getCommand(item.id);
      return cmd ? <CommandButton cmd={cmd} size={item.size} showLabel={item.label} /> : null;
    }
    case 'row':
      return (
        <div className="rb-row">
          {item.items.map((it, i) => (
            <Item key={i} item={it} />
          ))}
        </div>
      );
    case 'stack':
      return (
        <div className="rb-stack">
          {item.items.map((it, i) => (
            <Item key={i} item={it} />
          ))}
        </div>
      );
    case 'select': {
      const disabled = item.disabled?.() ?? false;
      const value = item.value();
      const opts = item.options();
      const listId = `dl-${item.id}`;
      if (item.editable) {
        return (
          <Tooltip tip={{ title: item.title }}>
            <span className="rb-select-wrap" style={{ width: item.width }}>
              <input
                key={value}
                className="rb-select"
                list={listId}
                defaultValue={value}
                disabled={disabled}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    item.onChange((e.target as HTMLInputElement).value);
                  }
                }}
                onChange={(e) => {
                  // Picking from the datalist fires change with an exact option value.
                  if (opts.some((o) => o.value === e.target.value)) item.onChange(e.target.value);
                }}
                onBlur={(e) => e.target.value !== value && item.onChange(e.target.value)}
              />
              <datalist id={listId}>
                {opts.map((o) => (
                  <option key={o.value} value={o.value} />
                ))}
              </datalist>
            </span>
          </Tooltip>
        );
      }
      return (
        <Tooltip tip={{ title: item.title }}>
          <select
            className="rb-select"
            style={{ width: item.width }}
            value={value}
            disabled={disabled}
            onChange={(e) => item.onChange(e.target.value)}
          >
            {!opts.some((o) => o.value === value) && <option value={value}>{value}</option>}
            {opts.map((o) => (
              <option key={o.value} value={o.value} style={o.style}>
                {o.label}
              </option>
            ))}
          </select>
        </Tooltip>
      );
    }
    case 'split': {
      const cmd = getCommand(item.id);
      if (!cmd) return null;
      const enabled = isEnabled(cmd);
      const sw = item.swatch?.();
      const large = item.size === 'large';
      return (
        <div className={`rb-split rb-${item.size ?? 'small'}${large ? ' rb-split-large' : ''}`} ref={ref}>
          <Tooltip tip={{ title: cmd.label, shortcut: cmd.shortcut, description: disabledReason(cmd) ?? cmd.description }}>
            <button
              className={`rb-btn ${large ? 'rb-large' : 'rb-small'} rb-split-main`}
              disabled={!enabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void runCommand(cmd.id)}
              onContextMenu={(e) => qatContext(e, cmd.id)}
              data-command={cmd.id}
            >
              <span className="rb-swatch-icon">
                <item.icon size={large ? 26 : 16} strokeWidth={large ? 1.5 : 1.75} />
                {sw !== undefined && <span className="rb-swatch" style={{ background: sw ?? 'transparent' }} />}
              </span>
              {large && <span className="rb-label">{cmd.label}</span>}
            </button>
          </Tooltip>
          <button
            className="rb-btn rb-small rb-split-arrow"
            disabled={!enabled}
            aria-label={`${cmd.label} options`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => ref.current && openMenuAt(ref.current)}
          >
            <ChevronDown size={12} />
          </button>
          {menu && <DropdownMenu anchor={menu} items={item.menu()} onClose={() => setMenu(null)} />}
        </div>
      );
    }
    case 'menu': {
      const disabled = item.disabled?.() ?? false;
      return (
        <>
          <Tooltip tip={{ title: item.title ?? item.label }}>
            <button
              className={`rb-btn rb-${item.size ?? 'small'} rb-menu-btn`}
              disabled={disabled}
              aria-label={item.label}
              aria-haspopup="menu"
              data-menu={item.label}
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => openMenuAt(e.currentTarget)}
            >
              <item.icon size={item.size === 'large' ? 26 : 16} strokeWidth={item.size === 'large' ? 1.5 : 1.75} />
              {item.size === 'large' || item.showLabel ? (
                <span className="rb-label">
                  {item.label} <ChevronDown size={10} />
                </span>
              ) : (
                <ChevronDown size={10} />
              )}
            </button>
          </Tooltip>
          {menu && <DropdownMenu anchor={menu} items={item.items()} onClose={() => setMenu(null)} />}
        </>
      );
    }
    case 'custom':
      return <>{item.render()}</>;
  }
}

export function Ribbon({ tabs: allTabs, accent }: { tabs: RibbonTab[]; accent?: string }) {
  const [tabId, setTabId] = useState(allTabs[0]?.id);
  useTick((s) => s.n); // re-render on editor state changes
  useCommands((s) => s.version);
  const collapsed = useSettings((s) => s.ribbonCollapsed);
  const setSetting = useSettings((s) => s.set);
  const [peek, setPeek] = useState(false);
  const tabs = allTabs.filter((t) => !t.contextual || t.contextual());
  const tab = tabs.find((t) => t.id === tabId) ?? tabs[0];
  const showBody = !collapsed || peek;

  return (
    <div className={`ribbon${collapsed ? ' collapsed' : ''}`} style={accent ? ({ '--module': accent } as React.CSSProperties) : undefined}>
      <div className="ribbon-tabs" role="tablist">
        <button className="ribbon-tab file-tab" onClick={() => useUi.getState().setBackstage(true)}>
          File
        </button>
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={t.id === tab.id}
            className={`ribbon-tab${t.id === tab.id ? ' selected' : ''}${t.contextual ? ' contextual' : ''}`}
            onClick={() => {
              setTabId(t.id);
              if (collapsed) setPeek(!(peek && t.id === tab.id));
            }}
            onDoubleClick={() => {
              void setSetting('ribbonCollapsed', !collapsed);
              setPeek(false);
            }}
          >
            {t.label}
          </button>
        ))}
        <div className="flex-1" />
        <button
          className="icon-btn ribbon-collapse"
          title={collapsed ? 'Pin the ribbon (Ctrl+F1)' : 'Collapse the ribbon (Ctrl+F1)'}
          onClick={() => {
            void setSetting('ribbonCollapsed', !collapsed);
            setPeek(false);
          }}
        >
          {collapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
        </button>
      </div>
      {showBody && (
        <RibbonBody key={tab.id} tab={tab} peek={peek} onPeekClose={() => peek && setPeek(false)} />
      )}
    </div>
  );
}

/** Natural (expanded) and collapsed widths of ribbon groups, cached per tab and group. */
const widthCache = new Map<string, { full: number; small: number }>();
const COLLAPSED_GUESS = 72;

/**
 * Ribbon body that adapts to the window width like a desktop office suite: when the groups don't fit,
 * the rightmost groups fold into a single dropdown button each, which opens the whole group in a panel.
 */
function RibbonBody({ tab, peek, onPeekClose }: { tab: RibbonTab; peek: boolean; onPeekClose: () => void }) {
  const body = useRef<HTMLDivElement>(null);
  const [folded, setFolded] = useState(0); // number of groups folded, counted from the right
  const [open, setOpen] = useState<{ gi: number; anchor: Anchor } | null>(null);
  const n = tab.groups.length;

  const measure = useCallback(() => {
    const el = body.current;
    if (!el) return;
    // Record the widths of whatever is rendered right now.
    el.querySelectorAll<HTMLElement>(':scope > [data-group]').forEach((g) => {
      const key = `${tab.id}:${g.dataset.group}`;
      const w = g.getBoundingClientRect().width;
      const c = widthCache.get(key) ?? { full: 0, small: COLLAPSED_GUESS };
      if (g.dataset.folded === '1') c.small = w;
      else c.full = w;
      widthCache.set(key, c);
    });
    const cs = getComputedStyle(el);
    const avail = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 2;
    const widths = tab.groups.map((g) => widthCache.get(`${tab.id}:${g.label}`) ?? { full: 0, small: COLLAPSED_GUESS });
    // Unknown full widths: unfold everything once so they can be measured.
    if (widths.some((w) => !w.full)) {
      setFolded(0);
      return;
    }
    let k = 0;
    let total = widths.reduce((a, w) => a + w.full, 0);
    while (total > avail && k < n) {
      const w = widths[n - 1 - k];
      total += w.small - w.full;
      k++;
    }
    setFolded((f) => (f === k ? f : k));
  }, [tab, n]);

  useLayoutEffect(measure);
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure]);

  return (
    <div className={`ribbon-body${peek ? ' peek' : ''}`} ref={body} onClick={onPeekClose}>
      {tab.groups.map((g, gi) => {
        const isFolded = gi >= n - folded;
        if (isFolded) {
          const first = firstIcon(g.items);
          return (
            <div className="rb-group rb-folded" key={g.label} data-group={g.label} data-folded="1" style={{ '--i': gi } as React.CSSProperties}>
              <button
                className={`rb-btn rb-large rb-fold-btn${open?.gi === gi ? ' active' : ''}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation();
                  const r = e.currentTarget.getBoundingClientRect();
                  setOpen(open?.gi === gi ? null : { gi, anchor: { x: r.left, y: r.top, h: r.height } });
                }}
                aria-haspopup="true"
                aria-expanded={open?.gi === gi}
                title={g.label}
              >
                {first ? first : <ChevronDown size={26} strokeWidth={1.5} />}
                <span className="rb-label">
                  {g.label} <ChevronDown size={10} />
                </span>
              </button>
            </div>
          );
        }
        return (
          <div className="rb-group" key={g.label} data-group={g.label} style={{ '--i': gi } as React.CSSProperties}>
            <div className="rb-group-items">
              {g.items.map((it, i) => (
                <Item key={i} item={it} />
              ))}
            </div>
            <div className="rb-group-label">{g.label}</div>
          </div>
        );
      })}
      {open && tab.groups[open.gi] && (
        <FoldPanel anchor={open.anchor} group={tab.groups[open.gi]} onClose={() => setOpen(null)} />
      )}
    </div>
  );
}

/** The icon of the first command in a group, shown on its folded button. */
function firstIcon(items: RibbonItem[]): ReactNode {
  for (const it of items) {
    if (it.type === 'command') {
      const c = getCommand(it.id);
      if (c?.icon) return <c.icon size={26} strokeWidth={1.5} />;
    } else if (it.type === 'split' || it.type === 'menu') {
      return <it.icon size={26} strokeWidth={1.5} />;
    } else if (it.type === 'row' || it.type === 'stack') {
      const r = firstIcon(it.items);
      if (r) return r;
    }
  }
  return null;
}

/** Dropdown panel showing a folded group in full. Clicks inside its own menus don't close it. */
function FoldPanel({ anchor, group, onClose }: { anchor: Anchor; group: RibbonGroup; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: anchor.x, top: anchor.y + (anchor.h ?? 0) + 2 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    let left = anchor.x;
    if (left + r.width > window.innerWidth - 8) left = Math.max(8, window.innerWidth - r.width - 8);
    setPos({ left, top: anchor.y + (anchor.h ?? 0) + 2 });
  }, [anchor.x, anchor.y, anchor.h]);
  useEffect(() => {
    const down = (e: MouseEvent) => {
      const t = e.target as Element;
      if (ref.current?.contains(t) || t.closest?.('.popover, .tooltip')) return;
      onClose();
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const t = setTimeout(() => document.addEventListener('mousedown', down), 0);
    document.addEventListener('keydown', key);
    window.addEventListener('resize', onClose);
    return () => {
      clearTimeout(t);
      document.removeEventListener('mousedown', down);
      document.removeEventListener('keydown', key);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);
  return createPortal(
    <div ref={ref} className="rb-fold-panel anim-pop" style={{ left: pos.left, top: pos.top }} onClick={(e) => e.stopPropagation()}>
      <div className="rb-group">
        <div className="rb-group-items">
          {group.items.map((it, i) => (
            <Item key={i} item={it} />
          ))}
        </div>
        <div className="rb-group-label">{group.label}</div>
      </div>
    </div>,
    document.body,
  );
}
