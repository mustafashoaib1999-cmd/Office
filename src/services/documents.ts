/**
 * Document lifecycle shared by every module: new, open, save, save as, rename, close,
 * recent files, crash recovery and autosave.
 */
import {
  canSave,
  formatForPath,
  KIND_NOUN,
  openableExtensions,
  saveFormats,
  unsupportedReason,
  FORMATS,
  type DocKind,
} from '../core/fileTypes';
import { newId } from '../core/id';
import { basename, dirname, extname, join, stem, withExtension } from '../core/path';
import { platform, type RecoverySnapshot } from '../platform';
import { settings } from '../state/settings';
import { confirmDialog, errorMessage, promptDialog, showDialog, toast, useUi } from '../state/ui';
import { useWorkspace, type DocSession } from '../state/workspace';
import { getAdapter } from './adapters';

const ws = () => useWorkspace.getState();
const snapshotRevision = new Map<string, number>();

export async function refreshRecents(): Promise<void> {
  try {
    useWorkspace.setState({ recents: await platform().recentList(settings().recentLimit) });
  } catch (e) {
    console.error(e);
  }
}

export async function refreshRecovery(): Promise<void> {
  try {
    const open = new Set(ws().docs.map((d) => d.id));
    useWorkspace.setState({ recovery: (await platform().recoveryList()).filter((r) => !open.has(r.id)) });
  } catch (e) {
    console.error(e);
  }
}

function untitledName(kind: DocKind): string {
  const base = kind === 'docs' ? 'Document' : kind === 'grid' ? 'Workbook' : kind === 'slides' ? 'Presentation' : 'PDF';
  const used = new Set(ws().docs.map((d) => d.title));
  for (let n = 1; ; n++) if (!used.has(`${base} ${n}`)) return `${base} ${n}`;
}

function session(kind: DocKind, patch: Partial<DocSession>): DocSession {
  return {
    id: newId(kind),
    kind,
    title: untitledName(kind),
    path: null,
    format: getAdapter(kind)?.defaultFormat ?? '',
    dirty: false,
    revision: 0,
    savedRevision: 0,
    lastSavedAt: null,
    lastRecoveryAt: null,
    readOnly: false,
    saving: false,
    ...patch,
  };
}

export function newDocument(kind: DocKind): DocSession | null {
  const adapter = getAdapter(kind);
  if (!adapter) {
    toast('info', `New ${KIND_NOUN[kind]} not available yet`, `The ${KIND_NOUN[kind]} engine is still being built.`);
    return null;
  }
  const s = session(kind, {});
  adapter.createBlank(s.id);
  ws().addDoc(s);
  return s;
}

export async function openWithDialog(kind?: DocKind): Promise<void> {
  const exts = openableExtensions(kind);
  if (!exts.length) {
    toast('info', 'Nothing to open yet', `This module's file formats arrive in a later phase.`);
    return;
  }
  const paths = await platform().openDialog({
    title: 'Open',
    multiple: true,
    defaultPath: settings().defaultSaveFolder ?? undefined,
    filters: [
      { name: 'Supported files', extensions: exts },
      ...(['docs', 'grid', 'slides', 'reader'] as DocKind[])
        .filter((k) => !kind || k === kind)
        .map((k) => ({ name: `${KIND_NOUN[k][0].toUpperCase()}${KIND_NOUN[k].slice(1)}s`, extensions: openableExtensions(k) }))
        .filter((f) => f.extensions.length),
    ],
  });
  for (const p of paths ?? []) await openPath(p);
}

/** Open files handed over by the operating system or dropped on the window, one after another. */
let handOff: Promise<unknown> = Promise.resolve();
export function openHandedFiles(paths: string[]): Promise<unknown> {
  handOff = handOff.then(async () => {
    if (!paths.length) return;
    useUi.getState().setBackstage(false);
    for (const p of paths) await openPath(p);
  });
  return handOff;
}

