/**
 * qpdf (Apache-2.0, compiled to WebAssembly by @neslinesli93/qpdf-wasm, ISC) for the one thing
 * pdf-lib can't do: reading encrypted PDFs. It is only used to check a password and to write an
 * unlocked copy after the user has given the right password; it never guesses passwords.
 *
 * Runs inside the annotation worker (see annotClient), or on the main thread as a fallback.
 */
import wasmUrl from '@neslinesli93/qpdf-wasm/dist/qpdf.wasm?url';

interface Emscripten {
  callMain(args: string[]): number;
  FS: {
    init(i: null, out: (c: number | null) => void, err: (c: number | null) => void): void;
    writeFile(p: string, d: Uint8Array): void;
    readFile(p: string): Uint8Array;
  };
}

async function instance(onOut: (c: number | null) => void, onErr: (c: number | null) => void): Promise<Emscripten> {
  const create = (await import('@neslinesli93/qpdf-wasm')).default as unknown as (o: object) => Promise<Emscripten>;
  // The build only lets the wasm file's location be set. The browser caches the download.
  const url = new URL(wasmUrl, self.location.href).href;
  // A fresh instance per run: qpdf is a command-line program and keeps state between runs.
  return create({
    noInitialRun: true,
    locateFile: () => url,
    preRun: [(m: Emscripten) => m.FS.init(null, onOut, onErr)],
  });
}

export interface QpdfResult {
  code: number;
  stdout: string;
  stderr: string;
  output: Uint8Array | null;
}

/** Run qpdf with `input` as /in.pdf; `/out.pdf` is returned when the arguments write it. */
export async function runQpdf(args: string[], input: Uint8Array): Promise<QpdfResult> {
  const out: number[] = [];
  const err: number[] = [];
  const q = await instance(
    (c) => c !== null && out.push(c),
    (c) => c !== null && err.push(c),
  );
  q.FS.writeFile('/in.pdf', input);
  let code: number;
  try {
    code = q.callMain(args);
  } catch (e) {
    code = typeof (e as { status?: number })?.status === 'number' ? (e as { status: number }).status : 2;
  }
  let output: Uint8Array | null = null;
  try {
    output = q.FS.readFile('/out.pdf');
  } catch {
    /* not written */
  }
  const dec = new TextDecoder();
  return { code, stdout: dec.decode(new Uint8Array(out)), stderr: dec.decode(new Uint8Array(err)), output };
}

export interface Protection {
  encrypted: boolean;
  /** The password given is correct (always true when none is needed). */
  passwordOk: boolean;
  /** The password given is the owner (permissions) password: restrictions may be removed. */
  owner: boolean;
  /** An open (user) password is needed to read the file. */
  needsOpenPassword: boolean;
  /** Actions the PDF's author has not allowed, in plain words. */
  restrictions: string[];
}

const PERMS: [RegExp, string][] = [
  [/^print high resolution: not allowed/m, 'printing'],
  [/^modify document assembly: not allowed/m, 'adding or removing pages'],
  [/^modify annotations: not allowed/m, 'comments and highlights'],
  [/^modify other: not allowed/m, 'changes'],
  [/^modify forms: not allowed/m, 'filling in forms'],
  [/^extract for any purpose: not allowed/m, 'copying text'],
];

/** Parse `qpdf --show-encryption` output. */
export function parseProtection(stdout: string, stderr: string, code: number): Protection {
  if (/invalid password/i.test(stderr)) return { encrypted: true, passwordOk: false, owner: false, needsOpenPassword: true, restrictions: [] };
  if (code !== 0 && code !== 3) throw new Error(stderr.trim() || 'qpdf could not read this PDF');
  if (/File is not encrypted/i.test(stdout)) return { encrypted: false, passwordOk: true, owner: true, needsOpenPassword: false, restrictions: [] };
  const restrictions = PERMS.filter(([re]) => re.test(stdout)).map(([, label]) => label);
  if (/^print low resolution: not allowed/m.test(stdout) && !restrictions.includes('printing')) restrictions.unshift('printing');
  const owner = /Supplied password is owner password/i.test(stdout);
  // qpdf shows the open password when it can work it out (not always possible with the owner password).
  const userPw = /^User password = (.*)$/m.exec(stdout)?.[1] ?? '';
  return { encrypted: true, passwordOk: true, owner, needsOpenPassword: userPw !== '', restrictions };
}

export async function protectionOf(bytes: Uint8Array, password: string): Promise<Protection> {
  const r = await runQpdf([`--password=${password}`, '--show-encryption', '/in.pdf'], bytes);
  return parseProtection(r.stdout, r.stderr, r.code);
}

/** The PDF without encryption. `password` must be correct (open password, or owner password if restricted). */
export async function decryptPdf(bytes: Uint8Array, password: string): Promise<Uint8Array> {
  const r = await runQpdf([`--password=${password}`, '--decrypt', '--object-streams=preserve', '/in.pdf', '/out.pdf'], bytes);
  // Exit code 3 means "done, with warnings" (for example a slightly damaged file that was repaired).
  if ((r.code !== 0 && r.code !== 3) || !r.output) {
    if (/invalid password/i.test(r.stderr)) throw new Error('The password is not correct.');
    throw new Error(r.stderr.trim() || 'The PDF could not be unlocked.');
  }
  return r.output;
}
