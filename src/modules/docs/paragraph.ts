import { Extension } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { Plugin, PluginKey, TextSelection, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as PMNode } from '@tiptap/pm/model';

/** Paragraph formatting stored on paragraphs and headings. Lengths in px, spacing in pt. */
export interface ParaFormat {
  indentLeft: number | null;
  indentRight: number | null;
  /** Positive = first-line indent, negative = hanging indent. */
  firstLine: number | null;
  spaceBefore: number | null;
  spaceAfter: number | null;
  shading: string | null;
  border: boolean | null;
}

const num = (v: string | null | undefined) => {
  if (v == null || v === '') return null;
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : null;
};

export const ParagraphFormat = Extension.create({
  name: 'paragraphFormat',
  addGlobalAttributes() {
    const attr = (key: string, parse: (el: HTMLElement) => unknown) => ({
      [key]: { default: null, parseHTML: parse, renderHTML: () => ({}) },
    });
    return [
      {
        types: ['paragraph', 'heading'],
        attributes: {
          ...attr('indentLeft', (el) => num(el.dataset.indL)),
          ...attr('indentRight', (el) => num(el.dataset.indR)),
          ...attr('firstLine', (el) => num(el.dataset.first)),
          ...attr('spaceBefore', (el) => num(el.dataset.before)),
          ...attr('spaceAfter', (el) => num(el.dataset.after)),
          ...attr('shading', (el) => el.dataset.shading || null),
          ...attr('border', (el) => (el.dataset.border === 'box' ? true : null)),
          toc: { default: null, parseHTML: (el: HTMLElement) => el.dataset.toc || null, renderHTML: (a: Record<string, unknown>) => (a.toc ? { 'data-toc': String(a.toc) } : {}) },
          // One renderer for all of them so the style string is built in one place.
          paraStyle: {
            default: null,
            parseHTML: () => null,
            renderHTML: (a: Record<string, unknown>) => paraRender(a as unknown as ParaFormat),
          },
        },
      },
    ];
  },
});

export function paraRender(a: ParaFormat): Record<string, string> {
  const style: string[] = [];
  const data: Record<string, string> = {};
  if (a.indentLeft) (style.push(`margin-left:${a.indentLeft}px`), (data['data-ind-l'] = String(a.indentLeft)));
  if (a.indentRight) (style.push(`margin-right:${a.indentRight}px`), (data['data-ind-r'] = String(a.indentRight)));
  if (a.firstLine) (style.push(`text-indent:${a.firstLine}px`), (data['data-first'] = String(a.firstLine)));
  if (a.spaceBefore != null) (style.push(`margin-top:${a.spaceBefore}pt`), (data['data-before'] = String(a.spaceBefore)));
  if (a.spaceAfter != null) (style.push(`margin-bottom:${a.spaceAfter}pt`), (data['data-after'] = String(a.spaceAfter)));
  if (a.shading) (style.push(`background-color:${a.shading}`), (data['data-shading'] = a.shading));
  if (a.border) (style.push('border:1px solid #444;padding:2pt 4pt'), (data['data-border'] = 'box'));
  return style.length ? { ...data, style: style.join(';') } : {};
}

// ---------------------------------------------------------------- search

export interface SearchState {
  query: string;
  matchCase: boolean;
  wholeWord: boolean;
  matches: { from: number; to: number }[];
  current: number;
  deco: DecorationSet;
}

export const searchKey = new PluginKey<SearchState>('docsSearch');

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Find all matches of `query` in text blocks. Matches never span paragraphs. */
export function findMatches(doc: PMNode, query: string, matchCase = false, wholeWord = false) {
  const out: { from: number; to: number }[] = [];
  if (!query) return out;
  const body = escapeRe(query);
  const re = new RegExp(wholeWord ? `(?<![\\p{L}\\p{N}_])${body}(?![\\p{L}\\p{N}_])` : body, matchCase ? 'gu' : 'giu');
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    // Map text offsets back to positions, skipping non-text inline nodes.
    let text = '';
    const map: number[] = [];
    node.forEach((child, offset) => {
      if (child.isText) {
        for (let i = 0; i < child.text!.length; i++) map.push(pos + 1 + offset + i);
        text += child.text;
      } else {
        map.push(-1);
        text += '￼';
      }
    });
    for (const m of text.matchAll(re)) {
      if (!m[0].length) continue;
      const a = map[m.index!];
      const b = map[m.index! + m[0].length - 1];
      if (a >= 0 && b >= 0) out.push({ from: a, to: b + 1 });
    }
    return false;
  });
  return out;
}

