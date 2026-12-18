/** Side panel listing every annotation in the PDF: find, open, re-colour and remove them. */
import { useMemo, useState } from 'react';
import { Eraser, Highlighter, MessageSquare, Shapes, StickyNote, Trash2, X } from 'lucide-react';
import { openContextMenu, type MenuItem } from '../../components/Menu';
import { confirmDialog } from '../../state/ui';
import { HIGHLIGHT_COLORS, useAnnots, type Annot } from './annotations';
import { deleteAnnot, deleteAnnots, recolor, useAnnotUi } from './annotActions';
import { annotLabel, pdfDate } from './ReaderAnnots';
import { goToPage, useReader, type ReaderDoc } from './session';

type Filter = 'all' | 'highlight' | 'note' | 'other';
const NONE: Annot[] = [];

/** Remove every highlight-type markup (after asking). Returns false if cancelled or none. */
export async function removeAllHighlights(docId: string, list: Annot[]): Promise<boolean> {
  const hs = list.filter((a) => a.kind === 'highlight');
  if (!hs.length) return false;
  const ok = await confirmDialog(
    'Remove highlights',
    `Remove all ${hs.length} ${hs.length === 1 ? 'highlight' : 'highlights'} (including underlines and strikethroughs) from this PDF? Notes and other comments stay. Nothing changes in the file until you save.`,
    'Remove',
    true,
  );
  if (ok) deleteAnnots(docId, hs.map((a) => a.id));
  return ok;
}

export function annotMenu(d: ReaderDoc, a: Annot): MenuItem[] {
  return [
    { label: 'Show', onSelect: () => openAnnot(d, a) },
    ...(a.kind !== 'other'
      ? [{ separator: true }, ...HIGHLIGHT_COLORS.map((c) => ({ label: `Colour: ${c.name}`, checked: a.color.toLowerCase() === c.value, onSelect: () => recolor(d.id, [a.id], c.value) }))]
      : []),
    { separator: true },
    { label: 'Delete', icon: Trash2, danger: true, onSelect: () => deleteAnnot(d.id, a.id) },
  ];
}

function openAnnot(d: ReaderDoc, a: Annot) {
  const target = a.replyTo ? (useAnnots.getState().byDoc[d.id] ?? []).find((p) => p.id === a.replyTo) ?? a : a;
  goToPage(d.id, target.page);
  useAnnotUi.getState().set({ open: { doc: d.id, id: target.id }, tool: 'select' });
}

export function ReaderComments({ d }: { d: ReaderDoc }) {
  const list = useAnnots((s) => s.byDoc[d.id] ?? NONE);
  const open = useAnnotUi((s) => s.open);
  const [filter, setFilter] = useState<Filter>('all');
  const top = useMemo(
    () =>
      list
        .filter((a) => !a.replyTo && (filter === 'all' || a.kind === filter))
        .sort((a, b) => a.page - b.page || pos(b) - pos(a)),
    [list, filter],
  );
  const replies = (id: string) => list.filter((r) => r.replyTo === id);
  const hlCount = list.filter((a) => a.kind === 'highlight').length;
  let lastPage = -1;
  return (
    <aside className="reader-comments" aria-label="Comments">
      <header className="reader-comments-head">
        <MessageSquare size={15} />
        <strong>Comments</strong>
        <span className="reader-comments-count">{list.length}</span>
        <button
          className="icon-btn"
          title="Remove all highlights"
          aria-label="Remove all highlights"
          disabled={!hlCount}
          onClick={() => void removeAllHighlights(d.id, list)}
        >
          <Eraser size={15} />
        </button>
        <button className="icon-btn" title="Close" aria-label="Close comments" onClick={() => useReader.getState().patch(d.id, { comments: false })}>
          <X size={15} />
        </button>
      </header>
      <div className="reader-comments-filter" role="tablist" aria-label="Show">
        {(['all', 'highlight', 'note', 'other'] as Filter[]).map((f) => (
          <button key={f} role="tab" aria-selected={filter === f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
            {f === 'all' ? 'All' : f === 'highlight' ? 'Markups' : f === 'note' ? 'Notes' : 'Other'}
          </button>
        ))}
      </div>
      <div className="reader-comments-list">
        {!top.length && (
          <p className="reader-comments-empty">
            {list.length ? 'Nothing of this kind.' : 'No comments yet. Select text to highlight it, or use Sticky note to add one.'}
          </p>
        )}
        {top.map((a, i) => {
          const head = a.page !== lastPage ? <div className="reader-comments-page">Page {a.page + 1}</div> : null;
          lastPage = a.page;
          const rs = replies(a.id);
          const Icon = a.kind === 'note' ? StickyNote : a.kind === 'other' ? Shapes : Highlighter;
          return (
            <div key={a.id}>
              {head}
              <button
                className={`reader-comment stagger${open?.id === a.id ? ' on' : ''}`}
                style={{ '--i': Math.min(i, 12) } as React.CSSProperties}
                onClick={() => openAnnot(d, a)}
                onContextMenu={(e) => openContextMenu(e, annotMenu(d, a))}
                onKeyDown={(e) => {
                  if (e.key === 'Delete') {
                    e.preventDefault();
                    deleteAnnot(d.id, a.id);
                  }
                }}
              >
                <span className="reader-comment-icon" style={{ color: a.kind === 'other' ? undefined : a.color }}>
                  <Icon size={15} fill={a.kind === 'note' ? 'currentColor' : 'none'} />
                </span>
                <span className="reader-comment-body">
                  <span className="reader-comment-title">
                    {annotLabel(a)}
                    {a.author && <span className="reader-comment-author"> · {a.author}</span>}
                    {pdfDate(a.created) && <span className="reader-comment-author"> · {pdfDate(a.created)}</span>}
                  </span>
                  {a.text && <span className="reader-comment-text" dir="auto">{a.text}</span>}
                  {rs.length > 0 && <span className="reader-comment-replies">{rs.length === 1 ? '1 reply' : `${rs.length} replies`}</span>}
                </span>
              </button>
            </div>
          );
        })}
      </div>
    </aside>
  );
}

/** Top edge of an annotation (PDF units), to list them in reading order. */
function pos(a: Annot): number {
  return a.y ?? a.rect?.[3] ?? a.rects?.[0]?.[3] ?? 0;
}
