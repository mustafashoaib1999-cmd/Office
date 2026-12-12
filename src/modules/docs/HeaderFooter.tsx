import { useEffect, useRef, useState } from 'react';
import { getPage, setPage, usePageSetup, DEFAULT_PAGE, twipsToPx, type HeaderFooter, type PageSetup } from './pageSetup';
import { useWorkspace } from '../../state/workspace';

export const hfRequest = { id: '', kind: '' as '' | 'header' | 'footer' };

/** Ask a page's header or footer zone to start editing (used by Insert ▸ Header / Footer). */
export function editHeaderFooter(id: string, kind: 'header' | 'footer') {
  hfRequest.id = id;
  hfRequest.kind = kind;
  window.dispatchEvent(new CustomEvent('tessera-hf', { detail: { id, kind } }));
}

export function updateHeaderFooter(id: string, kind: 'header' | 'footer', hf: HeaderFooter | undefined) {
  const p: PageSetup = { ...getPage(id) };
  if (hf && hf.text.trim()) p[kind] = hf;
  else delete p[kind];
  setPage(id, p);
  useWorkspace.getState().markEdited(id);
}

export const fillFields = (t: string, page: number, pages: number) => t.replace(/\{page\}/g, String(page)).replace(/\{pages\}/g, String(pages));

/** Header or footer area in the page margin. Click to edit; fields shown as page 1. */
export function HeaderFooterZone({ id, kind, readOnly }: { id: string; kind: 'header' | 'footer'; readOnly: boolean }) {
  const page = usePageSetup((s) => s.pages[id] ?? DEFAULT_PAGE);
  const hf = page[kind];
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(hf?.text ?? '');
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent).detail;
      if (d.id === id && d.kind === kind) setEditing(true);
    };
    window.addEventListener('tessera-hf', on);
    return () => window.removeEventListener('tessera-hf', on);
  }, [id, kind]);

  useEffect(() => {
    if (editing) {
      setDraft(hf?.text ?? '');
      // Focus after the ribbon click settles; retry once in case the editor reclaimed focus.
      const f = () => input.current && document.activeElement !== input.current && input.current.focus();
      requestAnimationFrame(f);
      const t = setTimeout(f, 120);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  const margin = twipsToPx(kind === 'header' ? page.margins.top : page.margins.bottom);
  const style: React.CSSProperties = {
    left: twipsToPx(page.margins.left),
    right: twipsToPx(page.margins.right),
    [kind === 'header' ? 'top' : 'bottom']: Math.max(8, margin / 2 - 10),
    textAlign: hf?.align ?? 'center',
  };
  const commit = () => {
    updateHeaderFooter(id, kind, { text: draft, align: hf?.align ?? 'center' });
    setEditing(false);
  };

  if (editing && !readOnly) {
    return (
      <div className={`hf-zone ${kind} editing`} style={style} onMouseDown={(e) => e.stopPropagation()}>
        <span className="hf-tag">{kind === 'header' ? 'Header' : 'Footer'}</span>
        <input
          ref={input}
          autoFocus
          className="hf-input"
          value={draft}
          style={{ textAlign: hf?.align ?? 'center' }}
          aria-label={kind === 'header' ? 'Header text' : 'Footer text'}
          placeholder={'Type text. Use {page} and {pages} for page numbers.'}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
            if (e.key === 'Escape') setEditing(false);
          }}
        />
      </div>
    );
  }
  return (
    <div
      className={`hf-zone ${kind}${hf ? ' has-text' : ''}`}
      style={style}
      title={readOnly ? undefined : `Double-click to edit the ${kind}`}
      onMouseDown={(e) => e.stopPropagation()}
      onDoubleClick={() => !readOnly && setEditing(true)}
    >
      {hf ? fillFields(hf.text, 1, 1) : <span className="hf-empty">{kind === 'header' ? 'Header' : 'Footer'}</span>}
    </div>
  );
}

const cssString = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ')}"`;

/** CSS `content` value for a header/footer, using page counters for fields. */
export function hfContent(text: string): string {
  return text
    .split(/(\{page\}|\{pages\})/)
    .filter((p) => p)
    .map((p) => (p === '{page}' ? 'counter(page)' : p === '{pages}' ? 'counter(pages)' : cssString(p)))
    .join(' ');
}

/** @page rules matching the document's paper, margins and header/footer, for printing / PDF. */
export function printCss(p: PageSetup): string {
  const px = (t: number) => `${(t / 1440).toFixed(3)}in`;
  const box = (kind: 'header' | 'footer') => {
    const hf = p[kind];
    if (!hf) return '';
    const where = `${kind === 'header' ? 'top' : 'bottom'}-${hf.align === 'center' ? 'center' : hf.align}`;
    return `@${where} { content: ${hfContent(hf.text)}; font: 10pt Calibri, Carlito, Arial, sans-serif; color: #444; }`;
  };
  return `@page { size: ${px(p.width)} ${px(p.height)}; margin: ${px(p.margins.top)} ${px(p.margins.right)} ${px(p.margins.bottom)} ${px(p.margins.left)}; ${box('header')} ${box('footer')} }`;
}
