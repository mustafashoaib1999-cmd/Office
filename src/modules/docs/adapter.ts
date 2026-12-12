import type { ModuleAdapter } from '../../services/adapters';
import { useWorkspace } from '../../state/workspace';
import { toast } from '../../state/ui';
import { decodeText, htmlToEditorContent, textToHtml, wrapHtmlDocument } from './convert';
import { createEditor, disposeEditor, getEditor } from './registry';
import { readDocx, type JSONNode } from './docx/read';
import { writeDocx } from './docx/write';
import { clearPage, getPage, setPage, DEFAULT_PAGE, type PageSetup } from './pageSetup';

const encoder = new TextEncoder();

function need(id: string) {
  const e = getEditor(id);
  if (!e) throw new Error('Document is not loaded');
  return e;
}

function titleOf(id: string): string {
  const doc = useWorkspace.getState().docs.find((d) => d.id === id);
  return (doc?.title ?? 'Document').replace(/\.[^.]+$/, '');
}

/** Recovery snapshots store editor JSON plus page setup so nothing is lost. */
interface Snapshot {
  tessera: 1;
  doc: JSONNode;
  page: PageSetup;
}

export const docsAdapter: ModuleAdapter = {
  kind: 'docs',
  defaultFormat: 'docx',
  createBlank(id) {
    setPage(id, DEFAULT_PAGE);
    createEditor(id, '<p></p>');
  },
  async load(id, data, format) {
    if (format === 'docx') {
      const r = await readDocx(data);
      setPage(id, r.page);
      createEditor(id, r.doc as unknown as Record<string, unknown>);
      if (r.dropped.length) {
        toast('warning', 'Some content could not be shown', `Not supported yet: ${r.dropped.join(', ')}. Saving will not include them.`);
      }
      return;
    }
    const text = decodeText(data);
    if (format === 'tessera-json') {
      const snap = JSON.parse(text) as Snapshot;
      setPage(id, snap.page ?? DEFAULT_PAGE);
      createEditor(id, snap.doc as unknown as Record<string, unknown>);
      return;
    }
    setPage(id, DEFAULT_PAGE);
    if (format === 'txt') createEditor(id, textToHtml(text));
    else if (format === 'html' || format === 'htm') createEditor(id, htmlToEditorContent(text));
    else throw new Error(`Docs cannot read .${format} files yet`);
  },
  async serialize(id, format) {
    const ed = need(id);
    if (format === 'docx') return writeDocx(ed.getJSON() as JSONNode, getPage(id), titleOf(id));
    if (format === 'txt') return encoder.encode(ed.getText({ blockSeparator: '\n' }) + '\n');
    if (format === 'html' || format === 'htm') return encoder.encode(wrapHtmlDocument(ed.getHTML(), titleOf(id)));
    throw new Error(`Docs cannot write .${format} files yet`);
  },
  snapshot(id) {
    const snap: Snapshot = { tessera: 1, doc: need(id).getJSON() as JSONNode, page: getPage(id) };
    return { format: 'tessera-json', data: encoder.encode(JSON.stringify(snap)) };
  },
  dispose(id) {
    disposeEditor(id);
    clearPage(id);
  },
  focus(id) {
    setTimeout(() => getEditor(id)?.commands.focus(), 0);
  },
};
