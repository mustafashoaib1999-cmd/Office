import type { ReactNode } from 'react';
import { HardDrive, ShieldCheck } from 'lucide-react';
import { useSettings } from '../state/settings';
import { useActiveDoc } from '../state/workspace';

function ago(t: number | null): string {
  if (!t) return '';
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 10) return 'just now';
  if (s < 60) return `${s}s ago`;
  return `${Math.round(s / 60)} min ago`;
}

export function StatusBar({ left, right }: { left?: ReactNode; right?: ReactNode }) {
  const show = useSettings((s) => s.showStatusBar);
  const doc = useActiveDoc();
  if (!show) return null;
  return (
    <footer className="statusbar">
      <div className="status-left">{left}</div>
      <div className="status-right">
        {doc?.lastRecoveryAt && doc.dirty && (
          <span className="status-item status-recovery" title="Unsaved work is snapshotted for crash recovery">
            <ShieldCheck size={12} /> Recovery saved {ago(doc.lastRecoveryAt)}
          </span>
        )}
        {right}
        <span className="status-item status-offline" title="All data stays on this computer">
          <HardDrive size={12} /> Offline · Local
        </span>
      </div>
    </footer>
  );
}
