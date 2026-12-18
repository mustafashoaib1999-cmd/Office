import { useEffect, useMemo, useRef, useState } from 'react';
import { zoomStep, zoomTo } from '../../services/zoom';
import { useShallow } from 'zustand/react/shallow';
import { FolderOpen, Plus, ChevronDown, ChevronUp, ChevronRight, X, ChevronLeft } from 'lucide-react';
import { AppIcon } from '../../components/AppIcon';
import { Ribbon } from '../../components/Ribbon';
import { DocTabs } from '../../app/DocTabs';
import { StatusBar } from '../../app/StatusBar';
import { useWorkspace } from '../../state/workspace';
import { useTick } from '../../state/tick';
import { runCommand } from '../../services/commands';
import { newDocument, openPath, openWithDialog } from '../../services/documents';
import { openContextMenu } from '../../components/Menu';
import { relativeTime, greeting } from '../home/Home';
import { dirname } from '../../core/path';
import { toast, errorMessage } from '../../state/ui';
import { GridView, toggleAbsolute } from './GridView';
import { gridRibbon } from './ribbon';
import { getSession, sel, setSel, useGridView, type GridSession } from './session';
import { beginEdit, cancelEdit, commitEdit, goTo, moveWithin } from './actions';
import { rangeA1, a1 } from './model';
import { formatValue } from './format';
import { DetailedCellError } from 'hyperformula';
import { sheetToPrintHtml, sheetPageCss } from './print';

export function GridWorkspace() {
  const activeId = useWorkspace((s) => s.activeByKind.grid);
  const tabs = useMemo(() => gridRibbon(), []);
  const s = getSession(activeId);
  usePrint(s);
  return (
    <div className="module-shell anim-module">
      <DocTabs kind="grid" />
      {activeId && s ? (
        <>
          <Ribbon tabs={tabs} accent="var(--grid)" />
          <FormulaBar s={s} key={`fx-${activeId}`} />
          <div className="canvas-wrap grid-area">
            <GridView s={s} key={activeId} />
            <GridFind s={s} key={`find-${activeId}`} />
          </div>
          <SheetTabs s={s} />
          <GridStatus s={s} />
        </>
      ) : (
        <GridStart />
      )}
    </div>
  );
}

/** Print / PDF the active sheet as a formatted table with its own page setup. */
function usePrint(s: GridSession | undefined) {
  useEffect(() => {
    if (!s) return;
    const before = () => {
      document.getElementById('grid-print')?.remove();
      const el = document.createElement('div');
      el.id = 'grid-print';
      el.className = 'grid-print';
      el.innerHTML = sheetToPrintHtml(s.book, s.book.active);
      document.body.appendChild(el);
      let st = document.getElementById('tessera-print-page');
      if (!st) {
        st = document.createElement('style');
        st.id = 'tessera-print-page';
        document.head.appendChild(st);
      }
      st.textContent = `@media print { ${sheetPageCss(s.book, s.book.active)} }`;
      document.body.classList.add('printing-grid');
    };
    const after = () => {
      document.getElementById('grid-print')?.remove();
      document.body.classList.remove('printing-grid');
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
      after();
    };
  }, [s]);
}

// ---------------------------------------------------------------- formula bar

