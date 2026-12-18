/** Deleting PDF pages, with undo until the file is saved. */
import { toast, confirmDialog, promptDialog, errorMessage } from '../../state/ui';
import { useWorkspace } from '../../state/workspace';
import { annotsOf, parsePageList, remapAfterDelete, type Annot } from './annotations';
import { canEdit, updateAnnots, useAnnotUi } from './annotActions';
import { extractAnnotsAsync, removePagesAsync } from './annotClient';
import { loadPdf } from './pdf';
import { getReaderDoc, replaceContent, useReader, viewOf, type ReaderDoc } from './session';

interface Snapshot {
  bytes: Uint8Array;
  annots: Annot[];
  label: string;
  page: number;
}

/** Per document: states to go back to, newest last. Cleared when the file is saved. */
const undoStacks = new Map<string, Snapshot[]>();
const MAX_UNDO = 20;
let busy = false;

export const canUndoPages = (docId: string | undefined) => !!docId && (undoStacks.get(docId)?.length ?? 0) > 0;
export const undoLabel = (docId: string | undefined) => (docId ? undoStacks.get(docId)?.at(-1)?.label : undefined);
export function clearPageUndo(docId: string): void {
  undoStacks.delete(docId);
}

/** Show `bytes` as the document's content: strip the annotations the viewer draws, re-measure pages. */
async function show(d: ReaderDoc, bytes: Uint8Array): Promise<void> {
  const ex = await extractAnnotsAsync(bytes);
  const pdf = await loadPdf(ex.display, async () => null);
  await replaceContent(d, pdf, bytes);
}

/** Pages a delete command acts on: the thumbnail selection, or the current page. */
export function targetPages(docId: string): number[] {
  const v = viewOf(docId);
  if (!v) return [];
  return v.selPages.length ? [...v.selPages].sort((a, b) => a - b) : [v.page];
}

const describe = (pages: number[]) =>
  pages.length === 1 ? `page ${pages[0] + 1}` : pages.length <= 6 ? `pages ${pages.map((p) => p + 1).join(', ')}` : `${pages.length} pages`;

/** Delete pages after asking. Returns true when they were deleted. */
export async function deletePages(docId: string, pages: number[], opts: { confirm?: boolean } = {}): Promise<boolean> {
  const d = getReaderDoc(docId);
  if (!d || busy || !pages.length) return false;
  if (!canEdit(docId)) return false;
  const n = d.sizes.length;
  const list = [...new Set(pages)].filter((p) => p >= 0 && p < n).sort((a, b) => a - b);
  if (list.length >= n) {
    toast('info', "Can't delete every page", 'A PDF must keep at least one page.');
    return false;
  }
  const lost = annotsOf(docId).filter((a) => list.includes(a.page)).length;
  if (opts.confirm !== false) {
    const ok = await confirmDialog(
      list.length === 1 ? 'Delete page' : 'Delete pages',
      `Delete ${describe(list)}${lost ? ` and the ${lost} ${lost === 1 ? 'comment' : 'comments'} on ${list.length === 1 ? 'it' : 'them'}` : ''}? ` +
        'You can undo this (Ctrl+Z) until you save. Saving removes the pages from the file.',
      'Delete',
      true,
    );
    if (!ok) return false;
  }
  busy = true;
  try {
    const before: Snapshot = { bytes: d.bytes, annots: annotsOf(docId), label: `Delete ${describe(list)}`, page: viewOf(docId)?.page ?? 0 };
    const next = await removePagesAsync(d.bytes, list);
    if (!getReaderDoc(docId)) return false;
    await show(d, next);
    const stack = undoStacks.get(docId) ?? [];
    stack.push(before);
    if (stack.length > MAX_UNDO) stack.shift();
    undoStacks.set(docId, stack);
    updateAnnots(docId, () => remapAfterDelete(before.annots, list));
    useAnnotUi.getState().set({ open: null });
    useReader.getState().patch(docId, { page: Math.min(list[0], d.sizes.length - 1) });
    useWorkspace.getState().markEdited(docId);
    toast('success', list.length === 1 ? 'Page deleted' : `${list.length} pages deleted`, 'Press Ctrl+Z to undo.');
    return true;
  } catch (e) {
    toast('error', "Couldn't delete the pages", errorMessage(e));
    return false;
  } finally {
    busy = false;
  }
}

/** Undo the last page deletion. */
export async function undoPages(docId: string): Promise<boolean> {
  const d = getReaderDoc(docId);
  const stack = undoStacks.get(docId);
  const snap = stack?.at(-1);
  if (!d || !snap || busy) return false;
  busy = true;
  try {
    await show(d, snap.bytes);
    stack!.pop();
    updateAnnots(docId, () => snap.annots);
    useAnnotUi.getState().set({ open: null });
    useReader.getState().patch(docId, { page: snap.page, goto: { page: snap.page, seq: Date.now() } });
    useWorkspace.getState().markEdited(docId);
    toast('info', 'Undone', snap.label);
    return true;
  } catch (e) {
    toast('error', "Couldn't undo", errorMessage(e));
    return false;
  } finally {
    busy = false;
  }
}

/** Ribbon command: delete the selected pages, or ask which ones. */
export async function deletePagesCommand(docId: string): Promise<void> {
  const d = getReaderDoc(docId);
  const v = viewOf(docId);
  if (!d || !v) return;
  if (v.selPages.length > 1) {
    await deletePages(docId, v.selPages);
    return;
  }
  const r = await promptDialog('Delete pages', `Pages to delete (1–${d.sizes.length}), for example 2 or 3-5, 8`, String((v.selPages[0] ?? v.page) + 1));
  if (r === null) return;
  const pages = parsePageList(r, d.sizes.length);
  if (!pages) {
    toast('info', 'Check the page numbers', `Use numbers from 1 to ${d.sizes.length}, separated by commas, with a dash for a range.`);
    return;
  }
  await deletePages(docId, pages);
}
