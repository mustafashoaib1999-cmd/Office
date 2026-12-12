import { Extension } from '@tiptap/core';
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
    CharacterCount,
    Placeholder.configure({ placeholder: 'Start typing…' }),
    OfficeKeys,
  ];
}
