import type { DocKind } from '../core/fileTypes';

/** The suite's own app icons (folded-page style), served from public/icons. */
const SRC: Record<DocKind | 'suite', string> = {
  docs: '/icons/docs.svg',
  grid: '/icons/sheets.svg',
  reader: '/icons/pdf.svg',
  slides: '/icons/slides.svg',
  suite: '/icons/suite.svg',
};

export function AppIcon({ kind, size = 18, className = '' }: { kind: DocKind | 'suite'; size?: number; className?: string }) {
  return (
    <img
      src={SRC[kind]}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
      className={`app-icon ${className}`.trim()}
    />
  );
}
