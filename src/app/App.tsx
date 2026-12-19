import { useEffect } from 'react';
import { ModuleRail } from './ModuleRail';
import { TopBar } from './TopBar';
import { CommandPalette } from './CommandPalette';
import { Backstage } from './Backstage';
import { Home } from '../modules/home/Home';
import { DocsWorkspace } from '../modules/docs/DocsWorkspace';
import { GridWorkspace } from '../modules/grid/GridWorkspace';
import { ReaderWorkspace } from '../modules/reader/ReaderWorkspace';
import { SlidesWorkspace } from '../modules/slides/SlidesWorkspace';
import { Settings } from '../modules/settings/Settings';
import { DialogHost } from '../components/Dialogs';
import { ToastHost } from '../components/Toasts';
import { ContextMenuHost } from '../components/Menu';
import { useWorkspace } from '../state/workspace';
import { useSettings } from '../state/settings';
import { useTheme } from './useTheme';
import { AppSplash } from './AppSplash';
import { AppIcon } from '../components/AppIcon';
import { useUi } from '../state/ui';

const APP_COLOR: Record<string, string> = {
  home: 'var(--brand)',
  docs: 'var(--docs)',
  grid: 'var(--grid)',
  reader: 'var(--reader)',
  slides: 'var(--slides)',
  settings: 'var(--brand)',
};

export function App() {
  const module = useWorkspace((s) => s.module);
  const loaded = useSettings((s) => s.loaded);
  const launch = useUi((s) => s.launch);
  const docs = useWorkspace((s) => s.docs);
  // While a document is open in its module the start pane hides, like a desktop office editor.
  const editing = useWorkspace((s) => (s.module === 'docs' || s.module === 'grid' || s.module === 'reader' || s.module === 'slides') && !!s.activeByKind[s.module]);
  useTheme();

  // Keep the OS window title in sync and expose dirty state to the browser fallback.
  useEffect(() => {
    const dirty = docs.some((d) => d.dirty);
    (window as unknown as { __tesseraDirty?: boolean }).__tesseraDirty = dirty;
  }, [docs]);

  if (launch) {
    // Opened from the OS with a file: show only that file loading, never Home or older documents.
    // Dialogs stay available (a PDF password, a read error).
    return (
      <div className="launch-screen" style={{ '--app': launch.kind ? APP_COLOR[launch.kind] : 'var(--brand)' } as React.CSSProperties}>
        <div className="splash" role="status" aria-live="polite">
          {launch.kind ? <AppIcon kind={launch.kind} size={56} /> : <img src="/logo.svg" alt="" width={56} height={56} />}
          <div className="launch-name">
            Opening {launch.name}
            {launch.count > 1 ? ` and ${launch.count - 1} more` : ''}
          </div>
          <div className="splash-bar launch-bar" />
        </div>
        <DialogHost />
        <ToastHost />
      </div>
    );
  }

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
          {module === 'reader' && <ReaderWorkspace />}
          {module === 'slides' && <SlidesWorkspace />}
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