function FormulaBar({ s }: { s: GridSession }) {
  useTick((t) => t.n);
  useGridView((v) => v.v);
  const editing = useGridView((v) => (v.editing && v.editing.id === s.id ? v.editing : null));
  const [expanded, setExpanded] = useState(false);
  const cur = sel(s);
  const book = s.book;
  const multi = cur.range.r1 !== cur.range.r2 || cur.range.c1 !== cur.range.c2;
  const nameText = multi ? rangeA1(cur.range) : a1(cur.r, cur.c);
  const [name, setName] = useState<string | null>(null);
  const fx = useRef<HTMLTextAreaElement>(null);
  const value = editing ? editing.text : book.editText(book.active, cur.r, cur.c);

  useEffect(() => {
    if (editing?.from === 'bar' && fx.current && document.activeElement !== fx.current) {
      fx.current.focus();
      fx.current.setSelectionRange(editing.caret, editing.caret);
    }
  }, [editing?.from]); // eslint-disable-line react-hooks/exhaustive-deps

  const backToGrid = () => requestAnimationFrame(() => (document.querySelector('.grid-ime') as HTMLElement | null)?.focus({ preventScroll: true }));

  return (
    <div className="formula-bar">
      <input
        className="name-box"
        aria-label="Name box"
        title="Name box: type a cell or range (e.g. B5 or A1:C10) and press Enter"
        value={name ?? nameText}
        onFocus={(e) => {
          setName(nameText);
          const el = e.target;
          // select() also focuses: only select if the box still has focus (Enter may have left it already).
          setTimeout(() => document.activeElement === el && el.select(), 0);
        }}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => setName(null)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (!goTo(s, e.currentTarget.value)) toast('warning', 'Reference isn’t valid', 'Type a cell like B5, a range like A1:C10, or Sheet2!A1.');
            setName(null);
            backToGrid();
          } else if (e.key === 'Escape') {
            setName(null);
            backToGrid();
          }
        }}
      />
      <div className="fx-buttons">
        <button className="icon-btn" aria-label="Cancel" title="Cancel (Esc)" disabled={!editing} onMouseDown={(e) => e.preventDefault()} onClick={() => { cancelEdit(); backToGrid(); }}>
          <X size={15} />
        </button>
        <button className="icon-btn" aria-label="Enter" title="Enter" disabled={!editing} onMouseDown={(e) => e.preventDefault()} onClick={() => { commitEdit(); backToGrid(); }}>
          ✓
        </button>
        <button className="icon-btn fx-btn" aria-label="Insert function" title="Insert function (Shift+F3)" onMouseDown={(e) => e.preventDefault()} onClick={() => void runCommand('grid.insertFunction')}>
          <i>fx</i>
        </button>
      </div>
      <textarea
        ref={fx}
        className={`fx-input${expanded ? ' expanded' : ''}`}
        aria-label="Formula bar"
        spellCheck={false}
        value={value}
        readOnly={useWorkspace.getState().docs.find((d) => d.id === s.id)?.readOnly}
        onFocus={() => {
          const ed = useGridView.getState().editing;
          if (!ed) beginEdit(s, null, 'edit', 'bar');
          else if (ed.from !== 'bar') useGridView.getState().set({ editing: { ...ed, from: 'bar' } });
        }}
        onChange={(e) => {
          const ed = useGridView.getState().editing;
          if (!ed) return;
          useGridView.getState().set({ editing: { ...ed, text: e.target.value, caret: e.target.selectionStart, ref: null } });
        }}
        onSelect={(e) => {
          const ed = useGridView.getState().editing;
          const t = e.currentTarget;
          if (ed && ed.caret !== t.selectionStart) useGridView.getState().set({ editing: { ...ed, caret: t.selectionStart, ref: ed.ref && ed.ref.end === t.selectionStart ? ed.ref : null } });
        }}
        onKeyDown={(e) => {
          const ctrl = e.ctrlKey || e.metaKey;
          if (ctrl && /^[zyacvx]$/i.test(e.key)) {
            e.stopPropagation();
            return;
          }
          const ed = useGridView.getState().editing;
          if (!ed) return;
          if (e.key === 'Enter' && !e.altKey) {
            e.preventDefault();
            commitEdit(ctrl);
            if (!ctrl) moveWithin(s, e.shiftKey ? -1 : 1, 0);
            backToGrid();
          } else if (e.key === 'Enter' && e.altKey) {
            e.preventDefault();
            const t = e.currentTarget;
            const pos = t.selectionStart;
            const text = ed.text.slice(0, pos) + '\n' + ed.text.slice(t.selectionEnd);
            useGridView.getState().set({ editing: { ...ed, text, caret: pos + 1 } });
            requestAnimationFrame(() => fx.current?.setSelectionRange(pos + 1, pos + 1));
          } else if (e.key === 'Tab') {
            e.preventDefault();
            commitEdit();
            moveWithin(s, 0, e.shiftKey ? -1 : 1);
            backToGrid();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            cancelEdit();
            backToGrid();
          } else if (e.key === 'F4') {
            e.preventDefault();
            const t = toggleAbsolute(ed.text, e.currentTarget.selectionStart);
            if (t) {
              useGridView.getState().set({ editing: { ...ed, text: t.text, caret: t.caret } });
              requestAnimationFrame(() => fx.current?.setSelectionRange(t.caret, t.caret));
            }
          }
        }}
      />
      <button className="icon-btn fx-expand" aria-label={expanded ? 'Collapse formula bar' : 'Expand formula bar'} title={expanded ? 'Collapse formula bar' : 'Expand formula bar'} onClick={() => setExpanded(!expanded)}>
        {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- sheet tabs

function SheetTabs({ s }: { s: GridSession }) {
  useTick((t) => t.n);
  const book = s.book;
  const [renaming, setRenaming] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const strip = useRef<HTMLDivElement>(null);
  const focusGrid = () => {
    const go = () => {
      const ed = useGridView.getState().editing;
      const target = ed ? (ed.from === 'bar' ? '.fx-input' : '.grid-editor') : '.grid-ime';
      (document.querySelector(target) as HTMLElement | null)?.focus({ preventScroll: true });
    };
    // Now, so keys typed right after the click reach the grid, and again after React re-renders.
    go();
    requestAnimationFrame(() => {
      // Don't steal focus from a field the user has moved to in the meantime.
      const a = document.activeElement;
      if (!a || a === document.body || a.tagName === 'BUTTON' || a.closest('.sheet-tabs')) go();
    });
  };
  const activate = (i: number) => {
    if (i === book.active) return;
    const ed = useGridView.getState().editing;
    // While typing a formula, switching sheets lets you point at cells on another sheet.
    if (ed && !ed.text.startsWith('=')) commitEdit();
    book.setActive(i);
    useGridView.getState().bump();
    focusGrid();
  };
  const safe = (fn: () => void) => {
    try {
      fn();
      focusGrid();
    } catch (e) {
      toast('warning', 'Sheet not changed', errorMessage(e));
    }
  };
  const finishRename = (i: number) => {
    const name = draft.trim();
    setRenaming(null);
    if (name && name !== book.sheets[i].name) safe(() => book.renameSheet(i, name));
  };
  return (
    <div className="sheet-bar">
      <button className="icon-btn" aria-label="Scroll sheet tabs left" onClick={() => strip.current?.scrollBy({ left: -120, behavior: 'smooth' })}>
        <ChevronLeft size={15} />
      </button>
      <button className="icon-btn" aria-label="Scroll sheet tabs right" onClick={() => strip.current?.scrollBy({ left: 120, behavior: 'smooth' })}>
        <ChevronRight size={15} />
      </button>
      <div className="sheet-tabs" role="tablist" aria-label="Sheets" ref={strip}>
        {book.sheets.map((m, i) => (
          <div
            key={`${i}-${m.name}`}
            role="tab"
            aria-selected={i === book.active}
            className={`sheet-tab${i === book.active ? ' selected' : ''}`}
            onClick={() => activate(i)}
            onDoubleClick={() => {
              setDraft(m.name);
              setRenaming(i);
            }}
            onContextMenu={(e) => {
              activate(i);
              openContextMenu(e, [
                { label: 'Insert sheet', onSelect: () => safe(() => book.addSheet()) },
                { label: 'Delete', danger: true, disabled: book.sheets.length < 2, onSelect: () => void runCommand('grid.deleteSheet') },
                { label: 'Rename', onSelect: () => { setDraft(m.name); setRenaming(i); } },
                { label: 'Duplicate', onSelect: () => safe(() => book.duplicateSheet(i)) },
                { separator: true },
                { label: 'Move left', disabled: i === 0, onSelect: () => safe(() => book.moveSheet(i, i - 1)) },
                { label: 'Move right', disabled: i === book.sheets.length - 1, onSelect: () => safe(() => book.moveSheet(i, i + 1)) },
              ]);
            }}
          >
            {renaming === i ? (
              <input
                className="sheet-rename"
                aria-label="Sheet name"
                autoFocus
                value={draft}
                maxLength={31}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={() => finishRename(i)}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    finishRename(i);
                    focusGrid();
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setRenaming(null);
                    focusGrid();
                  }
                }}
                onFocus={(e) => e.target.select()}
              />
            ) : (
              m.name
            )}
          </div>
        ))}
      </div>
      <button className="icon-btn sheet-add" aria-label="New sheet" title="New sheet (Shift+F11)" onClick={() => safe(() => book.addSheet())}>
        <Plus size={16} />
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- status bar

