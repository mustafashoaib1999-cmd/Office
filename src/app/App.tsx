import { useEffect } from 'react';
import { ModuleRail } from './ModuleRail';
import { TopBar } from './TopBar';
import { CommandPalette } from './CommandPalette';
import { Backstage } from './Backstage';
import { Home } from '../modules/home/Home';
import { DocsWorkspace } from '../modules/docs/DocsWorkspace';
import { GridWorkspace } from '../modules/grid/GridWorkspace';
import { ModuleStart } from '../modules/start/ModuleStart';
import { Settings } from '../modules/settings/Settings';
import { DialogHost } from '../components/Dialogs';
import { ToastHost } from '../components/Toasts';
import { ContextMenuHost } from '../components/Menu';
import { useWorkspace } from '../state/workspace';
import { useSettings } from '../state/settings';
import { useTheme } from './useTheme';
import { AppSplash } from './AppSplash';

const APP_COLOR: Record<string, string> = {
  home: 'var(--brand)',
  docs: 'var(--docs)',
  grid: 'var(--grid)',
  reader: 'var(--reader)',
  drive: 'var(--brand)',
  settings: 'var(--brand)',
};

export function App() {
  const module = useWorkspace((s) => s.module);
  const loaded = useSettings((s) => s.loaded);
  const docs = useWorkspace((s) => s.docs);
  // While a document is open in its module the start pane hides, like a desktop office editor.
  const editing = useWorkspace((s) => (s.module === 'docs' || s.module === 'grid' || s.module === 'reader') && !!s.activeByKind[s.module]);
  useTheme();

  // Keep the OS window title in sync and expose dirty state to the browser fallback.
  useEffect(() => {
    const dirty = docs.some((d) => d.dirty);
    (window as unknown as { __tesseraDirty?: boolean }).__tesseraDirty = dirty;
  }, [docs]);

  if (!loaded) {
    return (
      <div className="splash">
        <img src="/logo.svg" alt="" width={64} height={64} />
        <div className="splash-bar" />
      </div>
    );
  }

  return (
    <div className={`app${editing ? ' editing' : ''}`} data-module={module} style={{ '--app': APP_COLOR[module] } as React.CSSProperties}>
      {!editing && <ModuleRail />}
      <div className="main">
        <TopBar />
        <div className="module-area" key={module}>
          {module === 'home' && <Home />}
          {module === 'docs' && <DocsWorkspace />}
          {module === 'grid' && <GridWorkspace />}
          {(module === 'reader' || module === 'drive') && <ModuleStart module={module} />}
          {module === 'settings' && <Settings />}
        </div>
        <Backstage />
      </div>
      <AppSplash />
      <CommandPalette />
      <DialogHost />
      <ContextMenuHost />
      <ToastHost />
    </div>
  );
}