function build(state: EditorState, query: string, matchCase: boolean, wholeWord: boolean, current: number): SearchState {
  const matches = findMatches(state.doc, query, matchCase, wholeWord);
  const cur = matches.length ? Math.min(Math.max(current, 0), matches.length - 1) : -1;
  const deco = DecorationSet.create(
    state.doc,
    matches.map((m, i) => Decoration.inline(m.from, m.to, { class: i === cur ? 'search-hit current' : 'search-hit' })),
  );
  return { query, matchCase, wholeWord, matches, current: cur, deco };
}

export const Search = Extension.create({
  name: 'docsSearch',
  addProseMirrorPlugins() {
    return [
      new Plugin<SearchState>({
        key: searchKey,
        state: {
          init: (_, state) => build(state, '', false, false, 0),
          apply(tr, prev, _old, state) {
            const meta = tr.getMeta(searchKey) as Partial<SearchState> | undefined;
            if (meta) {
              return build(state, meta.query ?? prev.query, meta.matchCase ?? prev.matchCase, meta.wholeWord ?? prev.wholeWord, meta.current ?? prev.current);
            }
            if (tr.docChanged && prev.query) return build(state, prev.query, prev.matchCase, prev.wholeWord, prev.current);
            return prev;
          },
        },
        props: { decorations: (state) => searchKey.getState(state)?.deco },
      }),
    ];
  },
});

type View = import('@tiptap/pm/view').EditorView;

export function setSearch(view: View, p: Partial<SearchState>) {
  view.dispatch(view.state.tr.setMeta(searchKey, p));
}

/** Move to the next/previous match after the cursor and select it. */
export function gotoMatch(view: View, dir: 1 | -1): boolean {
  const s = searchKey.getState(view.state);
  if (!s || !s.matches.length) return false;
  const head = view.state.selection.from;
  let idx: number;
  if (dir === 1) {
    idx = s.matches.findIndex((m) => m.from > head || (m.from === head && view.state.selection.empty));
    if (s.current >= 0 && s.matches[s.current].from === head && !view.state.selection.empty) idx = s.current + 1;
    if (idx < 0 || idx >= s.matches.length) idx = 0;
  } else {
    idx = -1;
    for (let i = s.matches.length - 1; i >= 0; i--) if (s.matches[i].from < head) { idx = i; break; }
    if (idx < 0) idx = s.matches.length - 1;
  }
  const m = s.matches[idx];
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, m.from, m.to)).setMeta(searchKey, { current: idx }).scrollIntoView());
  return true;
}

/** Replace the current match (if the selection is on one) and move to the next. */
export function replaceCurrent(view: View, replacement: string): boolean {
  const s = searchKey.getState(view.state);
  if (!s || !s.matches.length) return false;
  const { from, to } = view.state.selection;
  const hit = s.matches.find((m) => m.from === from && m.to === to);
  if (!hit) return gotoMatch(view, 1);
  const tr = view.state.tr;
  if (replacement) tr.insertText(replacement, hit.from, hit.to);
  else tr.delete(hit.from, hit.to);
  view.dispatch(tr);
  gotoMatch(view, 1);
  return true;
}

/** Replace every match in one undoable step. Returns the count. */
export function replaceAll(view: View, replacement: string): number {
  const s = searchKey.getState(view.state);
  if (!s || !s.matches.length) return 0;
  // Its own undo step, even right after typing.
  const tr = closeHistory(view.state.tr);
  for (let i = s.matches.length - 1; i >= 0; i--) {
    const m = s.matches[i];
    if (replacement) tr.insertText(replacement, m.from, m.to);
    else tr.delete(m.from, m.to);
  }
  view.dispatch(tr);
  return s.matches.length;
}
