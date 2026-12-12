import { Extension, type Editor } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { useDocsView } from './viewState';
import { bumpTick } from '../../state/tick';

const PARA_KEYS = ['textAlign', 'lineHeight', 'indentLeft', 'indentRight', 'firstLine', 'spaceBefore', 'spaceAfter', 'shading', 'border'];

/** Copy character + paragraph formatting at the cursor (Format Painter, step 1). */
export function copyFormat(editor: Editor) {
  const { $from } = editor.state.selection;
  const marks = (editor.state.storedMarks ?? $from.marks()).map((m) => ({ type: m.type.name, attrs: { ...m.attrs } }));
  const para: Record<string, unknown> = {};
  const parent = $from.parent;
  for (const k of PARA_KEYS) if (k in parent.attrs) para[k] = parent.attrs[k];
  useDocsView.getState().set({ painter: { marks, para } });
  bumpTick();
}

/** Apply copied formatting to the current selection (step 2). Returns true if anything was applied. */
export function applyFormat(editor: Editor): boolean {
  const p = useDocsView.getState().painter;
  if (!p) return false;
  const { from, to, empty } = editor.state.selection;
  useDocsView.getState().set({ painter: null });
  bumpTick();
  if (empty) return false;
  const { state } = editor;
  const tr = state.tr;
  // Character formatting replaces whatever the target had, like the desktop tool.
  for (const t of Object.values(state.schema.marks)) if (t.name !== 'link') tr.removeMark(from, to, t);
  for (const m of p.marks) {
    const type = state.schema.marks[m.type];
    if (type && m.type !== 'link') tr.addMark(from, to, type.create(m.attrs));
  }
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (node.type.name === 'paragraph' || node.type.name === 'heading') {
      const attrs = { ...node.attrs };
      for (const k of Object.keys(p.para)) if (k in attrs) attrs[k] = p.para[k];
      tr.setNodeMarkup(pos, undefined, attrs);
      return false;
    }
    return true;
  });
  editor.view.dispatch(tr);
  return true;
}

/** Applies a pending Format Painter on mouse-up; Escape cancels it. */
export const FormatPainter = Extension.create({
  name: 'formatPainter',
  addKeyboardShortcuts() {
    return {
      Escape: () => {
        if (!useDocsView.getState().painter) return false;
        useDocsView.getState().set({ painter: null });
        bumpTick();
        return true;
      },
    };
  },
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin({
        key: new PluginKey('formatPainter'),
        props: {
          handleDOMEvents: {
            mouseup: () => {
              if (useDocsView.getState().painter) setTimeout(() => applyFormat(editor), 0);
              return false;
            },
          },
          attributes: (): Record<string, string> => (useDocsView.getState().painter ? { class: 'painting' } : {}),
        },
      }),
    ];
  },
});
