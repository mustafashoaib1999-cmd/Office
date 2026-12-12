import { Search, Circle, CheckCircle2, Loader2 } from 'lucide-react';
import { useSettings } from '../state/settings';
import { useUi } from '../state/ui';
import { useActiveDoc, useWorkspace } from '../state/workspace';
import { getCommand, useCommands } from '../services/commands';
import { useTick } from '../state/tick';
import { CommandButton } from '../components/Ribbon';
import { formatShortcut } from '../core/shortcuts';

const MODULE_TITLES: Record<string, string> = {
  home: 'Home',
  docs: 'Docs',
  grid: 'Grid',
  reader: 'Reader',
  drive: 'Google Drive',
  settings: 'Settings',
};

export function TopBar() {
  const qat = useSettings((s) => s.quickAccess);
  useCommands((s) => s.version);
  useTick((s) => s.n);
  const module = useWorkspace((s) => s.module);
  const doc = useActiveDoc();

  return (
    <header className="topbar">
      <div className="qat" aria-label="Quick Access Toolbar">
        {qat.map((id) => {
          const c = getCommand(id);
          return c ? <CommandButton key={id} cmd={c} /> : null;
        })}
      </div>
      <div className="topbar-title">
        {doc ? (
          <>
            <span className="doc-title">{doc.title}</span>
            <span className="save-state">
              {doc.saving ? (
                <>
                  <Loader2 size={12} className="spin" /> Saving…
                </>
              ) : doc.dirty ? (
                <>
                  <Circle size={8} fill="currentColor" /> {doc.path ? 'Edited' : 'Not saved'}
                </>
              ) : (
                <>
                  <CheckCircle2 size={12} /> Saved
                </>
              )}
            </span>
          </>
        ) : (
          <span className="doc-title">Tessera Office · {MODULE_TITLES[module]}</span>
        )}
      </div>
      <button className="search-box" onClick={() => useUi.getState().setPalette(true)} aria-label="Search commands">
        <Search size={14} />
        <span>Search commands and files</span>
        <kbd>{formatShortcut('Alt+Q')}</kbd>
      </button>
    </header>
  );
}
