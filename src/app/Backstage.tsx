import { useEffect, useState } from 'react';
import { useExit } from '../hooks/useExit';
import { ArrowLeft, Info, FilePlus2, FolderOpen, Save, SaveAll, PenLine, Printer, X, Settings as Cog, FileText, Sheet, CopyPlus } from 'lucide-react';
import { useUi } from '../state/ui';
import { useActiveDoc, useWorkspace } from '../state/workspace';
import { runCommand, getCommand, isEnabled } from '../services/commands';
import { newDocument, openPath } from '../services/documents';
import { platform, type FileStat } from '../platform';
import { formatBytes, shortenPath } from '../core/path';
import { formatForPath, KIND_LABEL } from '../core/fileTypes';

type Page = 'info' | 'new' | 'open';

export function Backstage() {
  const open = useUi((s) => s.backstageOpen);
  const { mounted, leaving } = useExit(open);
  if (!mounted) return null;
  return <BackstageView leaving={leaving} />;
}

function BackstageView({ leaving }: { leaving: boolean }) {
  const doc = useActiveDoc();
  const [page, setPage] = useState<Page>(doc ? 'info' : 'new');
  const close = () => useUi.getState().setBackstage(false);

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  const action = (id: string, label: string, Icon: typeof Save) => {
    const c = getCommand(id);
    return (
      <button className="bs-nav-item" disabled={!c || !isEnabled(c)} onClick={() => void runCommand(id)}>
        <Icon size={18} /> {label}
      </button>
    );
  };

  return (
    <div className={`backstage anim-backstage${leaving ? ' leaving' : ''}`} role="dialog" aria-label="File" aria-hidden={leaving || undefined}>
      <nav className="bs-nav">
        <button className="bs-back" onClick={close} aria-label="Back">
          <ArrowLeft size={20} />
        </button>
        <button className={`bs-nav-item${page === 'info' ? ' selected' : ''}`} disabled={!doc} onClick={() => setPage('info')}>
          <Info size={18} /> Info
        </button>
        <button className={`bs-nav-item${page === 'new' ? ' selected' : ''}`} onClick={() => setPage('new')}>
          <FilePlus2 size={18} /> New
        </button>
        <button className={`bs-nav-item${page === 'open' ? ' selected' : ''}`} onClick={() => setPage('open')}>
          <FolderOpen size={18} /> Open
        </button>
        <div className="bs-sep" />
        {action('file.save', 'Save', Save)}
        {action('file.saveAs', 'Save As', SaveAll)}
        {action('file.saveCopy', 'Save a Copy', CopyPlus)}
        {action('file.rename', 'Rename', PenLine)}
        {action('file.print', 'Print', Printer)}
        {action('file.close', 'Close', X)}
        <div className="flex-1" />
        <button
          className="bs-nav-item"
          onClick={() => {
            close();
            useWorkspace.getState().setModule('settings');
          }}
        >
          <Cog size={18} /> Options
        </button>
      </nav>
      <div className="bs-content anim-slide" key={page}>
        {page === 'info' && doc && <InfoPage />}
        {page === 'new' && (
          <>
            <h1>New</h1>
            <div className="template-row">
              <button
                className="template-card"
                onClick={() => {
                  close();
                  newDocument('docs');
                }}
              >
                <div className="template-thumb docs-thumb">
                  <FileText size={28} />
                </div>
                Blank document
              </button>
              <button
                className="template-card"
                onClick={() => {
                  close();
                  newDocument('grid');
                }}
              >
                <div className="template-thumb grid-thumb">
                  <Sheet size={28} />
                </div>
                Blank workbook
              </button>
            </div>
          </>
        )}
        {page === 'open' && <OpenPage onDone={close} />}
      </div>
    </div>
  );
}

function InfoPage() {
  const doc = useActiveDoc()!;
  const [stat, setStat] = useState<FileStat | null>(null);
  useEffect(() => {
    if (doc.path) platform().statFile(doc.path).then(setStat).catch(() => setStat(null));
  }, [doc.path, doc.lastSavedAt]);
  const fmt = doc.path ? formatForPath(doc.path) : null;
  return (
    <>
      <h1>Info</h1>
      <h2 className="bs-doc-title">{doc.title}</h2>
      <dl className="props">
        <dt>Location</dt>
        <dd>{doc.path ?? 'Not saved yet'}</dd>
        <dt>Type</dt>
        <dd>{fmt ? `${fmt.label} (.${fmt.ext})` : `${KIND_LABEL[doc.kind]} — unsaved`}</dd>
        {stat?.exists && (
          <>
            <dt>Size</dt>
            <dd>{formatBytes(stat.size)}</dd>
            <dt>Modified</dt>
            <dd>{new Date(stat.modified).toLocaleString()}</dd>
          </>
        )}
        <dt>Status</dt>
        <dd>{doc.readOnly ? 'Read-only' : doc.dirty ? 'Unsaved changes' : 'All changes saved'}</dd>
        <dt>Recovery</dt>
        <dd>{doc.lastRecoveryAt ? `Snapshot taken ${new Date(doc.lastRecoveryAt).toLocaleTimeString()}` : 'No snapshot needed'}</dd>
      </dl>
    </>
  );
}

function OpenPage({ onDone }: { onDone: () => void }) {
  const recents = useWorkspace((s) => s.recents);
  return (
    <>
      <h1>Open</h1>
      <button
        className="btn btn-primary"
        onClick={() => {
          void runCommand('file.open');
          onDone();
        }}
      >
        <FolderOpen size={16} /> Browse this computer…
      </button>
      <h3 className="bs-subhead">Recent</h3>
      <div className="bs-recents">
        {recents.length === 0 && <p className="muted">No recent files yet.</p>}
        {recents.slice(0, 15).map((r) => (
          <button
            key={r.path}
            className="bs-recent"
            onClick={() => {
              onDone();
              void openPath(r.path);
            }}
          >
            <span>{r.name}</span>
            <span className="muted">{shortenPath(r.path, 60)}</span>
          </button>
        ))}
      </div>
    </>
  );
}
