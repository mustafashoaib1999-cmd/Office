import { Home, Settings as Cog, type LucideIcon } from 'lucide-react';
import { AppIcon } from '../components/AppIcon';
import type { DocKind } from '../core/fileTypes';
import { useWorkspace, type ModuleId } from '../state/workspace';
import { useUi } from '../state/ui';
import { formatShortcut } from '../core/shortcuts';

type Item = { id: ModuleId; label: string; icon?: LucideIcon; app?: DocKind; color: string; key?: string };

const ITEMS: Item[] = [
  { id: 'home', label: 'Home', icon: Home, color: 'var(--accent)', key: 'Ctrl+Shift+H' },
  { id: 'docs', label: 'Docs', app: 'docs', color: 'var(--docs)', key: 'Ctrl+Alt+1' },
  { id: 'grid', label: 'Sheets', app: 'grid', color: 'var(--grid)', key: 'Ctrl+Alt+2' },
  { id: 'slides', label: 'Slides', app: 'slides', color: 'var(--slides)', key: 'Ctrl+Alt+4' },
  { id: 'reader', label: 'PDF', app: 'reader', color: 'var(--reader)', key: 'Ctrl+Alt+3' },
];

export function ModuleRail() {
  const module = useWorkspace((s) => s.module);
  const docs = useWorkspace((s) => s.docs);
  const go = (m: ModuleId) => {
    useUi.getState().setBackstage(false);
    useWorkspace.getState().setModule(m);
  };
  const button = (it: Item) => {
    const count = docs.filter((d) => d.kind === it.id).length;
    return (
      <button
        key={it.id}
        className={`rail-btn${module === it.id ? ' selected' : ''}`}
        style={{ '--rail-color': it.color } as React.CSSProperties}
        onClick={() => go(it.id)}
        title={it.key ? `${it.label} (${formatShortcut(it.key)})` : it.label}
        aria-current={module === it.id ? 'page' : undefined}
      >
        <span className="rail-indicator" />
        {it.app ? (
          <span className="rail-app-icon">
            <AppIcon kind={it.app} size={22} />
          </span>
        ) : (
          it.icon && <it.icon size={21} strokeWidth={1.6} />
        )}
        <span className="rail-label">{it.label}</span>
        {count > 0 && <span className="rail-badge">{count}</span>}
      </button>
    );
  };
  return (
    <nav className="rail" aria-label="Modules">
      <div className="rail-logo" title="Qalam Office">
        <img src="/icons/suite.svg" alt="Qalam Office" width={32} height={32} />
      </div>
      {ITEMS.map(button)}
      <div className="flex-1" />
      {button({ id: 'settings', label: 'Settings', icon: Cog, color: 'var(--accent)', key: 'Ctrl+,' })}
    </nav>
  );
}