export async function openPath(path: string): Promise<DocSession | null> {
  const existing = ws().docs.find((d) => d.path === path);
  if (existing) {
    ws().activate(existing.id);
    return existing;
  }
  const reason = unsupportedReason(path);
  if (reason) {
    toast('warning', `Can't open ${basename(path)}`, reason);
    return null;
  }
  const fmt = formatForPath(path)!;
  const adapter = getAdapter(fmt.kind);
  if (!adapter) {
    toast('warning', `Can't open ${basename(path)}`, 'This module is not available yet.');
    return null;
  }
  let data: Uint8Array;
  let readonly = false;
  let diskModified = 0;
  try {
    const st = await platform().statFile(path);
    if (!st.exists) {
      const remove = await confirmDialog(
        'File not found',
        `“${basename(path)}” was moved or deleted. Remove it from the recent files list?`,
        'Remove',
      );
      if (remove) {
        await platform().recentRemove(path);
        await refreshRecents();
      }
      return null;
    }
    readonly = st.readonly;
    diskModified = st.modified;
    data = await platform().readFile(path);
  } catch (e) {
    toast('error', `Couldn't read ${basename(path)}`, errorMessage(e));
    return null;
  }
  const s = session(fmt.kind, {
    title: basename(path),
    path,
    format: fmt.ext === 'htm' ? 'htm' : fmt.ext,
    readOnly: readonly,
    lastSavedAt: Date.now(),
    diskModified,
  });
  try {
    await adapter.load(s.id, data, s.format);
  } catch (e) {
    adapter.dispose(s.id);
    toast('error', `Couldn't open ${basename(path)}`, errorMessage(e));
    return null;
  }
  ws().addDoc(s);
  await addRecent(path, fmt.kind, data.length);
  if (readonly) toast('info', 'Opened read-only', 'You do not have permission to change this file. Use Save As to keep a copy.');
  return s;
}

async function addRecent(path: string, kind: DocKind, size: number | null) {
  try {
    await platform().recentAdd({ path, name: basename(path), kind, source: 'local', size }, settings().recentLimit);
    await refreshRecents();
  } catch (e) {
    console.error('recent add failed', e);
  }
}

export function getDoc(id: string): DocSession | undefined {
  return ws().docs.find((d) => d.id === id);
}

/** Ask for a destination. Returns a path whose extension is a saveable format, or null. */
async function chooseSavePath(doc: DocSession, title = 'Save As'): Promise<string | null> {
  const formats = saveFormats(doc.kind);
  if (!formats.length) {
    toast('info', 'Saving not available yet', `Saving ${KIND_NOUN[doc.kind]}s arrives in a later phase.`);
    return null;
  }
  const preferred = formats.find((f) => f.ext === doc.format) ?? formats[0];
  const ordered = [preferred, ...formats.filter((f) => f !== preferred)];
  const folder = settings().defaultSaveFolder ?? (await platform().appInfo()).documentsDir ?? '';
  const copyName = (p: string) => (title === 'Save a Copy' ? withExtension(`${stem(p)} (copy)`, preferred.ext) : withExtension(p, preferred.ext));
  const defaultName = copyName(doc.path ? basename(doc.path) : doc.title);
  const chosen = await platform().saveDialog({
    title,
    defaultPath: doc.path ? join(dirname(doc.path), defaultName) : join(folder, defaultName),
    filters: ordered.map((f) => ({ name: `${f.label} (*.${f.ext})`, extensions: [f.ext] })),
  });
  if (!chosen) return null;
  if (!canSave(extname(chosen))) return withExtension(chosen, preferred.ext);
  return chosen;
}

/**
 * Before writing over the document's own file: notice changes another app made to it since it
 * was opened, and warn about changes that can't be taken back. Returns 'ok', 'copy' (save a copy
 * instead) or 'cancel'. Auto-save (silent) never overwrites in either case.
 */
