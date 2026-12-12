import { Home, FileText, Sheet, FileType2, Cloud, Settings as Cog, type LucideIcon } from 'lucide-react';
import { useWorkspace, type ModuleId } from '../state/workspace';
import { useUi } from '../state/ui';
import { formatShortcut } from '../core/shortcuts';

const ITEMS: { id: ModuleId; label: string; icon: LucideIcon; color: string; key?: string }[] = [
  { id: 'home', label: 'Home', icon: Home, color: 'var(--accent)', key: 'Ctrl+Shift+H' },
  { id: 'docs', label: 'Docs', icon: FileText, color: 'var(--docs)', key: 'Ctrl+Alt+1' },
  { id: 'grid', label: 'Grid', icon: Sheet, color: 'var(--grid)', key: 'Ctrl+Alt+2' },
  { id: 'reader', label: 'Reader', icon: FileType2, color: 'var(--reader)', key: 'Ctrl+Alt+3' },
  { id: 'drive', label: 'Drive', icon: Cloud, color: 'var(--accent)' },
];

export function ModuleRail() {
  const module = useWorkspace((s) => s.module);
  const docs = useWorkspace((s) => s.docs);
  const go = (m: ModuleId) => {
    useUi.getState().setBackstage(false);
    useWorkspace.getState().setModule(m);
  };
  const button = (it: (typeof ITEMS)[number]) => {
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
        <it.icon size={21} strokeWidth={1.6} />
        <span className="rail-label">{it.label}</span>
        {count > 0 && <span className="rail-badge">{count}</span>}
      </button>
    );
  };
  return (
    <nav className="rail" aria-label="Modules">
      <div className="rail-logo" title="Tessera Office">
        <img src="/logo.svg" alt="Tessera Office" width={30} height={30} />
      </div>
      {ITEMS.map(button)}
      <div className="flex-1" />
      {button({ id: 'settings', label: 'Settings', icon: Cog, color: 'var(--accent)', key: 'Ctrl+,' })}
    </nav>
  );
}
