import type { ModuleAdapter } from '../../services/adapters';
import { showDialog } from '../../state/ui';
import { loadPdf } from './pdf';
import { disposeReaderDoc, getReaderDoc, openReaderDoc } from './session';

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

/** PDFs are viewed, not edited: saving writes the original bytes (Save As makes a copy). */
export const readerAdapter: ModuleAdapter = {
  kind: 'reader',
  defaultFormat: 'pdf',
  createBlank() {
    throw new Error('Tessera Office opens PDFs but does not create them. Use Export to PDF in Docs.');
  },
  async load(id, data, format) {
    if (format !== 'pdf') throw new Error(`The PDF viewer cannot read .${format} files`);
    const pdf = await loadPdf(data, askPassword);
    await openReaderDoc(id, pdf, data);
  },
  serialize(id) {
    const d = getReaderDoc(id);
    if (!d) throw new Error('PDF is not loaded');
    return d.bytes;
  },
  snapshot(id) {
    return { format: 'pdf', data: getReaderDoc(id)?.bytes ?? new Uint8Array() };
  },
  dispose(id) {
    disposeReaderDoc(id);
  },
  focus() {
    (document.querySelector('.reader-scroll') as HTMLElement | null)?.focus({ preventScroll: true });
  },
};