async function checkOverwrite(doc: DocSession, path: string, silent: boolean): Promise<'ok' | 'copy' | 'cancel'> {
  let changedOnDisk = false;
  if (doc.diskModified) {
    try {
      const st = await platform().statFile(path);
      changedOnDisk = st.exists && st.modified !== doc.diskModified;
    } catch {
      /* can't tell; the write itself will report problems */
    }
  }
  const warning = getAdapter(doc.kind)?.overwriteWarning?.(doc.id) ?? null;
  if (!changedOnDisk && !warning) return 'ok';
  if (silent) return 'cancel';
  const r = await showDialog({
    title: changedOnDisk ? 'The file was changed by another app' : 'Save over the original file?',
    message: changedOnDisk
      ? `“${basename(path)}” was changed outside Qalam Office after you opened it. Saving now replaces those changes with yours.${warning ? ` ${warning}` : ''}`
      : warning!,
    buttons: [
      { label: 'Cancel', value: 'cancel' },
      { label: 'Save a copy…', value: 'copy' },
      { label: 'Replace', value: 'ok', primary: !changedOnDisk, danger: changedOnDisk },
    ],
  });
  return r.button === 'ok' ? 'ok' : r.button === 'copy' ? 'copy' : 'cancel';
}

/**
 * Save a document. Returns true when the data is safely on disk.
 * `silent` is used by auto-save: no dialogs, no success toast.
 * `copy` writes the document to a new file and leaves it pointing at (and unsaved against) its original.
 */
export async function saveDoc(id: string, opts: { saveAs?: boolean; silent?: boolean; copy?: boolean } = {}): Promise<boolean> {
  const doc = getDoc(id);
  if (!doc) return false;
  const adapter = getAdapter(doc.kind);
  if (!adapter) return false;
  if (doc.saving) return false;

  if (opts.copy) return saveCopy(doc);
  let path = doc.path;
  if (opts.saveAs || !path || doc.readOnly || !canSave(doc.format)) {
    if (opts.silent) return false;
    if (path && !opts.saveAs && !canSave(doc.format)) {
      toast('info', `Saving .${doc.format} isn't supported yet`, 'Choose a format Qalam Office can write.');
    }
    path = await chooseSavePath(doc);
    if (!path) return false;
    const other = ws().docs.find((d) => d.path === path && d.id !== id);
    if (other) {
      toast('warning', 'That file is open in another tab', 'Close it first, or choose a different name.');
      return false;
    }
  }
  if (path === doc.path) {
    const c = await checkOverwrite(doc, path, !!opts.silent);
    if (c === 'cancel') return false;
    if (c === 'copy') return saveCopy(doc);
  }
  const format = extname(path);
  const revision = doc.revision;
  ws().updateDoc(id, { saving: true });
  try {
    const data = await adapter.serialize(id, format);
    const st = await platform().writeFile(path, data);
    adapter.saved?.(id, data);
    const after = getDoc(id);
    ws().updateDoc(id, {
      path,
      title: basename(path),
      format,
      saving: false,
      readOnly: false,
      savedRevision: revision,
      dirty: after ? after.revision !== revision : false,
      lastSavedAt: Date.now(),
      diskModified: st.modified,
    });
    await addRecent(path, doc.kind, st.size);
    if (!getDoc(id)?.dirty) {
      await platform().recoveryDiscard(id).catch(() => {});
      snapshotRevision.delete(id);
    }
    if (!opts.silent) {
      toast('success', 'Saved', basename(path));
      adapter.focus?.(id);
    }
    return true;
  } catch (e) {
    ws().updateDoc(id, { saving: false });
    if (!opts.silent) adapter.focus?.(id);
    if (opts.silent) console.error('autosave failed', e);
    else toast('error', `Couldn't save ${basename(path)}`, errorMessage(e));
    return false;
  }
}

