/** On-page highlights, sticky notes and their small editors, for the PDF viewer. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Copy, CornerDownLeft, Highlighter, MessageSquarePlus, Shapes, StickyNote, Trash2, X } from 'lucide-react';
import { HIGHLIGHT_COLORS, MARKUP_LABELS, OTHER_LABELS, useAnnots, type Annot } from './annotations';
import { deleteAnnot, highlightSelection, patchAnnot, replyTo, toScreen, useAnnotUi } from './annotActions';
import type { ReaderDoc } from './session';

const NONE: Annot[] = [];
const usePageAnnots = (docId: string, page: number) =>
  useAnnots((s) => s.byDoc[docId] ?? NONE).filter((a) => a.page === page);

/** Coloured highlights, underlines and strikethroughs. Sits between the page image and the text layer. */
export function HighlightLayer({ d, index, zoom, rotation }: { d: ReaderDoc; index: number; zoom: number; rotation: number }) {
  const list = usePageAnnots(d.id, index);
  const open = useAnnotUi((s) => s.open);
  return (
    <div className="annot-hl-layer" aria-hidden="true">
      {list.map((a) => {
        const sel = open?.id === a.id;
        if (a.kind === 'other') {
          // Drawn by pdf.js; outline it when it is selected.
          const s = sel && a.rect ? toScreen(d, index, a.rect, zoom, rotation) : null;
          return s ? <div key={a.id} className="annot-other-box" style={{ left: s[0], top: s[1], width: s[2], height: s[3] }} /> : null;
        }
        if (a.kind !== 'highlight') return null;
        const style = a.style ?? 'Highlight';
        return a.rects?.map((r, i) => {
          const s = toScreen(d, index, r, zoom, rotation);
          if (!s) return null;
          return (
            <div
              key={`${a.id}-${i}`}
              className={`annot-hl ${style.toLowerCase()}${sel ? ' selected' : ''}`}
              style={{ left: s[0], top: s[1], width: s[2], height: s[3], ['--c' as string]: a.color, opacity: a.opacity }}
            />
          );
        });
      })}
    </div>
  );
}

/** Note icons and the editor of the selected annotation. Sits above the text layer. */
export function NoteLayer({ d, index, zoom, rotation }: { d: ReaderDoc; index: number; zoom: number; rotation: number }) {
  const list = usePageAnnots(d.id, index);
  const open = useAnnotUi((s) => s.open);
  const sel = open && open.doc === d.id ? list.find((a) => a.id === open.id) : undefined;
  return (
    <div className="annot-note-layer">
      {list.map((a) => {
        // Replies are shown in the thread of the annotation they answer.
        if (a.kind !== 'note' || a.replyTo || a.x == null || a.y == null) return null;
        const s = toScreen(d, index, [a.x, a.y, a.x, a.y], zoom, rotation);
        if (!s) return null;
        return (
          <button
            key={a.id}
            className={`annot-note${open?.id === a.id ? ' selected' : ''}`}
            style={{ left: s[0], top: s[1], color: a.color }}
            title={a.text || 'Note'}
            aria-label={a.text ? `Note: ${a.text}` : 'Empty note'}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              useAnnotUi.getState().set({ open: open?.id === a.id ? null : { doc: d.id, id: a.id } });
            }}
          >
            <StickyNote size={20} fill="currentColor" stroke="#5b4b12" strokeWidth={1.4} />
          </button>
        );
      })}
      {sel && <AnnotEditor d={d} a={sel} index={index} zoom={zoom} rotation={rotation} />}
    </div>
  );
}

/** Short name of an annotation for titles and lists. */
export function annotLabel(a: Annot): string {
  if (a.kind === 'note') return a.replyTo ? 'Reply' : 'Note';
  if (a.kind === 'highlight') return MARKUP_LABELS[a.style ?? 'Highlight'];
  return OTHER_LABELS[a.subtype ?? ''] ?? a.subtype ?? 'Annotation';
}

