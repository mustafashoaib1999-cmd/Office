import { useState } from "react";
import {
  Search,
  Circle,
  CheckCircle2,
  Loader2,
  LayoutGrid,
  Home,
  FileText,
  Sheet,
  FileType2,
  Cloud,
  Settings as Cog,
  type LucideIcon,
} from "lucide-react";
import { useSettings } from "../state/settings";
import { useUi } from "../state/ui";
import { useActiveDoc, useWorkspace, type ModuleId } from "../state/workspace";
import { getCommand, useCommands } from "../services/commands";
import { useTick } from "../state/tick";
import { CommandButton } from "../components/Ribbon";
import { Popover, type Anchor } from "../components/Popover";
import { formatShortcut } from "../core/shortcuts";

const MODULE_TITLES: Record<string, string> = {
  home: "Tessera Office",
  docs: "Tessera Docs",
  grid: "Tessera Grid",
  reader: "Tessera Reader",
  drive: "Google Drive",
  settings: "Options",
};

const APPS: { id: ModuleId; label: string; icon: LucideIcon; color: string }[] =
  [
    { id: "home", label: "Home", icon: Home, color: "var(--brand)" },
    { id: "docs", label: "Docs", icon: FileText, color: "var(--docs)" },
    { id: "grid", label: "Grid", icon: Sheet, color: "var(--grid)" },
    { id: "reader", label: "Reader", icon: FileType2, color: "var(--reader)" },
    { id: "drive", label: "Drive", icon: Cloud, color: "var(--brand)" },
  ];

function go(m: ModuleId) {
  useUi.getState().setBackstage(false);
  useWorkspace.getState().setModule(m);
}

/** App switcher: a grid of the suite's apps, opened from the title bar. */
function AppLauncher() {
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const module = useWorkspace((s) => s.module);
  return (
    <>
      <button
        className="tb-btn launcher-btn"
        aria-label="Switch app"
        title="Switch app"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAnchor(anchor ? null : { x: r.left, y: r.top, h: r.height });
        }}
      >
        <LayoutGrid size={17} />
      </button>
      {anchor && (
        <Popover
          anchor={anchor}
          onClose={() => setAnchor(null)}
          className="launcher"
        >
          <div className="launcher-title">Apps</div>
          <div className="launcher-grid">
            {APPS.map((a, i) => (
              <button
                key={a.id}
                className={`launcher-app${module === a.id ? " selected" : ""}`}
                style={{ "--c": a.color, "--i": i } as React.CSSProperties}
                onClick={() => {
                  setAnchor(null);
                  go(a.id);
                }}
              >
                <span className="launcher-icon">
                  <a.icon size={20} strokeWidth={1.7} />
                </span>
                {a.label}
              </button>
            ))}
          </div>
        </Popover>
      )}
    </>
  );
}

export function TopBar() {
  const qat = useSettings((s) => s.quickAccess);
  useCommands((s) => s.version);
  useTick((s) => s.n);
  const module = useWorkspace((s) => s.module);
  const doc = useActiveDoc();

  return (
    <header className="topbar titlebar">
      <div className="tb-left">
        <AppLauncher />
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
                    <Circle size={7} fill="currentColor" />{" "}
                    {doc.path ? "Edited" : "Not saved"}
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={12} /> Saved
                  </>
                )}
              </span>
              <span className="app-name">· {MODULE_TITLES[doc.kind]}</span>
            </>
          ) : (
            <span className="doc-title">{MODULE_TITLES[module]}</span>
          )}
        </div>
      </div>
      <button
        className="search-box"
        onClick={() => useUi.getState().setPalette(true)}
        aria-label="Search commands"
      >
        <Search size={14} />
        <span>Search</span>
        <kbd>{formatShortcut("Alt+Q")}</kbd>
      </button>
      <div className="tb-right">
        <button
          className="tb-btn"
          aria-label="Options"
          title={`Options (${formatShortcut("Ctrl+,")})`}
          onClick={() => go("settings")}
        >
          <Cog size={16} />
        </button>
      </div>
    </header>
  );
}
