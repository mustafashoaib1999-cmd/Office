import { useMemo, useState } from 'react';
import {
  FolderOpen, Pin, PinOff, Search, MoreHorizontal, RotateCcw, Trash2, Copy, PenLine,
  ListX, LifeBuoy,
} from 'lucide-react';
import { AppIcon } from '../../components/AppIcon';
import { useWorkspace } from '../../state/workspace';
import { useSettings } from '../../state/settings';
import { openContextMenu, type MenuItem } from '../../components/Menu';
import {
  newDocument, openPath, openWithDialog, refreshRecents, renamePath, duplicatePath, trashPath, restoreSnapshot,
  discardSnapshot,
} from '../../services/documents';
import { platform, type RecentFile } from '../../platform';
import { dirname, formatBytes, shortenPath } from '../../core/path';
import { KIND_LABEL, type DocKind } from '../../core/fileTypes';
import { toast } from '../../state/ui';


export function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export function relativeTime(t: number): string {
  const diff = Date.now() - t;
  const min = Math.round(diff / 60000);
  if (min < 1) return 'Just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d === 1) return 'Yesterday';
  if (d < 7) return `${d} days ago`;
  return new Date(t).toLocaleDateString();
}

type Filter = 'all' | DocKind | 'pinned';

export function Home() {
  const recents = useWorkspace((s) => s.recents);
  const recovery = useWorkspace((s) => s.recovery);
  const userName = useSettings((s) => s.userName);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');

  const list = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return recents.filter(
      (r) =>
        (filter === 'all' || (filter === 'pinned' ? r.pinned : r.kind === filter)) &&
        (!ql || r.name.toLowerCase().includes(ql) || r.path.toLowerCase().includes(ql)),
    );
  }, [recents, filter, q]);

  const pin = async (r: RecentFile) => {
    await platform().recentPin(r.path, !r.pinned);
    await refreshRecents();
  };

  const menuFor = (r: RecentFile): MenuItem[] => [
    { label: 'Open', icon: FolderOpen, onSelect: () => void openPath(r.path) },
    { label: r.pinned ? 'Unpin' : 'Pin to top', icon: r.pinned ? PinOff : Pin, onSelect: () => void pin(r) },
    { separator: true },
    { label: 'Rename…', icon: PenLine, onSelect: () => void renamePath(r.path) },
    { label: 'Duplicate', icon: Copy, onSelect: () => void duplicatePath(r.path) },
    {
      label: 'Copy path',
      icon: Copy,
      onSelect: () => void navigator.clipboard?.writeText(r.path).then(() => toast('success', 'Path copied')),
    },
    { separator: true },
    {
      label: 'Remove from list',
      icon: ListX,
      onSelect: async () => {
        await platform().recentRemove(r.path);
        await refreshRecents();
      },
    },
    { label: 'Delete file…', icon: Trash2, danger: true, onSelect: () => void trashPath(r.path) },
  ];

  return (
    <div className="home anim-module">
      <div className="home-inner">
        <h1 className="home-greeting">
          {greeting()}
          {userName ? `, ${userName}` : ''}
        </h1>

        {recovery.length > 0 && (
          <section className="recovery-banner anim-drop" aria-label="Recovered documents">
            <LifeBuoy size={20} />
            <div className="flex-1">
              <strong>Qalam recovered {recovery.length === 1 ? 'a document' : `${recovery.length} documents`}</strong>
              <div className="muted">These had unsaved changes when the app last closed.</div>
              <div className="recovery-list">
                {recovery.map((r) => (
                  <div className="recovery-item" key={r.id}>
                    <span>
                      {r.name} <span className="muted">· {relativeTime(r.savedAt)}</span>
                    </span>
                    <button className="btn btn-sm btn-primary" onClick={() => void restoreSnapshot(r)}>
                      <RotateCcw size={13} /> Restore
                    </button>
                    <button className="btn btn-sm" onClick={() => void discardSnapshot(r.id)}>
                      Discard
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        <section className="new-row" aria-label="Create">
          <button className="new-card" style={{ '--i': 0, '--card': 'var(--docs)' } as React.CSSProperties} onClick={() => newDocument('docs')}>
            <div className="new-thumb">
              <div className="paper">
                <i /> <i /> <i className="short" />
              </div>
            </div>
            <div className="new-label">
              <AppIcon kind="docs" size={18} /> Blank document
            </div>
          </button>
          <button
            className="new-card"
            style={{ '--i': 1, '--card': 'var(--grid)' } as React.CSSProperties}
            onClick={() => newDocument('grid')}
          >
            <div className="new-thumb">
              <div className="paper grid-paper" />
            </div>
            <div className="new-label">
              <AppIcon kind="grid" size={18} /> Blank workbook
            </div>
          </button>
          <button
            className="new-card"
            style={{ '--i': 2, '--card': 'var(--slides)' } as React.CSSProperties}
            onClick={() => newDocument('slides')}
          >
            <div className="new-thumb">
              <div className="paper slides-paper">
                <b />
                <i />
              </div>
            </div>
            <div className="new-label">
              <AppIcon kind="slides" size={18} /> Blank presentation
            </div>
          </button>
          <button
            className="new-card"
            style={{ '--i': 3, '--card': 'var(--reader)' } as React.CSSProperties}
            onClick={() => void openWithDialog('reader')}
          >
            <div className="new-thumb">
              <div className="paper pdf-paper">PDF</div>
            </div>
            <div className="new-label">
              <AppIcon kind="reader" size={18} /> Open PDF…
            </div>
          </button>
          <button className="new-card open-card" style={{ '--i': 4 } as React.CSSProperties} onClick={() => void openWithDialog()}>
            <div className="new-thumb">
              <FolderOpen size={34} strokeWidth={1.3} />
            </div>
            <div className="new-label">
              <FolderOpen size={16} /> Open from this PC…
            </div>
          </button>
        </section>

        <section className="recents" aria-label="Recent files">
          <div className="recents-head">
            <div className="chips" role="tablist">
              {(['all', 'docs', 'grid', 'slides', 'reader', 'pinned'] as Filter[]).map((f) => (
                <button key={f} role="tab" aria-selected={filter === f} className={`chip${filter === f ? ' selected' : ''}`} onClick={() => setFilter(f)}>
                  {f === 'all' ? 'Recent' : f === 'pinned' ? 'Pinned' : KIND_LABEL[f]}
                </button>
              ))}
            </div>
            <label className="search-field">
              <Search size={14} />
              <input placeholder="Search recent files" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search recent files" />
            </label>
          </div>
          <div className="recents-table" role="table">
            <div className="recents-row header" role="row">
              <span />
              <span>Name</span>
              <span>Location</span>
              <span>Opened</span>
              <span>Size</span>
              <span />
            </div>
            {list.length === 0 && (
              <div className="recents-empty">
                {recents.length === 0
                  ? 'Documents you open or save will appear here.'
                  : 'No files match this filter.'}
              </div>
            )}
            {list.map((r) => {
              return (
                <div
                  key={r.path}
                  role="row"
                  className="recents-row"
                  tabIndex={0}
                  onDoubleClick={() => void openPath(r.path)}
                  onKeyDown={(e) => e.key === 'Enter' && void openPath(r.path)}
                  onContextMenu={(e) => openContextMenu(e, menuFor(r))}
                >
                  <AppIcon kind={r.kind} size={20} />
                  <button className="link-btn truncate" title={r.path} onClick={() => void openPath(r.path)}>
                    {r.name}
                  </button>
                  <span className="muted truncate" title={r.path}>
                    {shortenPath(dirname(r.path), 46)}
                  </span>
                  <span className="muted">{relativeTime(r.openedAt)}</span>
                  <span className="muted">{formatBytes(r.size)}</span>
                  <span className="row-actions">
                    <button className={`icon-btn${r.pinned ? ' pinned' : ''}`} aria-label={r.pinned ? 'Unpin' : 'Pin'} onClick={() => void pin(r)}>
                      <Pin size={14} />
                    </button>
                    <button
                      className="icon-btn"
                      aria-label="More actions"
                      onClick={(e) => {
                        const b = e.currentTarget.getBoundingClientRect();
                        openContextMenu({ clientX: b.left, clientY: b.bottom, preventDefault() {} }, menuFor(r));
                      }}
                    >
                      <MoreHorizontal size={14} />
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
        </section>

      </div>
    </div>
  );
}