/** Pop-up for the selected annotation: colours, comment text, replies, delete. */
function AnnotEditor({ d, a, index, zoom, rotation }: { d: ReaderDoc; a: Annot; index: number; zoom: number; rotation: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [showText, setShowText] = useState(a.kind === 'note' || !!a.text);
  const [reply, setReply] = useState('');
  const textRef = useRef<HTMLTextAreaElement>(null);
  const replies = useAnnots((s) => s.byDoc[d.id] ?? NONE).filter((r) => r.replyTo === a.id);
  const anchor = a.kind === 'note' ? [a.x!, a.y!, a.x!, a.y!] : a.kind === 'other' ? a.rect! : a.rects![a.rects!.length - 1];
  const s = toScreen(d, index, anchor, zoom, rotation);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (!s || !ref.current) return;
    const page = ref.current.parentElement!.parentElement!.getBoundingClientRect();
    const view = ref.current.closest('.reader-scroll')?.getBoundingClientRect() ?? page;
    const w = ref.current.offsetWidth;
    const below = a.kind === 'note' ? s[1] + 30 : s[1] + s[3] + 8;
    // Keep the pop-up inside both the page and the visible part of the window.
    const maxLeft = Math.min(page.width, view.right - page.left - 12) - w;
    const minLeft = Math.max(4, view.left - page.left + 8);
    setPos({ left: Math.max(minLeft, Math.min(maxLeft, s[0] + (a.kind === 'note' ? -8 : 0))), top: below });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.id, zoom, rotation, s?.[0], s?.[1]]);

  // Focus the text box once the pop-up is in place (after the click that opened it has finished).
  useEffect(() => {
    if (!pos || !showText || a.kind !== 'note') return;
    const t = setTimeout(() => textRef.current?.focus({ preventScroll: true }), 0);
    return () => clearTimeout(t);
  }, [!!pos, showText]);

  const close = () => {
    // A note left empty is removed, like closing an empty sticky note.
    if (a.kind === 'note' && !a.text.trim() && !replies.length) deleteAnnot(d.id, a.id);
    useAnnotUi.getState().set({ open: null });
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      } else if (e.key === 'Delete' && !(e.target as HTMLElement).closest('textarea, input')) {
        e.preventDefault();
        deleteAnnot(d.id, a.id);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  const colors = a.kind === 'note' ? [{ name: 'Yellow', value: '#ffd84d' }, ...HIGHLIGHT_COLORS.slice(1)] : HIGHLIGHT_COLORS;
  const Icon = a.kind === 'note' ? StickyNote : a.kind === 'other' ? Shapes : Highlighter;
  const sendReply = () => {
    replyTo(d.id, a, reply);
    setReply('');
  };
  return (
    <div
      ref={ref}
      className={`annot-pop anim-pop ${a.kind}`}
      style={pos ?? { visibility: 'hidden' }}
      role="dialog"
      aria-label={annotLabel(a)}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="annot-pop-bar">
        <span className="annot-pop-title">
          <Icon size={14} />
          {annotLabel(a)}
        </span>
        {a.kind !== 'other' && (
          <span className="annot-swatches" role="group" aria-label="Colour">
            {colors.map((c) => (
              <button
                key={c.value}
                className={`annot-swatch${a.color.toLowerCase() === c.value ? ' on' : ''}`}
                style={{ background: c.value }}
                title={c.name}
                aria-label={c.name}
                onClick={() => patchAnnot(d.id, a.id, { color: c.value })}
              />
            ))}
          </span>
        )}
        {a.kind !== 'note' && !showText && (
          <button className="icon-btn" title="Add a comment" aria-label="Add a comment" onClick={() => setShowText(true)}>
            <MessageSquarePlus size={15} />
          </button>
        )}
        <button className="icon-btn" title="Delete (Del)" aria-label="Delete" onClick={() => deleteAnnot(d.id, a.id)}>
          <Trash2 size={15} />
        </button>
        <button className="icon-btn" title="Close (Esc)" aria-label="Close" onClick={close}>
          <X size={15} />
        </button>
      </div>
      {(a.author || a.created) && (
        <div className="annot-meta">
          {a.author && <span>{a.author}</span>}
          {pdfDate(a.created) && <span>{pdfDate(a.created)}</span>}
        </div>
      )}
      {showText && (
        <textarea
          ref={textRef}
          className="annot-text"
          placeholder={a.kind === 'note' ? 'Type your note…' : 'Add a comment…'}
          value={a.text}
          dir="auto"
          onChange={(e) => patchAnnot(d.id, a.id, { text: e.target.value })}
        />
      )}
      {replies.length > 0 && (
        <ul className="annot-replies" aria-label="Replies">
          {replies.map((r) => (
            <li key={r.id}>
              <div className="annot-meta">
                <span>{r.author ?? 'You'}</span>
                {r.state && <span className="annot-state">{r.state}</span>}
                <button className="icon-btn" title="Delete reply" aria-label="Delete reply" onClick={() => deleteAnnot(d.id, r.id)}>
                  <Trash2 size={13} />
                </button>
              </div>
              <textarea className="annot-text reply" dir="auto" value={r.text} aria-label="Reply" onChange={(e) => patchAnnot(d.id, r.id, { text: e.target.value })} />
            </li>
          ))}
        </ul>
      )}
      {(a.text || replies.length > 0 || a.kind === 'other') && (
        <div className="annot-reply-row">
          <input
            className="annot-reply-input"
            placeholder="Reply…"
            value={reply}
            dir="auto"
            aria-label="Reply"
            onChange={(e) => setReply(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                sendReply();
              }
            }}
          />
          <button className="icon-btn" title="Send reply (Enter)" aria-label="Send reply" disabled={!reply.trim()} onClick={sendReply}>
            <CornerDownLeft size={15} />
          </button>
        </div>
      )}
      {a.kind === 'other' && <div className="annot-hint">Made in another PDF app. You can comment on it or delete it; its colour and shape can't be changed here.</div>}
    </div>
  );
}

