import {
  Bold, Italic, Underline, Strikethrough, Subscript, Superscript, Eraser, Baseline, Highlighter,
  AlignLeft, AlignCenter, AlignRight, AlignJustify, List, ListOrdered, IndentDecrease, IndentIncrease,
  Undo2, Redo2, Scissors, Copy, ClipboardPaste, TextSelect, Link, Minus, CalendarClock, Quote,
  Table, Image, Shapes, Omega, Sigma, PanelTop, PanelBottom, Hash, FileX2, TextCursorInput,
  Columns2, Ruler, ListTree, BookMarked, Footprints, SpellCheck, MessageSquarePlus,
  GitCompareArrows, Lock, ZoomIn, ZoomOut, Scan, BookOpen, Search, Replace, Type, CaseSensitive, Paintbrush,
  SquareDashed, Droplets, Code, MoveVertical, FileDown, Mail, LibraryBig,
} from 'lucide-react';
import type { Editor } from '@tiptap/core';
import { registerCommands, type Command } from '../../services/commands';
import { activeEditor } from './registry';
import { useDocsView } from './viewState';
import { promptDialog, showDialog, toast } from '../../state/ui';
import { bumpFontSize } from './extensions';
import { platform } from '../../platform';
import { basename, extname } from '../../core/path';
import { imageSize } from './docx/imageSize';
import { getPage } from './pageSetup';
import { useWorkspace } from '../../state/workspace';
import {
  BetweenHorizontalStart, BetweenHorizontalEnd, BetweenVerticalStart, BetweenVerticalEnd, Rows3, Columns3, TableCellsMerge,
  TableCellsSplit, Trash2, PanelTopDashed,
} from 'lucide-react';

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const IMAGE_MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp' };

function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Pick image files and insert them at the cursor, scaled to fit the page width. */
export async function insertPictures(e: Editor) {
  const paths = await platform().openDialog({
    title: 'Insert picture',
    multiple: true,
    filters: [{ name: 'Images', extensions: Object.keys(IMAGE_MIME) }],
  });
  if (!paths) return;
  const id = useWorkspace.getState().activeByKind.docs!;
  const page = getPage(id);
  const maxW = (page.width - page.margins.left - page.margins.right) / 15;
  for (const path of paths) {
    try {
      const bytes = await platform().readFile(path);
      if (bytes.length > MAX_IMAGE_BYTES) throw new Error('Pictures larger than 25 MB are not supported.');
      const info = imageSize(bytes);
      if (!info) throw new Error('This file is not a PNG, JPEG, GIF or BMP image.');
      const scale = Math.min(1, maxW / info.width);
      e.chain().focus().insertContent({
        type: 'image',
        attrs: {
          src: `data:${IMAGE_MIME[extname(path)] ?? 'image/png'};base64,${toBase64(bytes)}`,
          alt: basename(path),
          width: Math.round(info.width * scale),
          height: Math.round(info.height * scale),
        },
      }).run();
    } catch (err) {
      toast('error', `Couldn't insert ${basename(path)}`, err instanceof Error ? err.message : String(err));
    }
  }
}

export const inTable = () => !!activeEditor()?.isActive('table');

const ed = () => activeEditor();
const editable = () => {
  const e = ed();
  return !!e && e.isEditable;
};
const chain = () => ed()!.chain().focus();

function cmd(
  id: string,
  label: string,
  icon: Command['icon'],
  run: (e: Editor) => unknown,
  extra: Partial<Command> = {},
): Command {
  return {
    id,
    label,
    icon,
    category: 'Docs',
    modules: ['docs'],
    globalShortcut: false,
    enabled: editable,
    run: () => {
      const e = ed();
      if (e) run(e);
    },
    ...extra,
  };
}

function planned(id: string, label: string, icon: Command['icon'], phase: number, description?: string): Command {
  return { id, label, icon, category: 'Docs', modules: ['docs'], plannedPhase: phase, description, run: () => {} };
}

function changeCase(e: Editor, mode: 'upper' | 'lower' | 'title' | 'sentence') {
  const { from, to, empty } = e.state.selection;
  if (empty) {
    toast('info', 'Select some text first');
    return;
  }
  const tr = e.state.tr;
  e.state.doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isText || !node.text) return;
    const start = Math.max(from, pos);
    const end = Math.min(to, pos + node.text.length);
    const slice = node.text.slice(start - pos, end - pos);
    let out = slice;
    if (mode === 'upper') out = slice.toUpperCase();
    else if (mode === 'lower') out = slice.toLowerCase();
    else if (mode === 'title') out = slice.toLowerCase().replace(/(^|\s)(\p{L})/gu, (_m, a, b) => a + b.toUpperCase());
    else out = slice.toLowerCase().replace(/(^\s*|[.!?]\s+)(\p{L})/gu, (_m, a, b) => a + b.toUpperCase());
    if (out !== slice) tr.insertText(out, start, end);
  });
  e.view.dispatch(tr);
}

