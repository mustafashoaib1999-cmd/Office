import { memo } from 'react';
import type { PageSetup } from './pageSetup';
import { twipsToPx } from './pageSetup';

/** Locales that measure in inches; everyone else gets centimetres. */
const INCH_LOCALES = /^(en-US|en-LR|my)/i;
export function rulerUnit(lang = typeof navigator === 'undefined' ? 'en-US' : navigator.language): 'in' | 'cm' {
  return INCH_LOCALES.test(lang) ? 'in' : 'cm';
}

export interface Tick {
  x: number;
  size: 'major' | 'mid' | 'minor';
  label?: string;
}

/**
 * Tick positions (in screen px, relative to the page's left edge) for a word-processor style
 * ruler whose zero sits at the left margin and counts outwards in both directions.
 */
export function rulerTicks(page: PageSetup, zoom: number, unit: 'in' | 'cm'): Tick[] {
  const scale = zoom / 100;
  const width = twipsToPx(page.width) * scale;
  const origin = twipsToPx(page.margins.left) * scale;
  const perUnit = (unit === 'in' ? 96 : 96 / 2.54) * scale;
  const steps = unit === 'in' ? 8 : 4; // 1/8 in, 0.25 cm
  const out: Tick[] = [];
  const first = Math.ceil((-origin / perUnit) * steps);
  const last = Math.floor(((width - origin) / perUnit) * steps);
  for (let i = first; i <= last; i++) {
    const x = origin + (i / steps) * perUnit;
    if (i % steps === 0) {
      out.push({ x, size: 'major', label: i === 0 ? undefined : String(Math.abs(i / steps)) });
    } else if (i % (steps / 2) === 0) {
      out.push({ x, size: 'mid' });
    } else if (scale >= 0.6) {
      out.push({ x, size: 'minor' });
    }
  }
  return out;
}

/** Horizontal ruler: margins shaded, text area white, ticks counted from the left margin. */
export const Ruler = memo(function Ruler({ page, zoom }: { page: PageSetup; zoom: number }) {
  const unit = rulerUnit();
  const scale = zoom / 100;
  const width = twipsToPx(page.width) * scale;
  const left = twipsToPx(page.margins.left) * scale;
  const right = twipsToPx(page.margins.right) * scale;
  const ticks = rulerTicks(page, zoom, unit);
  return (
    <div className="ruler-strip" aria-hidden="true">
      <div className="ruler" style={{ width }} title={`Margins: ${(page.margins.left / 1440).toFixed(2)}″ left, ${(page.margins.right / 1440).toFixed(2)}″ right`}>
        <div className="ruler-text" style={{ left, right }} />
        <svg width={width} height={22}>
          {ticks.map((t, i) =>
            t.label ? (
              <text key={i} x={t.x} y={15} textAnchor="middle">
                {t.label}
              </text>
            ) : (
              <line key={i} x1={t.x} x2={t.x} y1={t.size === 'major' ? 6 : t.size === 'mid' ? 8 : 10} y2={t.size === 'major' ? 16 : t.size === 'mid' ? 14 : 12} />
            ),
          )}
        </svg>
        <span className="ruler-marker left" style={{ left }} />
        <span className="ruler-marker right" style={{ left: width - right }} />
      </div>
    </div>
  );
});
