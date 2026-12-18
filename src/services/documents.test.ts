import { beforeEach, describe, expect, it } from 'vitest';
import { platform } from '../platform';
import type { MemoryPlatform } from '../platform/memory';
import { registerAdapter, clearAdapters } from './adapters';
import { docsAdapter } from '../modules/docs/adapter';
import { getEditor } from '../modules/docs/registry';
import {
  autosaveTick, closeDoc, closeAll, duplicatePath, newDocument, openPath, refreshRecovery, renameDoc, restoreSnapshot,
  saveDoc, trashPath, getDoc, openHandedFiles,
} from './documents';
import { useWorkspace } from '../state/workspace';
import { useUi } from '../state/ui';
import { useSettings, DEFAULT_SETTINGS } from '../state/settings';

const mem = () => platform() as MemoryPlatform;
const text = (p: string) => new TextDecoder().decode(mem().files.get(p)!.data);

/** Answer the next modal dialog with the given button (and optional input text). */
async function answer(button: string, input?: string) {
  for (let i = 0; i < 50; i++) {
    const d = useUi.getState().dialogs[0];
    if (d) return d.resolve({ button, input: input ?? d.input?.value });
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error('no dialog appeared');
}

function type(id: string, s: string) {
  const ed = getEditor(id)!;
  ed.commands.focus('end');
  ed.commands.insertContent(s);
}

beforeEach(() => {
  clearAdapters();
  registerAdapter(docsAdapter);
  for (const d of useWorkspace.getState().docs) docsAdapter.dispose(d.id);
  useWorkspace.setState({ docs: [], activeByKind: {}, recents: [], recovery: [], module: 'home' });
  useUi.setState({ dialogs: [], toasts: [] });
  useSettings.setState({ ...DEFAULT_SETTINGS, loaded: true });
});

describe('document lifecycle', () => {
  it('creates, edits, saves as HTML and reopens', async () => {
    const doc = newDocument('docs')!;
    expect(doc.title).toBe('Document 1');
    expect(useWorkspace.getState().module).toBe('docs');
    type(doc.id, 'Hello world');
    getEditor(doc.id)!.chain().selectAll().toggleBold().run();
    expect(getDoc(doc.id)!.dirty).toBe(true);

    mem().queueDialog('/docs/hello.html');
    expect(await saveDoc(doc.id)).toBe(true);
    const saved = getDoc(doc.id)!;
    expect(saved).toMatchObject({ path: '/docs/hello.html', title: 'hello.html', dirty: false, format: 'html' });
    expect(text('/docs/hello.html')).toContain('<strong>Hello world</strong>');
    expect(useWorkspace.getState().recents[0].path).toBe('/docs/hello.html');

    await closeDoc(doc.id);
    expect(useWorkspace.getState().docs).toHaveLength(0);
    const reopened = (await openPath('/docs/hello.html'))!;
    expect(getEditor(reopened.id)!.getHTML()).toContain('<strong>Hello world</strong>');
    expect(reopened.dirty).toBe(false);
  });

  it('saves plain text and adds the missing extension', async () => {
    const doc = newDocument('docs')!;
    type(doc.id, 'Line one');
    getEditor(doc.id)!.commands.enter();
    getEditor(doc.id)!.commands.insertContent('Line two');
    mem().queueDialog('/docs/notes.txt');
    await saveDoc(doc.id);
    expect(text('/docs/notes.txt')).toBe('Line one\nLine two\n');

    mem().queueDialog('/docs/noext');
    await saveDoc(doc.id, { saveAs: true });
    expect(getDoc(doc.id)!.path).toBe('/docs/noext.txt');
  });

  it('Save without a path that the user cancels keeps the document dirty', async () => {
    const doc = newDocument('docs')!;
    type(doc.id, 'x');
    mem().queueDialog(null);
    expect(await saveDoc(doc.id)).toBe(false);
    expect(getDoc(doc.id)!.dirty).toBe(true);
  });

  it('asks before closing a dirty document and honours each answer', async () => {
    const doc = newDocument('docs')!;
    type(doc.id, 'unsaved');

    let p = closeDoc(doc.id);
    await answer('cancel');
    expect(await p).toBe(false);
    expect(getDoc(doc.id)).toBeDefined();

    mem().queueDialog('/docs/kept.html');
    p = closeDoc(doc.id);
    await answer('save');
    expect(await p).toBe(true);
    expect(mem().files.has('/docs/kept.html')).toBe(true);

    const d2 = newDocument('docs')!;
    type(d2.id, 'throwaway');
    p = closeDoc(d2.id);
    await answer('discard');
    expect(await p).toBe(true);
    expect(useWorkspace.getState().docs).toHaveLength(0);
  });

  it('closeAll stops when the user cancels', async () => {
    const a = newDocument('docs')!;
    type(a.id, 'a');
    const p = closeAll();
    await answer('cancel');
    expect(await p).toBe(false);
  });

  it('refuses unsupported formats with an explanation', async () => {
    await mem().writeFile('/docs/budget.xls', new Uint8Array([1, 2, 3]));
    expect(await openPath('/docs/budget.xls')).toBeNull();
    expect(useUi.getState().toasts.at(-1)!.message).toMatch(/\.xlsx/);
  });

  it('reports a damaged DOCX instead of crashing', async () => {
    await mem().writeFile('/docs/broken.docx', new Uint8Array([1, 2, 3]));
    expect(await openPath('/docs/broken.docx')).toBeNull();
    expect(useUi.getState().toasts.at(-1)!.message).toMatch(/not a valid DOCX/);
    expect(useWorkspace.getState().docs).toHaveLength(0);
  });

  it('opening the same file twice activates the existing tab', async () => {
    await mem().writeFile('/docs/a.txt', new TextEncoder().encode('A'));
    const first = await openPath('/docs/a.txt');
    const second = await openPath('/docs/a.txt');
    expect(second!.id).toBe(first!.id);
    expect(useWorkspace.getState().docs).toHaveLength(1);
  });

  it('offers to remove missing files from recents', async () => {
    await mem().recentAdd({ path: '/gone.txt', name: 'gone.txt', kind: 'docs', source: 'local', size: 1 }, 50);
    const p = openPath('/gone.txt');
    await answer('ok');
    expect(await p).toBeNull();
    expect(await mem().recentList()).toHaveLength(0);
  });

  it('writes recovery snapshots and restores them after a crash', async () => {
    const doc = newDocument('docs')!;
    type(doc.id, 'Important unsaved work');
    await autosaveTick(Date.now() + 60_000);
    const snaps = await mem().recoveryList();
    expect(snaps).toHaveLength(1);
    expect(snaps[0]).toMatchObject({ id: doc.id, name: 'Document 1', kind: 'docs', format: 'tessera-json' });

    // Simulate a crash: the in-memory session vanishes but the snapshot remains.
    docsAdapter.dispose(doc.id);
    useWorkspace.setState({ docs: [], activeByKind: {} });
    await refreshRecovery();
    expect(useWorkspace.getState().recovery).toHaveLength(1);

    const restored = (await restoreSnapshot(useWorkspace.getState().recovery[0]))!;
    expect(getEditor(restored.id)!.getText()).toContain('Important unsaved work');
    expect(restored.dirty).toBe(true);
    expect(useWorkspace.getState().recovery).toHaveLength(0);

    // Saving discards the snapshot.
    mem().queueDialog('/docs/restored.html');
    await saveDoc(restored.id);
    expect(await mem().recoveryList()).toHaveLength(0);
  });

  it('does not snapshot before the interval or when nothing changed', async () => {
    const doc = newDocument('docs')!;
    type(doc.id, 'a');
    useWorkspace.getState().updateDoc(doc.id, { lastRecoveryAt: Date.now() });
    await autosaveTick(Date.now());
    expect(await mem().recoveryList()).toHaveLength(0);
    await autosaveTick(Date.now() + 31_000);
    expect(await mem().recoveryList()).toHaveLength(1);
  });

  it('AutoSave to file writes saved documents silently', async () => {
    await mem().writeFile('/docs/auto.txt', new TextEncoder().encode('v1'));
    const doc = (await openPath('/docs/auto.txt'))!;
    type(doc.id, ' v2');
    useSettings.setState({ autoSaveToFile: true });
    await autosaveTick();
    expect(text('/docs/auto.txt')).toBe('v1 v2\n');
    expect(getDoc(doc.id)!.dirty).toBe(false);
  });

  it('renames, duplicates and trashes files', async () => {
    await mem().writeFile('/docs/old.txt', new TextEncoder().encode('x'));
    const doc = (await openPath('/docs/old.txt'))!;
    const p = renameDoc(doc.id);
    await answer('ok', 'new.txt');
    await p;
    expect(getDoc(doc.id)!.path).toBe('/docs/new.txt');
    expect(mem().files.has('/docs/old.txt')).toBe(false);

    await duplicatePath('/docs/new.txt');
    expect(mem().files.has('/docs/new (copy).txt')).toBe(true);

    // An open file cannot be trashed.
    await trashPath('/docs/new.txt');
    expect(mem().files.has('/docs/new.txt')).toBe(true);

    const t = trashPath('/docs/new (copy).txt');
    await answer('ok');
    await t;
    expect(mem().files.has('/docs/new (copy).txt')).toBe(false);
  });

  it('edits made during a save keep the document dirty', async () => {
    const doc = newDocument('docs')!;
    type(doc.id, 'a');
    mem().queueDialog('/docs/race.html');
    const orig = mem().writeFile;
    mem().writeFile = async (path, data) => {
      type(doc.id, 'b'); // user keeps typing while the write is in flight
      return orig(path, data);
    };
    await saveDoc(doc.id);
    expect(getDoc(doc.id)!.dirty).toBe(true);
  });

  it('opens files handed over by the system, skipping ones it cannot open', async () => {
    const enc = new TextEncoder();
    mem().files.set('C:\\Users\\me\\Notes.txt', { data: enc.encode('hello'), modified: 1 });
    mem().files.set('/home/me/old.doc', { data: enc.encode('x'), modified: 1 });
    await openHandedFiles(['C:\\Users\\me\\Notes.txt', '/home/me/old.doc']);
    const docs = useWorkspace.getState().docs;
    expect(docs.map((d) => d.title)).toEqual(['Notes.txt']);
    expect(useWorkspace.getState().module).toBe('docs');
    expect(useUi.getState().toasts.some((t) => t.title.includes('old.doc'))).toBe(true);
    // Handing over the same file again activates it instead of opening a second copy.
    await openHandedFiles(['C:\\Users\\me\\Notes.txt']);
    expect(useWorkspace.getState().docs).toHaveLength(1);
  });
});

describe('Save a Copy and overwrite checks', () => {
  beforeEach(() => {
    clearAdapters();
    registerAdapter(docsAdapter);
  });

  it('writes a copy and leaves the open document and its file alone', async () => {
    mem().files.set('/docs/orig.html', { data: new TextEncoder().encode('<p>original</p>'), modified: 1 });
    const s = (await openPath('/docs/orig.html'))!;
    getEditor(s.id)!.commands.setContent('<p>changed</p>');
    useWorkspace.getState().markEdited(s.id);
    mem().queueDialog('/docs/orig.html');
    expect(await saveDoc(s.id, { copy: true })).toBe(false); // a copy can't replace its own original
    mem().queueDialog('/docs/copy.html');
    expect(await saveDoc(s.id, { copy: true })).toBe(true);
    expect(text('/docs/copy.html')).toContain('changed');
    expect(text('/docs/orig.html')).toBe('<p>original</p>');
    expect(getDoc(s.id)).toMatchObject({ path: '/docs/orig.html', dirty: true });
  });

  it('asks before replacing a file another app changed', async () => {
    mem().files.set('/docs/shared.html', { data: new TextEncoder().encode('<p>a</p>'), modified: 1 });
    const s = (await openPath('/docs/shared.html'))!;
    getEditor(s.id)!.commands.setContent('<p>mine</p>');
    useWorkspace.getState().markEdited(s.id);
    mem().files.set('/docs/shared.html', { data: new TextEncoder().encode('<p>theirs</p>'), modified: 99 });
    // Auto-save never overwrites it.
    expect(await saveDoc(s.id, { silent: true })).toBe(false);
    const saving = saveDoc(s.id);
    await answer('Cancel');
    expect(await saving).toBe(false);
    expect(text('/docs/shared.html')).toBe('<p>theirs</p>');
    const again = saveDoc(s.id);
    await answer('ok') // "Replace";
    expect(await again).toBe(true);
    expect(text('/docs/shared.html')).toContain('mine');
    // Saved: no warning next time.
    getEditor(s.id)!.commands.setContent('<p>mine 2</p>');
    useWorkspace.getState().markEdited(s.id);
    expect(await saveDoc(s.id, { silent: true })).toBe(true);
  });
});