export function wordStats(e: Editor) {
  const text = e.state.doc.textBetween(0, e.state.doc.content.size, '\n', ' ');
  const words = (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length;
  const chars = text.replace(/\n/g, '').length;
  const charsNoSpaces = text.replace(/\s/g, '').length;
  let paragraphs = 0;
  e.state.doc.descendants((n) => {
    if (n.isTextblock && n.textContent.trim()) paragraphs++;
  });
  return { words, chars, charsNoSpaces, paragraphs };
}

export function registerDocsCommands(): () => void {
  const view = useDocsView.getState;
  const list: Command[] = [
    cmd('edit.undo', 'Undo', Undo2, () => chain().undo().run(), { shortcut: 'Ctrl+Z', enabled: () => editable() && ed()!.can().undo() }),
    cmd('edit.redo', 'Redo', Redo2, () => chain().redo().run(), { shortcut: 'Ctrl+Y', enabled: () => editable() && ed()!.can().redo() }),
    cmd('edit.cut', 'Cut', Scissors, () => document.execCommand('cut'), { shortcut: 'Ctrl+X' }),
    cmd('edit.copy', 'Copy', Copy, () => document.execCommand('copy'), { shortcut: 'Ctrl+C', enabled: () => !!ed() }),
    cmd(
      'edit.paste',
      'Paste',
      ClipboardPaste,
      async (e) => {
        try {
          const text = await navigator.clipboard.readText();
          e.chain().focus().insertContent(text.replace(/\r\n?/g, '\n').split('\n').map((l) => ({ type: 'paragraph', content: l ? [{ type: 'text', text: l }] : [] }))).run();
        } catch {
          toast('info', 'Use Ctrl+V to paste', 'The clipboard button needs clipboard permission on this system; the keyboard shortcut always works.');
        }
      },
      { shortcut: 'Ctrl+V' },
    ),
    cmd('edit.selectAll', 'Select all', TextSelect, () => chain().selectAll().run(), { shortcut: 'Ctrl+A' }),

    cmd('docs.bold', 'Bold', Bold, () => chain().toggleBold().run(), { shortcut: 'Ctrl+B', active: () => !!ed()?.isActive('bold') }),
    cmd('docs.italic', 'Italic', Italic, () => chain().toggleItalic().run(), { shortcut: 'Ctrl+I', active: () => !!ed()?.isActive('italic') }),
    cmd('docs.underline', 'Underline', Underline, () => chain().toggleUnderline().run(), { shortcut: 'Ctrl+U', active: () => !!ed()?.isActive('underline') }),
    cmd('docs.strike', 'Strikethrough', Strikethrough, () => chain().toggleStrike().run(), { active: () => !!ed()?.isActive('strike') }),
    cmd('docs.subscript', 'Subscript', Subscript, () => chain().unsetSuperscript().toggleSubscript().run(), { shortcut: 'Ctrl+=', active: () => !!ed()?.isActive('subscript') }),
    cmd('docs.superscript', 'Superscript', Superscript, () => chain().unsetSubscript().toggleSuperscript().run(), { shortcut: 'Ctrl+Shift+=', active: () => !!ed()?.isActive('superscript') }),
    cmd('docs.clearFormatting', 'Clear formatting', Eraser, () => chain().unsetAllMarks().clearNodes().run(), { shortcut: 'Ctrl+Space', description: 'Remove all formatting from the selection.' }),
    cmd('docs.growFont', 'Increase font size', Type, (e) => bumpFontSize(e, 1), { shortcut: 'Ctrl+]' }),
    cmd('docs.shrinkFont', 'Decrease font size', Type, (e) => bumpFontSize(e, -1), { shortcut: 'Ctrl+[' }),
    cmd('docs.caseUpper', 'UPPERCASE', CaseSensitive, (e) => changeCase(e, 'upper')),
    cmd('docs.caseLower', 'lowercase', CaseSensitive, (e) => changeCase(e, 'lower')),
    cmd('docs.caseTitle', 'Capitalize Each Word', CaseSensitive, (e) => changeCase(e, 'title')),
    cmd('docs.caseSentence', 'Sentence case.', CaseSensitive, (e) => changeCase(e, 'sentence')),
    cmd('docs.fontColor', 'Font colour', Baseline, () => chain().setColor(view().fontColor).run(), { description: 'Apply the last-used font colour.' }),
    cmd('docs.highlight', 'Text highlight colour', Highlighter, () => chain().toggleHighlight({ color: view().highlight }).run(), { active: () => !!ed()?.isActive('highlight') }),

    cmd('docs.alignLeft', 'Align left', AlignLeft, () => chain().setTextAlign('left').run(), { shortcut: 'Ctrl+L', active: () => !!ed()?.isActive({ textAlign: 'left' }) }),
    cmd('docs.alignCenter', 'Center', AlignCenter, () => chain().setTextAlign('center').run(), { shortcut: 'Ctrl+E', active: () => !!ed()?.isActive({ textAlign: 'center' }) }),
    cmd('docs.alignRight', 'Align right', AlignRight, () => chain().setTextAlign('right').run(), { shortcut: 'Ctrl+R', active: () => !!ed()?.isActive({ textAlign: 'right' }) }),
    cmd('docs.alignJustify', 'Justify', AlignJustify, () => chain().setTextAlign('justify').run(), { shortcut: 'Ctrl+J', active: () => !!ed()?.isActive({ textAlign: 'justify' }) }),
    cmd('docs.bullets', 'Bullets', List, () => chain().toggleBulletList().run(), { active: () => !!ed()?.isActive('bulletList') }),
    cmd('docs.numbering', 'Numbering', ListOrdered, () => chain().toggleOrderedList().run(), { active: () => !!ed()?.isActive('orderedList') }),
    cmd('docs.outdent', 'Decrease indent', IndentDecrease, () => chain().liftListItem('listItem').run(), { enabled: () => editable() && ed()!.can().liftListItem('listItem') }),
    cmd('docs.indent', 'Increase indent', IndentIncrease, () => chain().sinkListItem('listItem').run(), { enabled: () => editable() && ed()!.can().sinkListItem('listItem'), description: 'Indents list items. Paragraph indentation arrives with page layout in Phase 2.' }),
    cmd('docs.quote', 'Quote', Quote, () => chain().toggleBlockquote().run(), { active: () => !!ed()?.isActive('blockquote') }),
    cmd('docs.codeBlock', 'Code block', Code, () => chain().toggleCodeBlock().run(), { active: () => !!ed()?.isActive('codeBlock') }),

    cmd(
      'docs.link',
      'Link',
      Link,
      async (e) => {
        const prev = (e.getAttributes('link').href as string | undefined) ?? 'https://';
        const url = await promptDialog('Insert link', 'Address', prev);
        if (url === null) return;
        if (!url || url === 'https://') e.chain().focus().extendMarkRange('link').unsetLink().run();
        else if (!/^(https?:|mailto:)/i.test(url)) toast('warning', 'Only web and e-mail links are allowed');
        else e.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
      },
      { shortcut: 'Ctrl+K', globalShortcut: true, active: () => !!ed()?.isActive('link') },
    ),
    cmd('docs.hr', 'Horizontal line', Minus, () => chain().setHorizontalRule().run()),
    cmd('docs.dateTime', 'Date & time', CalendarClock, () => chain().insertContent(new Date().toLocaleString()).run(), { description: 'Insert the current date and time.' }),

    cmd(
      'docs.wordCount',
      'Word count',
      Sigma,
      (e) => {
        const s = wordStats(e);
        void showDialog({
          title: 'Word count',
          message: (
            <dl className="props">
              <dt>Words</dt>
              <dd>{s.words.toLocaleString()}</dd>
              <dt>Characters (no spaces)</dt>
              <dd>{s.charsNoSpaces.toLocaleString()}</dd>
              <dt>Characters (with spaces)</dt>
              <dd>{s.chars.toLocaleString()}</dd>
              <dt>Paragraphs</dt>
              <dd>{s.paragraphs.toLocaleString()}</dd>
            </dl>
          ),
          buttons: [{ label: 'Close', value: 'ok', primary: true }],
        });
      },
      { enabled: () => !!ed() },
    ),
    cmd(
      'docs.spellcheck',
      'Spelling (system)',
      SpellCheck,
      (e) => {
        const on = !view().spellcheck;
        view().set({ spellcheck: on });
        e.view.dom.setAttribute('spellcheck', String(on));
      },
      { enabled: () => !!ed(), active: () => view().spellcheck, description: 'Underline misspellings using the system spell checker. A built-in Hunspell checker arrives in Phase 2.' },
    ),
    cmd('docs.zoomIn', 'Zoom in', ZoomIn, () => view().zoomBy(10), { shortcut: 'Ctrl+Plus', globalShortcut: true, enabled: () => !!ed() }),
    cmd('docs.zoomOut', 'Zoom out', ZoomOut, () => view().zoomBy(-10), { shortcut: 'Ctrl+Minus', globalShortcut: true, enabled: () => !!ed() }),
    cmd('docs.zoom100', '100%', Scan, () => view().set({ zoom: 100 }), { shortcut: 'Ctrl+0', globalShortcut: true, enabled: () => !!ed() }),
    cmd(
      'docs.readMode',
      'Read mode',
      BookOpen,
      (e) => {
        const on = e.isEditable;
        e.setEditable(!on);
        view().set({ readMode: on });
        toast('info', on ? 'Read mode on' : 'Editing enabled');
      },
      { enabled: () => !!ed(), active: () => view().readMode, description: 'Make the document read-only while you read.' },
    ),

    cmd('docs.ruler', 'Ruler', Ruler, () => view().set({ ruler: !view().ruler }), {
      enabled: () => !!ed(),
      active: () => view().ruler,
      description: 'Show the ruler above the page to see margins and measurements.',
    }),

    cmd('docs.table', 'Table', Table, () => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(), { description: 'Insert a table. Use the arrow for a size picker.' }),
    cmd('docs.picture', 'Pictures', Image, (e) => insertPictures(e), { description: 'Insert pictures from this computer (PNG, JPEG, GIF, BMP).' }),
    cmd('docs.pageBreak', 'Page break', FileX2, () => chain().insertContent({ type: 'pageBreak' }).run(), { shortcut: 'Ctrl+Enter', description: 'Start the next content on a new page.' }),
    cmd('docs.rowAbove', 'Insert above', BetweenHorizontalStart, () => chain().addRowBefore().run(), { enabled: () => editable() && inTable() }),
    cmd('docs.rowBelow', 'Insert below', BetweenHorizontalEnd, () => chain().addRowAfter().run(), { enabled: () => editable() && inTable() }),
    cmd('docs.colLeft', 'Insert left', BetweenVerticalStart, () => chain().addColumnBefore().run(), { enabled: () => editable() && inTable() }),
    cmd('docs.colRight', 'Insert right', BetweenVerticalEnd, () => chain().addColumnAfter().run(), { enabled: () => editable() && inTable() }),
    cmd('docs.deleteRow', 'Delete rows', Rows3, () => chain().deleteRow().run(), { enabled: () => editable() && inTable() }),
    cmd('docs.deleteCol', 'Delete columns', Columns3, () => chain().deleteColumn().run(), { enabled: () => editable() && inTable() }),
    cmd('docs.deleteTable', 'Delete table', Trash2, () => chain().deleteTable().run(), { enabled: () => editable() && inTable() }),
    cmd('docs.mergeCells', 'Merge cells', TableCellsMerge, () => chain().mergeCells().run(), { enabled: () => editable() && inTable() && ed()!.can().mergeCells(), description: 'Select several cells by dragging, then merge them.' }),
    cmd('docs.splitCell', 'Split cell', TableCellsSplit, () => chain().splitCell().run(), { enabled: () => editable() && inTable() && ed()!.can().splitCell() }),
    cmd('docs.headerRow', 'Header row', PanelTopDashed, () => chain().toggleHeaderRow().run(), { enabled: () => editable() && inTable() }),
    cmd(
      'docs.cellShading',
      'Cell shading',
      Droplets,
      () => chain().setCellAttribute('backgroundColor', view().cellShading).run(),
      { enabled: () => editable() && inTable(), description: 'Fill the selected cells with the last-used colour.' },
    ),

    // Planned features — shown disabled with the phase they arrive in.
    planned('docs.find', 'Find', Search, 2),
    planned('docs.replace', 'Replace', Replace, 2),
    planned('docs.formatPainter', 'Format painter', Paintbrush, 2),
    planned('docs.lineSpacing', 'Line & paragraph spacing', MoveVertical, 2),
    planned('docs.borders', 'Borders', SquareDashed, 2),
    planned('docs.shading', 'Shading', Droplets, 2),
    planned('docs.shapes', 'Shapes', Shapes, 2),
    planned('docs.symbol', 'Symbol', Omega, 2),
    planned('docs.equation', 'Equation', Sigma, 6),
    planned('docs.header', 'Header', PanelTop, 2),
    planned('docs.footer', 'Footer', PanelBottom, 2),
    planned('docs.pageNumber', 'Page number', Hash, 2),
    planned('docs.textBox', 'Text box', TextCursorInput, 2),
    planned('docs.columns', 'Columns', Columns2, 2),
    planned('docs.watermark', 'Watermark', Droplets, 2),
    planned('docs.toc', 'Table of contents', ListTree, 6),
    planned('docs.footnote', 'Insert footnote', Footprints, 6),
    planned('docs.citation', 'Insert citation', BookMarked, 6),
    planned('docs.bibliography', 'Bibliography', LibraryBig, 6),
    planned('docs.comment', 'New comment', MessageSquarePlus, 6),
    planned('docs.trackChanges', 'Track changes', GitCompareArrows, 6),
    planned('docs.protect', 'Restrict editing', Lock, 6),
    planned('docs.exportPdf', 'Export to PDF', FileDown, 2),
    planned('docs.mailMerge', 'Mail merge', Mail, 6),
  ];
  return registerCommands(list);
}
