import type { ModuleAdapter } from '../../services/adapters';
import { useWorkspace } from '../../state/workspace';
import { decodeText, htmlToEditorContent, textToHtml, wrapHtmlDocument } from './convert';
import { createEditor, disposeEditor, getEditor } from './registry';

const encoder = new TextEncoder();

function need(id: string) {
  const e = getEditor(id);
  if (!e) throw new Error('Document is not loaded');
  return e;
}

export const docsAdapter: ModuleAdapter = {
  kind: 'docs',
  defaultFormat: 'html',
  createBlank(id) {
    createEditor(id, '<p></p>');
  },
  load(id, data, format) {
    const text = decodeText(data);
    if (format === 'txt') createEditor(id, textToHtml(text));
    else if (format === 'html' || format === 'htm') createEditor(id, htmlToEditorContent(text));
    else throw new Error(`Docs cannot read .${format} files yet`);
  },
  serialize(id, format) {
    const ed = need(id);
    if (format === 'txt') return encoder.encode(ed.getText({ blockSeparator: '\n' }) + '\n');
    if (format === 'html' || format === 'htm') {
      const doc = useWorkspace.getState().docs.find((d) => d.id === id);
      const title = (doc?.title ?? 'Document').replace(/\.[^.]+$/, '');
      return encoder.encode(wrapHtmlDocument(ed.getHTML(), title));
    }
    throw new Error(`Docs cannot write .${format} files yet`);
  },
  snapshot(id) {
    return { format: 'html', data: encoder.encode(wrapHtmlDocument(need(id).getHTML(), 'Recovered')) };
  },
  dispose(id) {
    disposeEditor(id);
  },
  focus(id) {
    setTimeout(() => getEditor(id)?.commands.focus(), 0);
  },
};
