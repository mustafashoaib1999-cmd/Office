import { X, Plus, FileText, Sheet, FileType2 } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useWorkspace } from '../state/workspace';
import { closeDoc, newDocument, renameDoc, saveDoc } from '../services/documents';
import { openContextMenu } from '../components/Menu';
import type { DocKind } from '../core/fileTypes';

const ICON = { docs: FileText, grid: Sheet, reader: FileType2 };

export function DocTabs({ kind }: { kind: DocKind }) {
  const docs = useWorkspace(useShallow((s) => s.docs.filter((d) => d.kind === kind)));
  const active = useWorkspace((s) => s.activeByKind[kind]);
  if (!docs.length) return null;
  const Icon = ICON[kind];
  return (
    <div className="doc-tabs" role="tablist" aria-label="Open documents">
      {docs.map((d) => (
        <div
          key={d.id}
          role="tab"
          aria-selected={d.id === active}
          className={`doc-tab anim-tab${d.id === active ? ' selected' : ''}`}
          onClick={() => useWorkspace.getState().activate(d.id)}
          onAuxClick={(e) => e.button === 1 && void closeDoc(d.id)}
          onContextMenu={(e) =>
            openContextMenu(e, [
              { label: 'Save', onSelect: () => void saveDoc(d.id) },
              { label: 'Save As…', onSelect: () => void saveDoc(d.id, { saveAs: true }) },
              { label: 'Rename…', onSelect: () => void renameDoc(d.id) },
              { separator: true },
              { label: 'Close', onSelect: () => void closeDoc(d.id) },
              {
                label: 'Close others',
                onSelect: async () => {
                  for (const o of docs) if (o.id !== d.id && !(await closeDoc(o.id))) break;
                },
              },
            ])
          }
          title={d.path ?? d.title}
        >
          <Icon size={14} className="doc-tab-icon" />
          <span className="doc-tab-title">{d.title}</span>
          {d.dirty && <span className="dirty-dot" aria-label="Unsaved changes" />}
          <button
            className="doc-tab-close"
            aria-label={`Close ${d.title}`}
            onClick={(e) => {
              e.stopPropagation();
              void closeDoc(d.id);
            }}
          >
            <X size={13} />
          </button>
        </div>
      ))}
      <button className="doc-tab-new" aria-label="New tab" title="New (Ctrl+N)" onClick={() => newDocument(kind)}>
        <Plus size={15} />
      </button>
    </div>
  );
}
