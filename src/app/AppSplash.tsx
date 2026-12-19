import { useEffect, useRef, useState } from 'react';
import { AppIcon } from '../components/AppIcon';
import type { DocKind } from '../core/fileTypes';
import { useWorkspace } from '../state/workspace';
import { useSettings } from '../state/settings';

const APPS: Record<string, { name: string; kind: DocKind; color: string }> = {
  docs: { name: 'Qalam Docs', kind: 'docs', color: 'var(--docs)' },
  grid: { name: 'Qalam Sheets', kind: 'grid', color: 'var(--grid)' },
  reader: { name: 'Qalam PDF', kind: 'reader', color: 'var(--reader)' },
  slides: { name: 'Qalam Slides', kind: 'slides', color: 'var(--slides)' },
};

/**
 * Brief branded launch splash the first time each app is opened in a session, as desktop
 * office suites do. Purely decorative: it never blocks input (pointer-events: none) and is
 * skipped entirely when the user prefers reduced motion.
 */
/** Apps whose splash already showed (or that opened behind the launch screen) this session. */
const seenApps = new Set<string>();
/** The launch screen already introduced this app: don't cover the opened document with a splash. */
export function markSplashSeen(kind: string): void {
  seenApps.add(kind);
}

export function AppSplash() {
  const module = useWorkspace((s) => s.module);
  const reduce = useSettings((s) => s.reduceMotion);
  const seen = useRef(seenApps);
  const [shown, setShown] = useState<string | null>(null);

  useEffect(() => {
    if (!(module in APPS) || seen.current.has(module)) return;
    seen.current.add(module);
    if (reduce || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    setShown(module);
    const t = setTimeout(() => setShown(null), 900);
    return () => clearTimeout(t);
  }, [module, reduce]);

  if (!shown) return null;
  const a = APPS[shown];
  return (
    <div className="app-splash" style={{ '--app': a.color } as React.CSSProperties} aria-hidden="true">
      <div className="app-splash-icon">
        <AppIcon kind={a.kind} size={64} />
      </div>
      <div className="app-splash-name">{a.name}</div>
      <div className="app-splash-dots">
        <i />
        <i />
        <i />
        <i />
        <i />
      </div>
    </div>
  );
}
