import { SmoothCaret } from './smoothCaret';
import { ParagraphFormat, Search } from './paragraph';
import { FormatPainter } from './formatPainter';
import { Extension, Node, mergeAttributes } from '@tiptap/core';
import { TableKit, TableCell, TableHeader } from '@tiptap/extension-table';
import Image from '@tiptap/extension-image';
import StarterKit from '@tiptap/starter-kit';
import TextAlign from '@tiptap/extension-text-align';
import { TextStyle, Color, FontFamily, FontSize, LineHeight } from '@tiptap/extension-text-style';
import Highlight from '@tiptap/extension-highlight';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import { CharacterCount, Placeholder } from '@tiptap/extensions';

/** Office-style shortcuts that TipTap does not provide out of the box. */
const OfficeKeys = Extension.create({
  name: 'officeKeys',
  addKeyboardShortcuts() {
    return {
      'Mod-y': () => this.editor.commands.redo(),
      'Mod-e': () => this.editor.commands.setTextAlign('center'),
      'Mod-l': () => this.editor.commands.setTextAlign('left'),
      'Mod-r': () => this.editor.commands.setTextAlign('right'),
      'Mod-j': () => this.editor.commands.setTextAlign('justify'),
      'Mod-=': () => this.editor.chain().toggleSubscript().run(),
      'Mod-Shift-=': () => this.editor.chain().toggleSuperscript().run(),
      'Mod-Space': () => this.editor.chain().unsetAllMarks().run(),
      'Mod-]': () => bumpFontSize(this.editor, 1),
      'Mod-[': () => bumpFontSize(this.editor, -1),
    };
  },
});

/** Manual page break. Rendered as a dashed divider until pagination lands; exported to DOCX as a real break. */
export const PageBreak = Node.create({
  name: 'pageBreak',
  group: 'block',
  atom: true,
  selectable: true,
  parseHTML() {
    return [{ tag: 'div[data-page-break]' }, { tag: 'hr[data-page-break]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-page-break': '', class: 'page-break', style: 'page-break-after: always; break-after: page' })];
  },
  addKeyboardShortcuts() {
    return { 'Mod-Enter': () => this.editor.commands.insertContent({ type: 'pageBreak' }) };
  },
});

const shading = {
  backgroundColor: {
    default: null,
    parseHTML: (el: HTMLElement) => el.getAttribute('data-bg') || el.style.backgroundColor || null,
    renderHTML: (a: Record<string, unknown>) =>
      a.backgroundColor ? { 'data-bg': a.backgroundColor, style: `background-color: ${a.backgroundColor}` } : {},
  },
};
export const ShadedCell = TableCell.extend({ addAttributes() { return { ...this.parent?.(), ...shading }; } });
export const ShadedHeader = TableHeader.extend({ addAttributes() { return { ...this.parent?.(), ...shading }; } });

/** Inline image with explicit pixel size (kept on DOCX round-trips). */
export const DocImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: { default: null, parseHTML: (el) => Number(el.getAttribute('width')) || null, renderHTML: (a) => (a.width ? { width: a.width } : {}) },
      height: { default: null, parseHTML: (el) => Number(el.getAttribute('height')) || null, renderHTML: (a) => (a.height ? { height: a.height } : {}) },
    };
  },
}).configure({ inline: true, allowBase64: true });

export const FONT_SIZES = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function bumpFontSize(editor: any, dir: 1 | -1): boolean {
  const cur = parseFloat(editor.getAttributes('textStyle').fontSize ?? '11') || 11;
  const next =
    dir > 0 ? FONT_SIZES.find((s) => s > cur) ?? cur + 10 : [...FONT_SIZES].reverse().find((s) => s < cur) ?? Math.max(1, cur - 1);
  return editor.chain().focus().setFontSize(`${next}pt`).run();
}

export function docsExtensions() {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3, 4] },
      link: { openOnClick: false, autolink: true, protocols: ['http', 'https', 'mailto'] },
    }),
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    TextStyle,
    Color,
    FontFamily,
    FontSize,
    LineHeight.configure({ types: ['paragraph', 'heading'] }),
    Highlight.configure({ multicolor: true }),
    Subscript,
    Superscript,
    TableKit.configure({ table: { resizable: true, cellMinWidth: 40 }, tableCell: false, tableHeader: false }),
    ShadedCell,
    ShadedHeader,
    DocImage,
    PageBreak,
    CharacterCount,
    Placeholder.configure({ placeholder: 'Start typing…' }),
    OfficeKeys,
    SmoothCaret,
    ParagraphFormat,
    Search,
    FormatPainter,
  ];
}
