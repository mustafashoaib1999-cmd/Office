import { describe, expect, it } from 'vitest';
import { rulerTicks, rulerUnit } from './Ruler';
import { DEFAULT_PAGE } from './pageSetup';

describe('ruler', () => {
  it('counts inches from the left margin on a Letter page', () => {
    const ticks = rulerTicks(DEFAULT_PAGE, 100, 'in');
    const labels = ticks.filter((t) => t.label).map((t) => [t.label, Math.round(t.x)]);
    // 1in margin = 96px; label "1" sits one inch past the margin.
    expect(labels[0]).toEqual(['1', 0]); // the "1" to the left of the margin, at the page edge
    expect(labels).toContainEqual(['1', 192]);
    expect(labels).toContainEqual(['7', 768]);
    expect(Math.max(...ticks.map((t) => t.x))).toBeLessThanOrEqual(816);
  });
  it('scales with zoom and drops minor ticks when small', () => {
    const half = rulerTicks(DEFAULT_PAGE, 50, 'in');
    expect(half.some((t) => t.size === 'minor')).toBe(false);
    expect(half.find((t) => t.label === '7')!.x).toBeCloseTo(384);
  });
  it('picks centimetres outside inch locales', () => {
    expect(rulerUnit('en-US')).toBe('in');
    expect(rulerUnit('en-GB')).toBe('cm');
    expect(rulerUnit('de-DE')).toBe('cm');
  });
});
