import { useEffect, useState } from 'react';
import { Sun, Moon, Monitor, FolderOpen, Trash2, RotateCcw } from 'lucide-react';
import { useSettings, ACCENTS, DEFAULT_SETTINGS, type ThemeMode } from '../../state/settings';
import { platform, type AppInfo } from '../../platform';
import { useCommands } from '../../services/commands';
import { refreshRecents } from '../../services/documents';
import { confirmDialog, toast } from '../../state/ui';
import { formatShortcut } from '../../core/shortcuts';

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="set-row">
      <div>
        <div className="set-label">{label}</div>
        {hint && <div className="set-hint">{hint}</div>}
      </div>
      <div className="set-control">{children}</div>
    </div>
  );
}

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button role="switch" aria-checked={checked} aria-label={label} className={`switch${checked ? ' on' : ''}`} onClick={() => onChange(!checked)}>
      <span className="switch-knob" />
    </button>
  );
}

export function Settings() {
  const s = useSettings();
  const commands = useCommands((c) => c.commands);
  const [info, setInfo] = useState<AppInfo | null>(null);
  useEffect(() => void platform().appInfo().then(setInfo), []);

  const themes: { v: ThemeMode; label: string; icon: typeof Sun }[] = [
    { v: 'light', label: 'Light', icon: Sun },
    { v: 'dark', label: 'Dark', icon: Moon },
    { v: 'system', label: 'System', icon: Monitor },
  ];

  const qatCandidates = [...commands.values()].filter((c) => c.icon && !c.plannedPhase && /^(file|edit|view|docs|grid)\./.test(c.id));

  return (
    <div className="settings anim-module">
      <div className="settings-inner">
        <h1>Settings</h1>

        <section className="set-section">
          <h2>Appearance</h2>
          <Row label="Theme">
            <div className="segmented" role="radiogroup" aria-label="Theme">
              {themes.map((t) => (
                <button key={t.v} role="radio" aria-checked={s.theme === t.v} className={s.theme === t.v ? 'selected' : ''} onClick={() => void s.set('theme', t.v)}>
                  <t.icon size={14} /> {t.label}
                </button>
              ))}
            </div>
          </Row>
          <Row label="Accent colour">
            <div className="swatches" role="radiogroup" aria-label="Accent colour">
              {ACCENTS.map((a) => (
                <button
                  key={a.value}
                  role="radio"
                  aria-checked={s.accent.toLowerCase() === a.value.toLowerCase()}
                  title={a.name}
                  className={`swatch${s.accent.toLowerCase() === a.value.toLowerCase() ? ' selected' : ''}`}
                  style={{ background: a.value }}
                  onClick={() => void s.set('accent', a.value)}
                />
              ))}
              <label className="swatch custom" title="Custom colour" style={{ background: s.accent }}>
                <input type="color" value={s.accent} onChange={(e) => void s.set('accent', e.target.value)} aria-label="Custom accent colour" />
              </label>
            </div>
          </Row>
          <Row label="Reduce motion" hint="Turn off animations and transitions.">
            <Switch label="Reduce motion" checked={s.reduceMotion} onChange={(v) => void s.set('reduceMotion', v)} />
          </Row>
          <Row label="Show status bar">
            <Switch label="Show status bar" checked={s.showStatusBar} onChange={(v) => void s.set('showStatusBar', v)} />
          </Row>
          <Row label="Your name" hint="Used in the greeting, and later for comments and tracked changes.">
            <input className="input" style={{ width: 220 }} defaultValue={s.userName} onBlur={(e) => void s.set('userName', e.target.value.trim())} />
          </Row>
        </section>

        <section className="set-section">
          <h2>Saving & recovery</h2>
          <Row label="Recovery snapshot interval" hint="Unsaved work is copied to the app data folder this often, so a crash never loses more.">
            <select className="input" value={s.recoveryInterval} onChange={(e) => void s.set('recoveryInterval', Number(e.target.value))}>
              {[10, 30, 60, 120, 300].map((n) => (
                <option key={n} value={n}>
                  {n < 60 ? `${n} seconds` : `${n / 60} minute${n > 60 ? 's' : ''}`}
                </option>
              ))}
            </select>
          </Row>
          <Row label="AutoSave to file" hint="Write changes straight into files that have already been saved once (checked every 5 seconds).">
            <Switch label="AutoSave to file" checked={s.autoSaveToFile} onChange={(v) => void s.set('autoSaveToFile', v)} />
          </Row>
          <Row label="Default save folder" hint={s.defaultSaveFolder ?? `Documents folder${info?.documentsDir ? ` (${info.documentsDir})` : ''}`}>
            <button
              className="btn"
              onClick={async () => {
                const r = await platform().openDialog({ directory: true, title: 'Choose default save folder' });
                if (r?.[0]) await s.set('defaultSaveFolder', r[0]);
              }}
            >
              <FolderOpen size={14} /> Choose…
            </button>
            {s.defaultSaveFolder && (
              <button className="btn" onClick={() => void s.set('defaultSaveFolder', null)}>
                <RotateCcw size={14} /> Reset
              </button>
            )}
          </Row>
        </section>

        <section className="set-section">
          <h2>Files</h2>
          <Row label="Recent files to remember">
            <select className="input" value={s.recentLimit} onChange={(e) => void s.set('recentLimit', Number(e.target.value)).then(refreshRecents)}>
              {[10, 25, 50, 100, 200].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </Row>
          <Row label="Clear recent files" hint="Pinned files are kept.">
            <button
              className="btn btn-danger"
              onClick={async () => {
                if (await confirmDialog('Clear recent files?', 'Unpinned entries are removed from the list. Files are not deleted.', 'Clear', true)) {
                  await platform().recentClear(false);
                  await refreshRecents();
                  toast('success', 'Recent files cleared');
                }
              }}
            >
              <Trash2 size={14} /> Clear
            </button>
          </Row>
        </section>

        <section className="set-section">
          <h2>Quick Access Toolbar</h2>
          <p className="set-hint">Choose commands for the toolbar at the top of the window. You can also right-click any ribbon button.</p>
          <div className="qat-grid">
            {qatCandidates.map((c) => {
              const on = s.quickAccess.includes(c.id);
              return (
                <label key={c.id} className="check">
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => void s.set('quickAccess', on ? s.quickAccess.filter((x) => x !== c.id) : [...s.quickAccess, c.id])}
                  />
                  {c.icon && <c.icon size={14} />} {c.label}
                </label>
              );
            })}
          </div>
          <button className="btn" onClick={() => void s.set('quickAccess', DEFAULT_SETTINGS.quickAccess)}>
            <RotateCcw size={14} /> Restore defaults
          </button>
        </section>

        <section className="set-section">
          <h2>Keyboard shortcuts</h2>
          <p className="set-hint">Custom key bindings are planned; these are the current defaults.</p>
          <div className="shortcut-list compact">
            {[...commands.values()]
              .filter((c) => c.shortcut && !c.plannedPhase)
              .sort((a, b) => a.category.localeCompare(b.category) || a.label.localeCompare(b.label))
              .map((c) => (
                <div className="shortcut-row" key={c.id}>
                  <span>
                    <span className="muted">{c.category} · </span>
                    {c.label}
                  </span>
                  <kbd>{formatShortcut(c.shortcut!)}</kbd>
                </div>
              ))}
          </div>
        </section>

        <section className="set-section">
          <h2>About</h2>
          <p>
            Tessera Office {info?.version} · {info?.platform}
            <br />
            <span className="muted">Data folder: {info?.dataDir}</span>
          </p>
        </section>
      </div>
    </div>
  );
}
