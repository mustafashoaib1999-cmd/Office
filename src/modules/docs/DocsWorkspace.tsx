import { useEffect, useMemo, useRef } from 'react';
import { EditorContent } from '@tiptap/react';
import { useShallow } from 'zustand/react/shallow';
import { FileText, FolderOpen } from 'lucide-react';
import { Ribbon } from '../../components/Ribbon';
import { DocTabs } from '../../app/DocTabs';
import { StatusBar } from '../../app/StatusBar';
import { useWorkspace } from '../../state/workspace';
import { useTick } from '../../state/tick';
import { getEditor } from './registry';
import { docsRibbon } from './ribbon';
import { useDocsView } from './viewState';
import { wordStats } from './commands';
import { newDocument, openPath, openWithDialog } from '../../services/documents';
import { relativeTime } from '../home/Home';
import { usePageSetup, DEFAULT_PAGE, twipsToPx } from './pageSetup';

export function DocsWorkspace() {
  const activeId = useWorkspace((s) => s.activeByKind.docs);
  const tabs = useMemo(() => docsRibbon(), []);
  return (
    <div className="module-shell anim-module">
      <DocTabs kind="docs" />
      {activeId ? (
        <>
          <Ribbon tabs={tabs} accent="var(--docs)" />
          <DocCanvas id={activeId} key={activeId} />
          <DocsStatus id={activeId} />
        </>
      ) : (
        <DocsStart />
      )}
    </div>
  );
}

function DocCanvas({ id }: { id: string }) {
  const editor = getEditor(id);
  const zoom = useDocsView((s) => s.zoom);
  const page = usePageSetup((s) => s.pages[id] ?? DEFAULT_PAGE);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Focus the document when its tab becomes active.
    const t = setTimeout(() => editor?.commands.focus(), 30);
    return () => clearTimeout(t);
  }, [editor]);
  if (!editor) return <div className="canvas" />;
  return (
    <div
      className="canvas"
      ref={ref}
      onWheel={(e) => {
        if (e.ctrlKey) {
          e.preventDefault();
          useDocsView.getState().zoomBy(e.deltaY < 0 ? 10 : -10);
        }
      }}
    >
      <div
        className="page anim-page"
        style={{
          zoom: zoom / 100,
          width: twipsToPx(page.width),
          minHeight: twipsToPx(page.height),
          padding: `${twipsToPx(page.margins.top)}px ${twipsToPx(page.margins.right)}px ${twipsToPx(page.margins.bottom)}px ${twipsToPx(page.margins.left)}px`,
        }}
        onMouseDown={(e) => {
        // Clicking page margins puts the caret at the end, like a word processor.
        if (e.target === e.currentTarget) {
          e.preventDefault();
          editor.commands.focus('end');
        }
      }}>
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}

function DocsStatus({ id }: { id: string }) {
  useTick((s) => s.n);
  const zoom = useDocsView((s) => s.zoom);
  const readMode = useDocsView((s) => s.readMode);
  const editor = getEditor(id);
  const stats = editor ? wordStats(editor) : null;
  return (
    <StatusBar
      left={
        <>
          <span className="status-item">{stats ? `${stats.words.toLocaleString()} words` : ''}</span>
          <span className="status-item">{stats ? `${stats.chars.toLocaleString()} characters` : ''}</span>
          {readMode && <span className="status-item">Read mode</span>}
        </>
      }
      right={
        <span className="status-zoom">
          <button className="icon-btn" aria-label="Zoom out" onClick={() => useDocsView.getState().zoomBy(-10)}>
            −
          </button>
          <input
            type="range"
            min={30}
            max={300}
            step={10}
            value={zoom}
            aria-label="Zoom"
            onChange={(e) => useDocsView.getState().set({ zoom: Number(e.target.value) })}
          />
          <button className="icon-btn" aria-label="Zoom in" onClick={() => useDocsView.getState().zoomBy(10)}>
            +
          </button>
          <span className="zoom-label">{zoom}%</span>
        </span>
      }
    />
  );
}

function DocsStart() {
  const recents = useWorkspace(useShallow((s) => s.recents.filter((r) => r.kind === 'docs')));
  return (
    <div className="module-start anim-module" style={{ '--card': 'var(--docs)' } as React.CSSProperties}>
      <div className="ms-icon">
        <FileText size={40} strokeWidth={1.4} />
      </div>
      <h1>Tessera Docs</h1>
      <div className="ms-actions">
        <button className="btn btn-primary" onClick={() => newDocument('docs')}>
          <FileText size={15} /> Blank document
        </button>
        <button className="btn" onClick={() => void openWithDialog('docs')}>
          <FolderOpen size={15} /> Open…
        </button>
      </div>
      <p className="muted">Opens and saves Word (.docx), HTML and plain text. ODT, RTF and legacy .doc are not supported yet.</p>
      {recents.length > 0 && (
        <div className="ms-recents">
          {recents.slice(0, 6).map((r) => (
            <button key={r.path} className="bs-recent" onClick={() => void openPath(r.path)}>
              <span>{r.name}</span>
              <span className="muted">{relativeTime(r.openedAt)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
