import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, X, ChevronRight } from 'lucide-react';
import { useDocsView } from './viewState';
import { getEditor } from './registry';
import { gotoMatch, replaceAll, replaceCurrent, searchKey, setSearch } from './paragraph';
import { useTick } from '../../state/tick';
import { toast } from '../../state/ui';

/** Find & Replace bar floating over the top-right of the document. */
export function FindPanel({ id }: { id: string }) {
  const mode = useDocsView((s) => s.find);
  const editor = getEditor(id);
  useTick((s) => s.n);
  const [query, setQuery] = useState('');
  const [repl, setRepl] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!mode || !editor) return;
    // Seed with the selected text, like desktop word processors.
    const { from, to, empty } = editor.state.selection;
    const sel = empty ? '' : editor.state.doc.textBetween(from, to, ' ');
    if (sel && sel.length < 200 && !sel.includes('\n')) setQuery(sel);
    setTimeout(() => {
      input.current?.focus();
      input.current?.select();
    }, 0);
  }, [mode, editor]);

  useEffect(() => {
    if (!editor) return;
    setSearch(editor.view, { query: mode ? query : '', matchCase, wholeWord, current: 0 });
  }, [editor, query, matchCase, wholeWord, mode]);

  useEffect(() => {
    if (!mode) return;
    // Escape closes the panel wherever focus is (input, buttons, or the document).
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.modal-backdrop, .popover')) {
        e.preventDefault();
        useDocsView.getState().set({ find: null });
        editor?.commands.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [mode, editor]);

  if (!mode || !editor) return null;
  const st = searchKey.getState(editor.state);
  const count = st?.matches.length ?? 0;
  const close = () => {
    useDocsView.getState().set({ find: null });
    editor.commands.focus();
  };
  const next = (dir: 1 | -1) => {
    if (!gotoMatch(editor.view, dir) && query) toast('info', 'No matches', `"${query}" was not found.`);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
      e.preventDefault();
      next(e.shiftKey ? -1 : 1);
    }
  };

  return (
    <div className="find-panel anim-drop" role="search" onKeyDown={onKey}>
      <div className="find-row">
        <button
          className="icon-btn"
          aria-label={mode === 'replace' ? 'Hide replace' : 'Show replace'}
          onClick={() => useDocsView.getState().set({ find: mode === 'replace' ? 'find' : 'replace' })}
        >
          <ChevronRight size={15} className={mode === 'replace' ? 'rot90' : ''} />
        </button>
        <input ref={input} className="input find-input" placeholder="Find in document" aria-label="Find" value={query} onChange={(e) => setQuery(e.target.value)} />
        <span className="find-count" aria-live="polite">
          {query ? (count ? `${(st?.current ?? 0) + 1} of ${count}` : 'No results') : ''}
        </span>
        <button className={`icon-btn opt${matchCase ? ' on' : ''}`} title="Match case" aria-pressed={matchCase} onClick={() => setMatchCase(!matchCase)}>
          Aa
        </button>
        <button className={`icon-btn opt${wholeWord ? ' on' : ''}`} title="Whole words only" aria-pressed={wholeWord} onClick={() => setWholeWord(!wholeWord)}>
          <u>ab</u>
        </button>
        <button className="icon-btn" aria-label="Previous match" title="Previous (Shift+Enter)" onClick={() => next(-1)}>
          <ChevronUp size={15} />
        </button>
        <button className="icon-btn" aria-label="Next match" title="Next (Enter)" onClick={() => next(1)}>
          <ChevronDown size={15} />
        </button>
        <button className="icon-btn" aria-label="Close find" title="Close (Esc)" onClick={close}>
          <X size={15} />
        </button>
      </div>
      {mode === 'replace' && (
        <div className="find-row">
          <span className="find-spacer" />
          <input className="input find-input" placeholder="Replace with" aria-label="Replace with" value={repl} onChange={(e) => setRepl(e.target.value)} />
          <button className="btn btn-sm" disabled={!count || !editor.isEditable} onClick={() => replaceCurrent(editor.view, repl)}>
            Replace
          </button>
          <button
            className="btn btn-sm"
            disabled={!count || !editor.isEditable}
            onClick={() => {
              const n = replaceAll(editor.view, repl);
              toast('success', `Replaced ${n} ${n === 1 ? 'occurrence' : 'occurrences'}`);
            }}
          >
            Replace all
          </button>
        </div>
      )}
    </div>
  );
}
