import { useEffect } from 'react';
import { useSettings } from '../state/settings';

/** Mix a hex colour with white (amount > 0) or black (amount < 0). */
export function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) =>
    Math.round(amount >= 0 ? v + (255 - v) * amount : v * (1 + amount)),
  );
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

export function useTheme(): void {
  const theme = useSettings((s) => s.theme);
  const accent = useSettings((s) => s.accent);
  const reduceMotion = useSettings((s) => s.reduceMotion);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && mq.matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);

  useEffect(() => {
    const r = document.documentElement.style;
    r.setProperty('--accent', accent);
    r.setProperty('--accent-hover', shade(accent, -0.12));
    r.setProperty('--accent-soft', `${accent}1f`);
    r.setProperty('--accent-softer', `${accent}12`);
  }, [accent]);

  useEffect(() => {
    document.documentElement.dataset.motion = reduceMotion ? 'reduce' : 'full';
  }, [reduceMotion]);
}