export function selectionStats(s: GridSession) {
  const book = s.book;
  const g = book.clipToUsed(book.active, sel(s).range);
  let count = 0;
  let nums = 0;
  let sum = 0;
  let min = Infinity;
  let max = -Infinity;
  const area = (g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1);
  if (area > 200_000) return null;
  const hiddenRows = book.sheets[book.active].hiddenRows;
  const filtered = book.filteredRows(book.active);
  for (let r = g.r1; r <= g.r2; r++) {
    if (hiddenRows.has(r) || filtered.has(r)) continue;
    for (let c = g.c1; c <= g.c2; c++) {
      const v = book.value(book.active, r, c);
      if (v === null || v === undefined || v === '') continue;
      count++;
      if (typeof v === 'number') {
        nums++;
        sum += v;
        min = Math.min(min, v);
        max = Math.max(max, v);
      }
      void DetailedCellError;
    }
  }
  return { count, nums, sum, avg: nums ? sum / nums : 0, min, max };
}

function GridStatus({ s }: { s: GridSession }) {
  useTick((t) => t.n);
  useGridView((v) => v.v);
  const zoom = useGridView((v) => v.zoom);
  const editing = useGridView((v) => (v.editing ? v.editing.mode : null));
  const cur = sel(s);
  const multi = cur.range.r1 !== cur.range.r2 || cur.range.c1 !== cur.range.c2;
  const st = multi ? selectionStats(s) : null;
  const fmt = s.book.style(s.book.active, cur.r, cur.c)?.numFmt;
  const show = (v: number) => formatValue(v, fmt && !/@/.test(fmt) ? fmt : undefined).text;
  const pointMode = useGridView((v) => !!v.editing?.ref);
  const clip = useGridView((v) => v.clip);
  return (
    <StatusBar
      left={
        <>
          <span className="status-item">{editing ? (pointMode ? 'Point' : editing === 'edit' ? 'Edit' : 'Enter') : 'Ready'}</span>
          {clip && !editing && <span className="status-item muted">Select a destination and press Ctrl+V (Esc to cancel)</span>}
        </>
      }
      right={
        <>
          {st && st.count > 0 && (
            <span className="status-item grid-stats" aria-live="polite">
              {st.nums > 0 && <span>Average: {show(st.avg)}</span>}
              <span>Count: {st.count.toLocaleString()}</span>
              {st.nums > 0 && <span>Sum: {show(st.sum)}</span>}
            </span>
          )}
          <span className="status-zoom">
            <button className="icon-btn" aria-label="Zoom out" onClick={() => zoomStep(-1)}>
              −
            </button>
            <input type="range" min={10} max={400} step={10} value={Math.round(zoom)} aria-label="Zoom" onChange={(e) => useGridView.getState().set({ zoom: Number(e.target.value) })} />
            <button className="icon-btn" aria-label="Zoom in" onClick={() => zoomStep(1)}>
              +
            </button>
            <button className="zoom-label status-btn" title="Zoom to 100% (Ctrl+0)" onClick={() => zoomTo(100)}>
              {Math.round(zoom)}%
            </button>
          </span>
        </>
      }
    />
  );
}

