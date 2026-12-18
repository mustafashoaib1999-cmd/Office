import { registerAdapter } from './services/adapters';
import { docsAdapter } from './modules/docs/adapter';
import { gridAdapter } from './modules/grid/adapter';
import { registerGridCommands } from './modules/grid/commands';
import { readerAdapter } from './modules/reader/adapter';
import { registerReaderCommands } from './modules/reader/commands';
import { registerGlobalCommands } from './app/globalCommands';
import { registerDocsCommands } from './modules/docs/commands';
import { handleGlobalKey } from './services/commands';
import { installZoomInput } from './services/zoom';
import { closeAll, openHandedFiles, refreshRecents, refreshRecovery, startAutosave } from './services/documents';
import { useSettings } from './state/settings';
import { useWorkspace, activeDoc } from './state/workspace';
import { platform } from './platform';
import { useUi, toast, errorMessage } from './state/ui';

let started = false;

/** One-time application start-up: adapters, commands, persisted state, autosave, window hooks. */
export async function bootstrap(): Promise<void> {
  if (started) return;
  started = true;

  registerAdapter(docsAdapter);
  registerAdapter(gridAdapter);
  registerAdapter(readerAdapter);
  registerGlobalCommands();
  registerDocsCommands();
  registerGridCommands();
  registerReaderCommands();

  installZoomInput();
  window.addEventListener('keydown', (e) => {
    // Dialogs and the command palette own the keyboard while open.
    const ui = useUi.getState();
    if (ui.dialogs.length || ui.paletteOpen) return;
    handleGlobalKey(e);
  });

  // Block the webview's own context menu outside editable fields (ours are custom).
  window.addEventListener('contextmenu', (e) => {
    const t = e.target as HTMLElement;
    if (!t.closest('input, textarea, [contenteditable="true"]')) e.preventDefault();
  });

  window.addEventListener('unhandledrejection', (e) => {
    console.error(e.reason);
    toast('error', 'Something went wrong', errorMessage(e.reason));
  });

  await useSettings.getState().load();
  await Promise.all([refreshRecents(), refreshRecovery()]);
  startAutosave();

  platform().onCloseRequested(() => closeAll());

  // Documents opened from Windows/Linux ("Open with", double-click) or dropped on the window.
  platform().onOpenFiles((paths) => void openHandedFiles(paths));
  try {
    await openHandedFiles(await platform().takeLaunchFiles());
  } catch (e) {
    console.error('opening launch files failed', e);
  }

  // Window title follows the active document.
  useWorkspace.subscribe(() => {
    const d = activeDoc();
    platform().setWindowTitle(d ? `${d.dirty ? '• ' : ''}${d.title} — Qalam Office` : 'Qalam Office');
  });
}
