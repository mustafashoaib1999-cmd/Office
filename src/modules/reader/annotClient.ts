// Runs annotation reading/writing in a worker (annotWorker.ts), falling back to the main thread
// where workers can't start.
import { extractAnnots, removePages, writeAnnots, type Annot, type Extracted } from './annotations';
import type { Protection } from './qpdf';

let worker: Worker | null | undefined;
let seq = 0;
const waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL('./annotWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const { id, ok, result, error } = e.data;
      const w = waiting.get(id);
      waiting.delete(id);
      if (ok) w?.resolve(result);
      else w?.reject(new Error(error));
    };
    worker.onerror = () => {
      // The worker failed to start: reject anything waiting and use the main thread from now on.
      for (const w of waiting.values()) w.reject(new Error('annotation worker failed'));
      waiting.clear();
      worker?.terminate();
      worker = null;
    };
  } catch {
    worker = null;
  }
  return worker;
}

type Msg =
  | { op: 'extract'; bytes: Uint8Array }
  | { op: 'write'; bytes: Uint8Array; annots: Annot[] }
  | { op: 'removePages'; bytes: Uint8Array; pages: number[] }
  | { op: 'protection' | 'decrypt'; bytes: Uint8Array; password: string };

function run<T>(msg: Msg, local: () => Promise<T>): Promise<T> {
  const w = getWorker();
  if (!w) return local();
  const id = ++seq;
  return new Promise<T>((resolve, reject) => {
    waiting.set(id, { resolve: resolve as (v: unknown) => void, reject });
    w.postMessage({ id, ...msg });
  }).catch((e) => (worker === null ? local() : Promise.reject(e)));
}

export const extractAnnotsAsync = (bytes: Uint8Array): Promise<Extracted> =>
  run<Extracted | (Omit<Extracted, 'display'> & { display: Uint8Array | null })>({ op: 'extract', bytes }, () => extractAnnots(bytes)).then(
    (ex) => ({ ...ex, display: ex.display ?? bytes }),
  );

export const writeAnnotsAsync = (bytes: Uint8Array, annots: Annot[]): Promise<Uint8Array> =>
  run({ op: 'write', bytes, annots }, () => writeAnnots(bytes, annots));

export const removePagesAsync = (bytes: Uint8Array, pages: number[]): Promise<Uint8Array> =>
  run({ op: 'removePages', bytes, pages }, () => removePages(bytes, pages));

export const protectionAsync = (bytes: Uint8Array, password: string): Promise<Protection> =>
  run({ op: 'protection', bytes, password }, async () => (await import('./qpdf')).protectionOf(bytes, password));

export const decryptAsync = (bytes: Uint8Array, password: string): Promise<Uint8Array> =>
  run({ op: 'decrypt', bytes, password }, async () => (await import('./qpdf')).decryptPdf(bytes, password));
