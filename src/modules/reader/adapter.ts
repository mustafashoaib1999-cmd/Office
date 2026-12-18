import type { ModuleAdapter } from '../../services/adapters';
import { showDialog } from '../../state/ui';
import { loadPdf } from './pdf';
import { disposeReaderDoc, getReaderDoc, openReaderDoc } from './session';
import { annotatedBytes, initAnnots } from './annotActions';
import { useAnnots } from './annotations';
import { canUndoPages, clearPageUndo } from './pageActions';

async function askPassword(retry: boolean): Promise<string | null> {
  const r = await showDialog({
    title: 'Password required',
    message: retry ? 'That password is not correct. Try again.' : 'This PDF is protected. Enter its password to open it.',
    input: { value: '', label: 'Password', password: true },
    buttons: [
      { label: 'Cancel', value: 'cancel' },
      { label: 'Open', value: 'ok', primary: true },
    ],
  });
  return r.button === 'ok' ? (r.input ?? '') : null;
}

/** PDFs are viewed and annotated (highlights and notes); saving writes the annotations into the file. */
export const readerAdapter: ModuleAdapter = {
  kind: 'reader',
  defaultFormat: 'pdf',
  createBlank() {
    throw new Error('Qalam Office opens PDFs but does not create them. Use Export to PDF in Docs.');
  },
  async load(id, data, format) {
    if (format !== 'pdf') throw new Error(`The PDF viewer cannot read .${format} files`);
    let password: string | undefined;
    const pdf = await loadPdf(data, async (retry) => {
      const pw = await askPassword(retry);
      if (pw !== null) password = pw;
      return pw;
    });
    const d = await openReaderDoc(id, pdf, data);
    d.password = password;
    void initAnnots(id);
  },
  serialize(id) {
    const d = getReaderDoc(id);
    if (!d) throw new Error('PDF is not loaded');
    return annotatedBytes(d);
  },
  saved(id, data) {
    const d = getReaderDoc(id);
    if (!d) return;
    // The saved file is the new starting point: deleted pages can't be brought back any more.
    d.bytes = data;
    d.pending = null;
    d.unlocked = false;
    clearPageUndo(id);
  },
  overwriteWarning(id) {
    const d = getReaderDoc(id);
    if (!d) return null;
    const parts: string[] = [];
    if (canUndoPages(id)) parts.push('The pages you deleted will be removed from the file for good.');
    if (d.unlocked) parts.push('The password protection will be removed from the file.');
    if (!parts.length) return null;
    return `${parts.join(' ')} To keep the original as it is, save a copy instead.`;
  },
  snapshot(id) {
    const d = getReaderDoc(id);
    return { format: 'pdf', data: d?.pending ?? d?.bytes ?? new Uint8Array() };
  },
  dispose(id) {
    clearPageUndo(id);
    disposeReaderDoc(id);
    useAnnots.getState().drop(id);
  },
  focus() {
    (document.querySelector('.reader-scroll') as HTMLElement | null)?.focus({ preventScroll: true });
  },
};