// ---------------------------------------------------------------- find & replace

function GridFind({ s }: { s: GridSession }) {
  const mode = useGridView((v) => v.find);
  useTick((t) => t.n);
  const [query, setQuery] = useState('');
  const [repl, setRepl] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [whole, setWhole] = useState(false);
  const [values, setValues] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const book = s.book;
  const matches = useMemo(
    () => (mode && query ? book.find(book.active, query, { matchCase, wholeCell: whole, inFormulas: !values }) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mode, query, matchCase, whole, values, book, book.version, book.active],
  );
  const cur = sel(s);
  const idx = matches.findIndex((m) => m.r === cur.r && m.c === cur.c);

  useEffect(() => {
    if (!mode) return;
    setTimeout(() => {
      input.current?.focus();
      input.current?.select();
    }, 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.modal-backdrop, .popover') && !useGridView.getState().editing) {
        e.preventDefault();
        close();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!mode) return null;
  const close = () => {
    useGridView.getState().set({ find: null });
    (document.querySelector('.grid-ime') as HTMLElement | null)?.focus({ preventScroll: true });
  };
  const go = (dir: 1 | -1) => {
    if (!matches.length) {
      if (query) toast('info', 'No matches', `We couldn't find "${query}" on this sheet.`);
      return;
    }
    let i: number;
    if (idx >= 0) i = (idx + dir + matches.length) % matches.length;
    else {
      // First match after (or before) the active cell in reading order.
      const after = matches.findIndex((m) => m.r > cur.r || (m.r === cur.r && m.c > cur.c));
      i = dir > 0 ? (after < 0 ? 0 : after) : after <= 0 ? matches.length - 1 : after - 1;
    }
    const m = matches[i];
    setSel(s, { r: m.r, c: m.c, range: { r1: m.r, c1: m.c, r2: m.r, c2: m.c }, focus: { r: m.r, c: m.c } });
  };
  const replaceOne = () => {
    if (idx < 0) return go(1);
    book.replace(book.active, [matches[idx]], query, repl, matchCase);
    go(1);
  };
  const replaceAll = () => {
    const n = book.replace(book.active, matches, query, repl, matchCase);
    toast(n ? 'success' : 'info', n ? `Replaced in ${n} ${n === 1 ? 'cell' : 'cells'}` : 'Nothing to replace');
  };
  return (
    <div className="find-panel anim-drop" role="search" onKeyDown={(e) => {
      if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
        e.preventDefault();
        go(e.shiftKey ? -1 : 1);
      }
    }}>
      <div className="find-row">
        <button className="icon-btn" aria-label={mode === 'replace' ? 'Hide replace' : 'Show replace'} onClick={() => useGridView.getState().set({ find: mode === 'replace' ? 'find' : 'replace' })}>
          <ChevronRight size={15} className={mode === 'replace' ? 'rot90' : ''} />
        </button>
        <input ref={input} className="input find-input" placeholder="Find in sheet" aria-label="Find" value={query} onChange={(e) => setQuery(e.target.value)} />
        <span className="find-count" aria-live="polite">
          {query ? (matches.length ? `${idx >= 0 ? idx + 1 : '–'} of ${matches.length}` : 'No results') : ''}
        </span>
        <button className={`icon-btn opt${matchCase ? ' on' : ''}`} title="Match case" aria-pressed={matchCase} onClick={() => setMatchCase(!matchCase)}>
          Aa
        </button>
        <button className={`icon-btn opt${whole ? ' on' : ''}`} title="Match entire cell contents" aria-pressed={whole} onClick={() => setWhole(!whole)}>
          [ab]
        </button>
        <button className={`icon-btn opt${values ? ' on' : ''}`} title="Look in values (off: formulas)" aria-pressed={values} onClick={() => setValues(!values)}>
          123
        </button>
        <button className="icon-btn" aria-label="Previous match" title="Previous (Shift+Enter)" onClick={() => go(-1)}>
          <ChevronUp size={15} />
        </button>
        <button className="icon-btn" aria-label="Next match" title="Next (Enter)" onClick={() => go(1)}>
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
          <button className="btn btn-sm" disabled={!matches.length || values} title={values ? 'Turn off "Look in values" to replace' : undefined} onClick={replaceOne}>
            Replace
          </button>
          <button className="btn btn-sm" disabled={!matches.length || values} onClick={replaceAll}>
            Replace all
          </button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- start page

function GridStart() {
  const recents = useWorkspace(useShallow((s) => s.recents.filter((r) => r.kind === 'grid')));
  return (
    <div className="app-start anim-module" style={{ '--card': 'var(--grid)' } as React.CSSProperties}>
      <div className="app-start-inner">
        <h1 className="home-greeting">{greeting()}</h1>
        <h2 className="app-start-h">New</h2>
        <div className="template-row">
          <button className="template-card stagger" style={{ '--i': 0 } as React.CSSProperties} onClick={() => newDocument('grid')}>
            <span className="template-thumb">
              <span className="paper grid-paper" />
            </span>
            <span>Blank workbook</span>
          </button>
          <button className="template-card stagger" style={{ '--i': 1 } as React.CSSProperties} onClick={() => void openWithDialog('grid')}>
            <span className="template-thumb open-thumb">
              <FolderOpen size={34} strokeWidth={1.3} />
            </span>
            <span>Open…</span>
          </button>
        </div>
        <p className="muted app-start-note">Opens and saves Excel workbooks (.xlsx), CSV and tab-separated text. Legacy .xls and OpenDocument .ods are not supported.</p>
        <h2 className="app-start-h">Recent</h2>
        <div className="recents-table">
          <div className="recents-row header app-recents-row">
            <span />
            <span>Name</span>
            <span>Location</span>
            <span>Opened</span>
          </div>
          {recents.length === 0 && <div className="recents-empty">Workbooks you open or save will appear here.</div>}
          {recents.slice(0, 12).map((r, i) => (
            <button key={r.path} className="recents-row app-recents-row stagger" style={{ '--i': i + 2 } as React.CSSProperties} onClick={() => void openPath(r.path)}>
              <AppIcon kind="grid" size={20} />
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
