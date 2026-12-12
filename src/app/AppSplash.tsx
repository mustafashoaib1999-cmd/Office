import { useEffect, useRef, useState } from 'react';
import { FileText, Sheet, FileType2, type LucideIcon } from 'lucide-react';
import { useWorkspace } from '../state/workspace';
import { useSettings } from '../state/settings';

const APPS: Record<string, { name: string; icon: LucideIcon; color: string }> = {
  docs: { name: 'Tessera Docs', icon: FileText, color: 'var(--docs)' },
  grid: { name: 'Tessera Grid', icon: Sheet, color: 'var(--grid)' },
  reader: { name: 'Tessera Reader', icon: FileType2, color: 'var(--reader)' },
};

/**
 * Brief branded launch splash the first time each app is opened in a session, as desktop
 * office suites do. Purely decorative: it never blocks input (pointer-events: none) and is
 * skipped entirely when the user prefers reduced motion.
 */
export function AppSplash() {
  const module = useWorkspace((s) => s.module);
  const reduce = useSettings((s) => s.reduceMotion);
  const seen = useRef(new Set<string>());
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
        <a.icon size={54} strokeWidth={1.3} />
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
