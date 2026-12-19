import { registerAdapter } from './services/adapters';
import { docsAdapter } from './modules/docs/adapter';
import { gridAdapter } from './modules/grid/adapter';
import { registerGridCommands } from './modules/grid/commands';
import { readerAdapter } from './modules/reader/adapter';
import { registerReaderCommands } from './modules/reader/commands';
import { registerGlobalCommands } from './app/globalCommands';
import { registerDocsCommands } from './modules/docs/commands';
import { slidesAdapter, warmSlides } from './modules/slides/adapter';
import { registerSlidesCommands } from './modules/slides/commands';
import { handleGlobalKey } from './services/commands';
import { installZoomInput, nativePinch } from './services/zoom';
import { closeAll, openHandedFiles, refreshRecents, refreshRecovery, startAutosave } from './services/documents';
import { useSettings } from './state/settings';
import { useWorkspace, activeDoc } from './state/workspace';
import { platform } from './platform';
import { basename } from './core/path';
import { kindForPath } from './core/fileTypes';
import { markSplashSeen } from './app/AppSplash';
import { useUi, toast, errorMessage } from './state/ui';

let started = false;

/** One-time application start-up: adapters, commands, persisted state, autosave, window hooks. */
export async function bootstrap(): Promise<void> {
  if (started) return;
  started = true;

  registerAdapter(docsAdapter);
  registerAdapter(gridAdapter);
  registerAdapter(readerAdapter);
  registerAdapter(slidesAdapter);
  registerGlobalCommands();
  registerDocsCommands();
  registerGridCommands();
  registerReaderCommands();
  registerSlidesCommands();
  warmSlides();

  installZoomInput();
  platform().onNativePinch?.(nativePinch);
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

  // Files handed over by the OS at launch: ask for them first, so the app can go straight to
  // them instead of showing Home (or other documents) while they load.
  let launchFiles: string[] = [];
  try {
    launchFiles = await platform().takeLaunchFiles();
  } catch (e) {
    console.error('reading launch files failed', e);
  }
  if (launchFiles.length) {
    for (const f of launchFiles) {
      const k = kindForPath(f);
      if (k) markSplashSeen(k);
    }
    useUi.setState({ launch: { name: basename(launchFiles[0]), kind: kindForPath(launchFiles[0]), count: launchFiles.length } });
  }

  await useSettings.getState().load();
  await Promise.all([refreshRecents(), refreshRecovery()]);
  startAutosave();

  platform().onCloseRequested(() => closeAll());

  // Documents opened from Windows/Linux ("Open with", double-click) or dropped on the window.
  platform().onOpenFiles((paths) => void openHandedFiles(paths));
  try {
    await openHandedFiles(launchFiles);
  } catch (e) {
    console.error('opening launch files failed', e);
  } finally {
    // Shows the document, or Home if none of the files could be opened (with a message).
    useUi.setState({ launch: null });
  }

  // Window title follows the active document.
  useWorkspace.subscribe(() => {
    const d = activeDoc();
    platform().setWindowTitle(d ? `${d.dirty ? '• ' : ''}${d.title} — Qalam Office` : 'Qalam Office');
  });
}
