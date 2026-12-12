import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, FileText, Sheet, FileType2, CornerDownLeft } from 'lucide-react';
import { useUi } from '../state/ui';
import { useCommands, commandApplies, isEnabled, disabledReason, runCommand, type Command } from '../services/commands';
import { useWorkspace } from '../state/workspace';
import { openPath } from '../services/documents';
import { fuzzyScore } from '../core/fuzzy';
import { formatShortcut } from '../core/shortcuts';
import { shortenPath } from '../core/path';
import type { RecentFile } from '../platform';

type Entry = { type: 'cmd'; cmd: Command } | { type: 'file'; file: RecentFile };
const FILE_ICON = { docs: FileText, grid: Sheet, reader: FileType2 };

export function CommandPalette() {
  const open = useUi((s) => s.paletteOpen);
  if (!open) return null;
  return <Palette />;
}

function Palette() {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const commands = useCommands((s) => s.commands);
  const recents = useWorkspace((s) => s.recents);
  const listRef = useRef<HTMLDivElement>(null);
  const close = () => useUi.getState().setPalette(false);

  const entries = useMemo<Entry[]>(() => {
    const cmds = [...commands.values()].filter((c) => commandApplies(c));
    const scored: { e: Entry; s: number }[] = [];
    for (const c of cmds) {
      const s = q ? Math.max(fuzzyScore(q, c.label), fuzzyScore(q, `${c.category} ${c.label} ${c.keywords ?? ''}`) - 50) : 0;
      if (s >= 0) scored.push({ e: { type: 'cmd', cmd: c }, s: s + (isEnabled(c) ? 0 : -300) });
    }
    if (q) {
      for (const f of recents) {
        const s = fuzzyScore(q, f.name);
        if (s >= 0) scored.push({ e: { type: 'file', file: f }, s: s - 20 });
      }
    }
    if (!q) {
      return scored
        .filter((x) => x.e.type === 'cmd' && isEnabled(x.e.cmd))
        .sort((a, b) => (a.e as { cmd: Command }).cmd.category.localeCompare((b.e as { cmd: Command }).cmd.category))
        .slice(0, 40)
        .map((x) => x.e);
    }
    return scored.sort((a, b) => b.s - a.s).slice(0, 40).map((x) => x.e);
  }, [q, commands, recents]);

  useEffect(() => setSel(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector('.selected')?.scrollIntoView({ block: 'nearest' });
  }, [sel]);

  const run = (e: Entry | undefined) => {
    if (!e) return;
    if (e.type === 'cmd' && !isEnabled(e.cmd)) return;
    close();
    if (e.type === 'cmd') setTimeout(() => void runCommand(e.cmd.id), 0);
    else void openPath(e.file.path);
  };

  return (
    <div className="modal-backdrop palette-backdrop anim-fade" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="palette anim-drop" role="dialog" aria-label="Search commands">
        <div className="palette-input">
          <Search size={16} />
          <input
            autoFocus
            placeholder="Search commands and recent files"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') close();
              else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSel((s) => Math.min(entries.length - 1, s + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSel((s) => Math.max(0, s - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                run(entries[sel]);
              }
            }}
          />
        </div>
        <div className="palette-list" ref={listRef} role="listbox">
          {entries.length === 0 && <div className="palette-empty">No matching commands or files</div>}
          {entries.map((e, i) => {
            if (e.type === 'file') {
              const Icon = FILE_ICON[e.file.kind];
              return (
                <div key={`f:${e.file.path}`} role="option" aria-selected={i === sel} className={`palette-item${i === sel ? ' selected' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => run(e)}>
                  <Icon size={16} />
                  <span className="palette-label">{e.file.name}</span>
                  <span className="palette-meta">{shortenPath(e.file.path, 40)}</span>
                </div>
              );
            }
            const c = e.cmd;
            const enabled = isEnabled(c);
            return (
              <div
                key={c.id}
                role="option"
                aria-selected={i === sel}
                aria-disabled={!enabled}
                className={`palette-item${i === sel ? ' selected' : ''}${enabled ? '' : ' disabled'}`}
                onMouseEnter={() => setSel(i)}
                onClick={() => run(e)}
                title={disabledReason(c) ?? c.description}
              >
                {c.icon ? <c.icon size={16} /> : <span style={{ width: 16 }} />}
                <span className="palette-label">{c.label}</span>
                <span className="palette-meta">{c.plannedPhase ? `Phase ${c.plannedPhase}` : c.category}</span>
                {c.shortcut && <kbd>{formatShortcut(c.shortcut)}</kbd>}
                {i === sel && enabled && <CornerDownLeft size={13} className="muted" />}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
