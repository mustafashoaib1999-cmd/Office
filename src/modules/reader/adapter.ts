import type { ModuleAdapter } from '../../services/adapters';
import { showDialog } from '../../state/ui';
import { loadPdf } from './pdf';
import { disposeReaderDoc, getReaderDoc, openReaderDoc } from './session';
import { annotatedBytes, initAnnots } from './annotActions';
import { useAnnots } from './annotations';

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
    const pdf = await loadPdf(data, askPassword);
    await openReaderDoc(id, pdf, data);
    void initAnnots(id);
  },
  serialize(id) {
    const d = getReaderDoc(id);
    if (!d) throw new Error('PDF is not loaded');
    return annotatedBytes(d);
  },
  snapshot(id) {
    const d = getReaderDoc(id);
    return { format: 'pdf', data: d?.pending ?? d?.bytes ?? new Uint8Array() };
  },
  dispose(id) {
    disposeReaderDoc(id);
    useAnnots.getState().drop(id);
  },
  focus() {
    (document.querySelector('.reader-scroll') as HTMLElement | null)?.focus({ preventScroll: true });
  },
};