/** Write the document with its current changes to another file. The open document and its file are unchanged. */
async function saveCopy(doc: DocSession): Promise<boolean> {
  const adapter = getAdapter(doc.kind)!;
  const path = await chooseSavePath(doc, 'Save a Copy');
  if (!path) return false;
  if (path === doc.path) {
    toast('info', 'Choose a different name', 'A copy needs its own file name. To save over the original, use Save.');
    return false;
  }
  if (ws().docs.some((d) => d.path === path)) {
    toast('warning', 'That file is open in another tab', 'Close it first, or choose a different name.');
    return false;
  }
  try {
    const data = await adapter.serialize(doc.id, extname(path));
    const st = await platform().writeFile(path, data);
    await addRecent(path, doc.kind, st.size);
    toast('success', 'Copy saved', `${basename(path)} — the original file was not changed.`);
    return true;
  } catch (e) {
    toast('error', `Couldn't save ${basename(path)}`, errorMessage(e));
    return false;
  } finally {
    adapter.focus?.(doc.id);
  }
}

/** Close a tab, asking about unsaved changes. Returns false if the user cancelled. */
export async function closeDoc(id: string): Promise<boolean> {
  const doc = getDoc(id);
  if (!doc) return true;
  if (doc.dirty) {
    ws().activate(id);
    const r = await showDialog({
      title: 'Save changes?',
      message: `Do you want to save your changes to “${doc.title}”?`,
      buttons: [
        { label: 'Cancel', value: 'cancel' },
        { label: "Don't save", value: 'discard', danger: true },
        { label: 'Save', value: 'save', primary: true },
      ],
    });
    if (r.button === 'cancel') return false;
    if (r.button === 'save' && !(await saveDoc(id))) return false;
  }
  getAdapter(doc.kind)?.dispose(id);
  ws().removeDoc(id);
  snapshotRevision.delete(id);
  await platform().recoveryDiscard(id).catch(() => {});
  return true;
}

/** Used when the window closes. Returns true if it is safe to quit. */
export async function closeAll(): Promise<boolean> {
  for (const d of [...ws().docs].filter((x) => x.dirty)) {
    if (!(await closeDoc(d.id))) return false;
  }
  return true;
}

export async function renameDoc(id: string): Promise<void> {
  const doc = getDoc(id);
  if (!doc) return;
  if (!doc.path) {
    const name = await promptDialog('Rename', 'Document name', doc.title);
    if (name) ws().updateDoc(id, { title: name });
    return;
  }
  if (doc.dirty && !(await saveDoc(id))) return;
  const name = await promptDialog('Rename file', 'New file name', basename(doc.path), true);
  if (!name || name === basename(doc.path)) return;
  const finalName = extname(name) ? name : `${name}.${doc.format}`;
  try {
    const to = await platform().renameFile(doc.path, finalName);
    ws().updateDoc(id, { path: to, title: basename(to), format: extname(to) });
    await refreshRecents();
    toast('success', 'Renamed', basename(to));
  } catch (e) {
    toast('error', 'Rename failed', errorMessage(e));
  }
  getAdapter(doc.kind)?.focus?.(id);
}

export async function renamePath(path: string): Promise<void> {
  const open = ws().docs.find((d) => d.path === path);
  if (open) return renameDoc(open.id);
  const name = await promptDialog('Rename file', 'New file name', basename(path), true);
  if (!name || name === basename(path)) return;
  const finalName = extname(name) ? name : `${name}.${extname(path)}`;
  try {
    await platform().renameFile(path, finalName);
    await refreshRecents();
    toast('success', 'Renamed', finalName);
  } catch (e) {
    toast('error', 'Rename failed', errorMessage(e));
  }
}

