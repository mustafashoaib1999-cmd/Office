import { Editor } from '@tiptap/core';
import { docsExtensions } from './extensions';
import { searchKey } from './paragraph';
import { bumpTick } from '../../state/tick';
import { useWorkspace } from '../../state/workspace';

/** Live editor instances, one per open Docs session. Kept outside React so undo
 * history and selection survive tab switches. */
const editors = new Map<string, Editor>();

export function createEditor(id: string, content: string | Record<string, unknown>): Editor {
  editors.get(id)?.destroy();
  const editor = new Editor({
    extensions: docsExtensions(),
    content: content || '<p></p>',
    editorProps: {
      attributes: { class: 'tessera-doc', spellcheck: 'true', 'aria-label': 'Document body' },
    },
    onUpdate: ({ transaction }) => {
      if (transaction.docChanged) useWorkspace.getState().markEdited(id);
      bumpTick();
    },
    onSelectionUpdate: () => bumpTick(),
    onTransaction: ({ transaction }) => {
      if (transaction.getMeta(searchKey)) bumpTick();
    },
    onFocus: () => bumpTick(),
  });
  editors.set(id, editor);
  return editor;
}

export function getEditor(id: string | undefined | null): Editor | undefined {
  return id ? editors.get(id) : undefined;
}

export function disposeEditor(id: string): void {
  editors.get(id)?.destroy();
  editors.delete(id);
}

/** Editor of the active Docs tab. */
export function activeEditor(): Editor | undefined {
  const s = useWorkspace.getState();
  return getEditor(s.activeByKind.docs);
}
