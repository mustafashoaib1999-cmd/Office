import { describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import { docsExtensions } from './extensions';
import { findMatches, gotoMatch, replaceAll, replaceCurrent, searchKey, setSearch } from './paragraph';
import { copyFormat, applyFormat } from './formatPainter';
import { hfContent, printCss } from './HeaderFooter';
import { DEFAULT_PAGE } from './pageSetup';
import { insertToc, indentBy } from './moreCommands';
import { TextSelection } from '@tiptap/pm/state';

const mk = (html: string) => new Editor({ extensions: docsExtensions(), content: html });

describe('find & replace', () => {
  it('finds case-insensitively, by whole word, and across marks', () => {
    const e = mk('<p>Cat <b>ca</b>t concat</p><p>CAT</p>');
    expect(findMatches(e.state.doc, 'cat').length).toBe(4);
    expect(findMatches(e.state.doc, 'cat', true).length).toBe(2);
    expect(findMatches(e.state.doc, 'cat', false, true).length).toBe(3);
  });
  it('steps through matches and replaces one or all in one undo step', () => {
    const e = mk('<p>a cat and a cat</p><p>cat</p>');
    setSearch(e.view, { query: 'cat' });
    expect(searchKey.getState(e.state)!.matches.length).toBe(3);
    gotoMatch(e.view, 1);
    expect(e.state.doc.textBetween(e.state.selection.from, e.state.selection.to)).toBe('cat');
    replaceCurrent(e.view, 'dog');
    expect(e.getText()).toContain('a dog and a cat');
    expect(replaceAll(e.view, 'bird')).toBe(2);
    expect(e.getText()).toBe('a dog and a bird\n\nbird');
    e.commands.undo();
    expect(e.getText()).toBe('a dog and a cat\n\ncat');
  });
});

describe('paragraph formatting', () => {
  it('renders and re-parses indent and spacing attributes', () => {
    const e = mk('<p>x</p>');
    e.commands.updateAttributes('paragraph', { indentLeft: 48, spaceAfter: 12, shading: '#EEEEEE' });
    const html = e.getHTML().replace(/: /g, ':');
    expect(html).toContain('margin-left:48px');
    expect(html).toContain('data-shading="#EEEEEE"');
    const e2 = mk(html);
    expect(e2.state.doc.firstChild!.attrs).toMatchObject({ indentLeft: 48, spaceAfter: 12, shading: '#EEEEEE' });
  });
  it('indents plain paragraphs by half an inch', () => {
    const e = mk('<p>x</p>');
    indentBy(e, 1);
    indentBy(e, 1);
    expect(e.state.doc.firstChild!.attrs.indentLeft).toBe(96);
    indentBy(e, -1);
    expect(e.state.doc.firstChild!.attrs.indentLeft).toBe(48);
  });
});

describe('format painter', () => {
  it('copies bold + alignment onto another selection', () => {
    const e = mk('<p style="text-align:center"><strong>src</strong></p><p>target text</p>');
    e.commands.setTextSelection(2);
    copyFormat(e);
    const p2 = e.state.doc.child(0).nodeSize;
    e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, p2 + 1, p2 + 7)));
    expect(applyFormat(e)).toBe(true);
    expect(e.state.doc.child(1).attrs.textAlign).toBe('center');
    expect(e.state.doc.child(1).firstChild!.marks.map((m) => m.type.name)).toContain('bold');
  });
});

describe('table of contents', () => {
  it('lists headings and refreshes in place', () => {
    const e = mk('<p>intro</p><h2>One</h2><h3>Sub</h3>');
    e.commands.setTextSelection(1);
    insertToc(e);
    const toc = () => e.state.doc.content.content.filter((n) => n.attrs.toc).map((n) => n.textContent);
    expect(toc()).toEqual(['Contents', 'One', 'Sub']);
    e.commands.setTextSelection(e.state.doc.content.size - 1);
    e.commands.insertContent('<h2>Two</h2>');
    insertToc(e);
    expect(toc()).toEqual(['Contents', 'One', 'Sub', 'Two']);
  });
});

describe('print css', () => {
  it('uses page counters for header/footer fields', () => {
    expect(hfContent('Page {page} of {pages}')).toBe('"Page " counter(page) " of " counter(pages)');
    const css = printCss({ ...DEFAULT_PAGE, footer: { text: 'p{page}', align: 'right' } });
    expect(css).toContain('size: 8.500in 11.000in');
    expect(css).toContain('@bottom-right { content: "p" counter(page)');
  });
});
