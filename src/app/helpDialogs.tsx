import { showDialog } from '../state/ui';
import { useCommands } from '../services/commands';
import { formatShortcut } from '../core/shortcuts';
import { platform } from '../platform';
import { CURRENT_PHASE } from '../core/fileTypes';

export function showShortcuts() {
  const cmds = [...useCommands.getState().commands.values()]
    .filter((c) => c.shortcut && !c.plannedPhase)
    .sort((a, b) => a.category.localeCompare(b.category) || a.label.localeCompare(b.label));
  const groups = new Map<string, typeof cmds>();
  for (const c of cmds) groups.set(c.category, [...(groups.get(c.category) ?? []), c]);
  void showDialog({
    title: 'Keyboard shortcuts',
    message: (
      <div className="shortcut-list">
        {[...groups].map(([cat, list]) => (
          <section key={cat}>
            <h3>{cat}</h3>
            {list.map((c) => (
              <div className="shortcut-row" key={c.id}>
                <span>{c.label}</span>
                <kbd>{formatShortcut(c.shortcut!)}</kbd>
              </div>
            ))}
          </section>
        ))}
      </div>
    ),
    buttons: [{ label: 'Close', value: 'ok', primary: true }],
  });
}

export async function showAbout() {
  const info = await platform().appInfo();
  void showDialog({
    title: 'About Tessera Office',
    message: (
      <div className="about">
        <img src="/logo.svg" alt="" width={56} height={56} />
        <p>
          <strong>Tessera Office</strong> {info.version}
          <br />
          Free documents, spreadsheets and PDFs — offline first.
        </p>
        <p className="muted">
          Development phase {CURRENT_PHASE} of 7 · Licensed GPL-3.0-or-later · Platform: {info.platform}
          <br />
          Data folder: <code>{info.dataDir}</code>
        </p>
      </div>
    ),
    buttons: [{ label: 'Close', value: 'ok', primary: true }],
  });
}