export async function duplicatePath(path: string): Promise<void> {
  try {
    const copy = await platform().duplicateFile(path);
    const kind = formatForPath(copy)?.kind;
    if (kind) {
      const st = await platform().statFile(copy);
      await addRecent(copy, kind, st.size);
    }
    toast('success', 'Duplicate created', basename(copy));
  } catch (e) {
    toast('error', 'Duplicate failed', errorMessage(e));
  }
}

export async function trashPath(path: string): Promise<void> {
  if (ws().docs.some((d) => d.path === path)) {
    toast('warning', 'File is open', 'Close the document before deleting it.');
    return;
  }
  const ok = await confirmDialog(
    'Delete file?',
    `“${basename(path)}” will be moved to the ${navigator.userAgent.includes('Windows') ? 'Recycle Bin' : 'Trash'}.`,
    'Delete',
    true,
  );
  if (!ok) return;
  try {
    await platform().trashFile(path);
    await refreshRecents();
    toast('success', 'Moved to trash', basename(path));
  } catch (e) {
    toast('error', 'Delete failed', errorMessage(e));
  }
}

// ---------------- recovery & autosave ----------------

export async function writeRecoverySnapshot(id: string): Promise<boolean> {
  const doc = getDoc(id);
  const adapter = doc && getAdapter(doc.kind);
  if (!doc || !adapter) return false;
  if (snapshotRevision.get(id) === doc.revision) return false;
  const snap = await adapter.snapshot(id);
  await platform().recoverySave(
    { id, name: doc.title, kind: doc.kind, format: snap.format, originalPath: doc.path },
    snap.data,
  );
  snapshotRevision.set(id, doc.revision);
  ws().updateDoc(id, { lastRecoveryAt: Date.now() });
  return true;
}

export async function restoreSnapshot(snap: RecoverySnapshot): Promise<DocSession | null> {
  const adapter = getAdapter(snap.kind);
  if (!adapter) {
    toast('warning', 'Cannot restore yet', 'This module is not available in this version.');
    return null;
  }
  try {
    const data = await platform().recoveryRead(snap.id);
    const originalFmt = snap.originalPath ? extname(snap.originalPath) : snap.format;
    const s = session(snap.kind, {
      id: snap.id,
      title: snap.name,
      path: snap.originalPath,
      format: FORMATS[originalFmt]?.save ? originalFmt : adapter.defaultFormat,
      dirty: true,
      revision: 1,
      lastRecoveryAt: snap.savedAt,
    });
    await adapter.load(s.id, data, snap.format);
    ws().addDoc(s);
    snapshotRevision.set(s.id, s.revision);
    await refreshRecovery();
    toast('success', 'Document recovered', 'Save it to keep the recovered version.');
    return s;
  } catch (e) {
    toast('error', 'Recovery failed', errorMessage(e));
    return null;
  }
}

export async function discardSnapshot(id: string): Promise<void> {
  await platform().recoveryDiscard(id);
  await refreshRecovery();
}

/** One autosave pass; exported for tests. */
export async function autosaveTick(now = Date.now()): Promise<void> {
  const s = settings();
  for (const doc of ws().docs) {
    if (!doc.dirty || doc.saving) continue;
    if (s.autoSaveToFile && doc.path && !doc.readOnly && canSave(doc.format)) {
      // Not saved (e.g. a change that needs confirming before the original is replaced):
      // keep a recovery snapshot instead.
      if (await saveDoc(doc.id, { silent: true })) continue;
    }
    const due = (doc.lastRecoveryAt ?? 0) + s.recoveryInterval * 1000 <= now;
    if (due) {
      try {
        await writeRecoverySnapshot(doc.id);
      } catch (e) {
        console.error('recovery snapshot failed', e);
      }
    }
  }
}

export function startAutosave(): () => void {
  const t = setInterval(() => void autosaveTick(), 5000);
  return () => clearInterval(t);
}

export function displayName(doc: DocSession): string {
  return doc.path ? basename(doc.path) : doc.title;
}

export function documentStem(doc: DocSession): string {
  return stem(displayName(doc));
}
