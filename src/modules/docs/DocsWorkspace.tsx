import { useEffect, useMemo, useRef } from 'react';
import { EditorContent } from '@tiptap/react';
import { useShallow } from 'zustand/react/shallow';
import { FolderOpen } from 'lucide-react';
import { AppIcon } from '../../components/AppIcon';
import { Ribbon } from '../../components/Ribbon';
import { DocTabs } from '../../app/DocTabs';
import { StatusBar } from '../../app/StatusBar';
import { useWorkspace } from '../../state/workspace';
import { useTick } from '../../state/tick';
import { getEditor } from './registry';
import { docsRibbon } from './ribbon';
import { useDocsView } from './viewState';
import { wordStats } from './commands';
import { runCommand } from '../../services/commands';
import { newDocument, openPath, openWithDialog } from '../../services/documents';
import { relativeTime, greeting } from '../home/Home';
import { dirname } from '../../core/path';
import { usePageSetup, DEFAULT_PAGE, twipsToPx } from './pageSetup';
import { Ruler } from './Ruler';
import { HeaderFooterZone, printCss } from './HeaderFooter';
import { FindPanel } from './FindPanel';
import { BookOpen, FileText as PrintLayoutIcon } from 'lucide-react';

export function DocsWorkspace() {
  const activeId = useWorkspace((s) => s.activeByKind.docs);
  const tabs = useMemo(() => docsRibbon(), []);
  return (
    <div className="module-shell anim-module">
      <DocTabs kind="docs" />
      {activeId ? (
        <>
          <Ribbon tabs={tabs} accent="var(--docs)" />
          <div className="canvas-wrap">
            <DocCanvas id={activeId} key={activeId} />
            <FindPanel id={activeId} key={`find-${activeId}`} />
          </div>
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
  const showRuler = useDocsView((s) => s.ruler && !s.readMode);
  const readMode = useDocsView((s) => s.readMode);
  useEffect(() => {
    // Print / PDF use the document's own paper size, margins and header/footer.
    const before = () => {
      let el = document.getElementById('tessera-print-page');
      if (!el) {
        el = document.createElement('style');
        el.id = 'tessera-print-page';
        document.head.appendChild(el);
      }
      el.textContent = `@media print { ${printCss(page)} }`;
    };
    window.addEventListener('beforeprint', before);
    return () => window.removeEventListener('beforeprint', before);
  }, [page]);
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
      {showRuler && <Ruler page={page} zoom={zoom} />}
      <div
        className="page anim-page"
        data-columns={page.columns ?? 1}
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
        <HeaderFooterZone id={id} kind="header" readOnly={readMode} />
        <EditorContent editor={editor} />
        <HeaderFooterZone id={id} kind="footer" readOnly={readMode} />
      </div>
    </div>
  );
}

/** Estimated page position from layout: the page has no hard pagination yet, so this mirrors print output. */
function pageInfo(id: string, editor: ReturnType<typeof getEditor>) {
  const page = usePageSetup.getState().pages[id] ?? DEFAULT_PAGE;
  const el = editor?.view.dom.closest('.page') as HTMLElement | null;
  if (!editor || !el) return { page: 1, pages: 1 };
  const pagePx = twipsToPx(page.height);
  const zoom = useDocsView.getState().zoom / 100;
  const rect = el.getBoundingClientRect();
  const total = rect.height / zoom;
  let breaks = 0;
  editor.state.doc.descendants((n) => {
    if (n.type.name === 'pageBreak') breaks++;
    return n.isBlock;
  });
  const pages = Math.max(breaks + 1, Math.ceil((total - 2) / pagePx));
  let cur = 1;
  try {
    const c = editor.view.coordsAtPos(editor.state.selection.head);
    cur = Math.min(pages, Math.max(1, Math.floor((c.top - rect.top) / zoom / pagePx) + 1));
  } catch {
    /* view not laid out yet */
  }
  return { page: cur, pages };
}

function DocsStatus({ id }: { id: string }) {
  useTick((s) => s.n);
  const zoom = useDocsView((s) => s.zoom);
  const readMode = useDocsView((s) => s.readMode);
  const editor = getEditor(id);
  const stats = editor ? wordStats(editor) : null;
  const pi = pageInfo(id, editor);
  const toggleRead = (on: boolean) => {
    if (on !== readMode) runCommand('docs.readMode');
  };
  return (
    <StatusBar
      left={
        <>
          <span className="status-item">
            Page {pi.page} of {pi.pages}
          </span>
          <button className="status-item status-btn" onClick={() => runCommand('docs.wordCount')} title="Word count">
            {stats ? `${stats.words.toLocaleString()} ${stats.words === 1 ? 'word' : 'words'}` : ''}
          </button>
          <span className="status-item">{stats ? `${stats.chars.toLocaleString()} characters` : ''}</span>
        </>
      }
      right={
        <>
          <span className="view-btns" role="group" aria-label="Views">
            <button className={`view-btn${readMode ? ' selected' : ''}`} title="Read mode" aria-label="Read mode" onClick={() => toggleRead(true)}>
              <BookOpen size={14} />
            </button>
            <button className={`view-btn${!readMode ? ' selected' : ''}`} title="Print layout" aria-label="Print layout" onClick={() => toggleRead(false)}>
              <PrintLayoutIcon size={14} />
            </button>
          </span>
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
            <button className="zoom-label status-btn" title="Zoom to 100%" onClick={() => useDocsView.getState().set({ zoom: 100 })}>
              {zoom}%
            </button>
          </span>
        </>
      }
    />
  );
}

function DocsStart() {
  const recents = useWorkspace(useShallow((s) => s.recents.filter((r) => r.kind === 'docs')));
  return (
    <div className="app-start anim-module" style={{ '--card': 'var(--docs)' } as React.CSSProperties}>
      <div className="app-start-inner">
        <h1 className="home-greeting">{greeting()}</h1>
        <h2 className="app-start-h">New</h2>
        <div className="template-row">
          <button className="template-card stagger" style={{ '--i': 0 } as React.CSSProperties} onClick={() => newDocument('docs')}>
            <span className="template-thumb">
              <span className="paper blank-paper" />
            </span>
            <span>Blank document</span>
          </button>
          <button className="template-card stagger" style={{ '--i': 1 } as React.CSSProperties} onClick={() => void openWithDialog('docs')}>
            <span className="template-thumb open-thumb">
              <FolderOpen size={34} strokeWidth={1.3} />
            </span>
            <span>Open…</span>
          </button>
        </div>
        <p className="muted app-start-note">Opens and saves Word (.docx), HTML and plain text. ODT, RTF and legacy .doc are not supported yet.</p>
        <h2 className="app-start-h">Recent</h2>
        <div className="recents-table">
          <div className="recents-row header app-recents-row">
            <span />
            <span>Name</span>
            <span>Location</span>
            <span>Opened</span>
          </div>
          {recents.length === 0 && <div className="recents-empty">Documents you open or save will appear here.</div>}
          {recents.slice(0, 12).map((r, i) => (
            <button key={r.path} className="recents-row app-recents-row stagger" style={{ '--i': i + 2 } as React.CSSProperties} onClick={() => void openPath(r.path)}>
              <AppIcon kind="docs" size={20} />
              <span className="truncate">{r.name}</span>
              <span className="truncate muted">{dirname(r.path)}</span>
              <span className="muted">{relativeTime(r.openedAt)}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