/** A PDF date ("D:20240102030405Z…") as a local date, or '' when there is none. */
export function pdfDate(v: string | undefined): string {
  const m = /^(?:D:)?(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?/.exec(v ?? '');
  if (!m) return '';
  return new Date(+m[1], +(m[2] ?? 1) - 1, +(m[3] ?? 1), +(m[4] ?? 0), +(m[5] ?? 0)).toLocaleDateString();
}

/** Floating bar shown over a text selection: highlight in a colour, or copy. */
export function SelectionBar({ docId, at, onClose }: { docId: string; at: { x: number; y: number }; onClose: () => void }) {
  useEffect(() => {
    const hide = () => onClose();
    window.addEventListener('resize', hide);
    document.addEventListener('scroll', hide, true);
    return () => {
      window.removeEventListener('resize', hide);
      document.removeEventListener('scroll', hide, true);
    };
  }, [onClose]);
  const left = Math.max(8, Math.min(window.innerWidth - 300, at.x - 140));
  const top = Math.max(8, at.y - 46);
  return createPortal(
    <div className="annot-selbar anim-pop" style={{ left, top }} onMouseDown={(e) => e.preventDefault()} role="toolbar" aria-label="Selection">
      <Highlighter size={15} className="annot-selbar-icon" />
      {HIGHLIGHT_COLORS.slice(0, 5).map((c) => (
        <button
          key={c.value}
          className="annot-swatch"
          style={{ background: c.value }}
          title={`Highlight ${c.name.toLowerCase()}`}
          aria-label={`Highlight ${c.name.toLowerCase()}`}
          onClick={() => {
            useAnnotUi.getState().set({ color: c.value });
            highlightSelection(docId, c.value);
            onClose();
          }}
        />
      ))}
      <span className="annot-selbar-sep" />
      <button
        className="icon-btn"
        title="Copy (Ctrl+C)"
        aria-label="Copy"
        onClick={() => {
          void navigator.clipboard?.writeText(window.getSelection()?.toString() ?? '');
          onClose();
        }}
      >
        <Copy size={15} />
      </button>
    </div>,
    document.body,
  );
}
