import { Sheet, FileType2, Cloud, CheckCircle2, Circle } from 'lucide-react';

const INFO = {
  grid: {
    icon: Sheet,
    title: 'Tessera Grid',
    color: 'var(--grid)',
    phase: 3,
    blurb: 'The spreadsheet module is next on the roadmap after Docs.',
    items: ['Virtualised canvas grid', 'Formula engine (HyperFormula) in a worker', 'Cell formatting & number formats', 'Sort, filter, charts', 'XLSX / CSV / ODS import & export'],
  },
  reader: {
    icon: FileType2,
    title: 'Tessera Reader',
    color: 'var(--reader)',
    phase: 4,
    blurb: 'The PDF reader is built on PDF.js (rendering) and pdf-lib (saving changes).',
    items: ['Fast virtualised page rendering', 'Search, text selection, outline & thumbnails', 'Highlights, notes, ink, shapes', 'Rotate, reorder, merge, split, extract pages', 'Print & save annotations into the PDF'],
  },
  drive: {
    icon: Cloud,
    title: 'Google Drive',
    color: 'var(--accent)',
    phase: 5,
    blurb: 'Drive integration uses your own free Google Cloud OAuth client — no third-party servers.',
    items: ['Secure OAuth 2.0 (PKCE) sign-in, tokens in the OS keychain', 'Browse, search, upload & download', 'Offline copies with background sync', 'Conflict detection — never silently overwrites', 'Google Docs/Sheets import as DOCX/XLSX'],
  },
} as const;

/** Shown for modules whose engines are not built yet. States plainly what is coming. */
export function ModuleStart({ module }: { module: keyof typeof INFO }) {
  const i = INFO[module];
  return (
    <div className="module-start anim-module" style={{ '--card': i.color } as React.CSSProperties}>
      <div className="ms-icon">
        <i.icon size={40} strokeWidth={1.4} />
      </div>
      <h1>{i.title}</h1>
      <p className="ms-status">
        <Circle size={9} fill="currentColor" /> Not available yet — scheduled for roadmap Phase {i.phase}
      </p>
      <p className="muted">{i.blurb}</p>
      <ul className="ms-list">
        {i.items.map((t) => (
          <li key={t}>
            <CheckCircle2 size={15} /> {t}
          </li>
        ))}
      </ul>
    </div>
  );
}
