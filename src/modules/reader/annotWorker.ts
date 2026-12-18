/// <reference lib="webworker" />
// Reads and writes PDF highlights and notes off the UI thread: pdf-lib parses the whole file,
// which takes long enough on large PDFs to freeze the window if done on the main thread.
import { extractAnnots, removePages, writeAnnots, type Annot } from './annotations';
import { decryptPdf, protectionOf } from './qpdf';

type Req =
  | { id: number; op: 'extract'; bytes: Uint8Array }
  | { id: number; op: 'write'; bytes: Uint8Array; annots: Annot[] }
  | { id: number; op: 'removePages'; bytes: Uint8Array; pages: number[] }
  | { id: number; op: 'protection' | 'decrypt'; bytes: Uint8Array; password: string };

self.onmessage = async (e: MessageEvent<Req>) => {
  const r = e.data;
  try {
    let result: unknown;
    if (r.op === 'extract') {
      const ex = await extractAnnots(r.bytes);
      // Unchanged display bytes come back as null: the caller keeps its own copy (no second load).
      result = { ...ex, display: ex.display === r.bytes ? null : ex.display };
    } else if (r.op === 'write') result = await writeAnnots(r.bytes, r.annots);
    else if (r.op === 'removePages') result = await removePages(r.bytes, r.pages);
    else if (r.op === 'protection') result = await protectionOf(r.bytes, r.password);
    else result = await decryptPdf(r.bytes, r.password);
    (self as unknown as Worker).postMessage({ id: r.id, ok: true, result });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id: r.id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
