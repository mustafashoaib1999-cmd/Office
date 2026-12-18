/** On-page highlights, sticky notes and their small editors, for the PDF viewer. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Copy, Highlighter, MessageSquarePlus, StickyNote, Trash2, X } from 'lucide-react';
import { HIGHLIGHT_COLORS, useAnnots, type Annot } from './annotations';
import { deleteAnnot, highlightSelection, patchAnnot, toScreen, useAnnotUi } from './annotActions';
import type { ReaderDoc } from './session';

const NONE: Annot[] = [];
const usePageAnnots = (docId: string, page: number) =>
  useAnnots((s) => s.byDoc[docId] ?? NONE).filter((a) => a.page === page);

/** Coloured highlight rectangles. Sits between the page image and the text layer. */
export function HighlightLayer({ d, index, zoom, rotation }: { d: ReaderDoc; index: number; zoom: number; rotation: number }) {
  const list = usePageAnnots(d.id, index);
  const open = useAnnotUi((s) => s.open);
  return (
    <div className="annot-hl-layer" aria-hidden="true">
      {list.map((a) =>
        a.kind === 'highlight'
          ? a.rects?.map((r, i) => {
              const s = toScreen(d, index, r, zoom, rotation);
              if (!s) return null;
              const sel = open?.id === a.id;
              return (
                <div
                  key={`${a.id}-${i}`}
                  className={`annot-hl${sel ? ' selected' : ''}`}
                  style={{ left: s[0], top: s[1], width: s[2], height: s[3], background: a.color }}
                />
              );
            })
          : null,
      )}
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
        if (a.kind !== 'note' || a.x == null || a.y == null) return null;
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

/** Pop-up for the selected highlight or note: colours, comment text, delete. */
function AnnotEditor({ d, a, index, zoom, rotation }: { d: ReaderDoc; a: Annot; index: number; zoom: number; rotation: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [showText, setShowText] = useState(a.kind === 'note' || !!a.text);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const anchor = a.kind === 'note' ? [a.x!, a.y!, a.x!, a.y!] : a.rects![a.rects!.length - 1];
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
    if (!pos || !showText) return;
    const t = setTimeout(() => textRef.current?.focus({ preventScroll: true }), 0);
    return () => clearTimeout(t);
  }, [!!pos, showText]);

  const close = () => {
    // A note left empty is removed, like closing an empty sticky note.
    if (a.kind === 'note' && !a.text.trim()) deleteAnnot(d.id, a.id);
    useAnnotUi.getState().set({ open: null });
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      } else if (e.key === 'Delete' && !(e.target as HTMLElement).closest('textarea')) {
        e.preventDefault();
        deleteAnnot(d.id, a.id);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  const colors = a.kind === 'note' ? [{ name: 'Yellow', value: '#ffd84d' }, ...HIGHLIGHT_COLORS.slice(1)] : HIGHLIGHT_COLORS;
  return (
    <div
      ref={ref}
      className={`annot-pop anim-pop ${a.kind}`}
      style={pos ?? { visibility: 'hidden' }}
      role="dialog"
      aria-label={a.kind === 'note' ? 'Note' : 'Highlight'}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="annot-pop-bar">
        <span className="annot-pop-title">
          {a.kind === 'note' ? <StickyNote size={14} /> : <Highlighter size={14} />}
          {a.kind === 'note' ? 'Note' : 'Highlight'}
        </span>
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
        {a.kind === 'highlight' && !showText && (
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
    </div>
  );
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
