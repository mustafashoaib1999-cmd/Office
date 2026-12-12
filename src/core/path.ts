/** Cross-platform path helpers that work for both POSIX and Windows paths. */

const SEP = /[\\/]/;

export function basename(p: string): string {
  const parts = p.split(SEP).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : p;
}

export function dirname(p: string): string {
  const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
  if (i < 0) return '';
  if (i === 0) return p[0];
  return p.slice(0, i);
}

/** Lower-case extension without the dot ("" when none). */
export function extname(p: string): string {
  const b = basename(p);
  const i = b.lastIndexOf('.');
  return i > 0 ? b.slice(i + 1).toLowerCase() : '';
}

export function stem(p: string): string {
  const b = basename(p);
  const i = b.lastIndexOf('.');
  return i > 0 ? b.slice(0, i) : b;
}

export function join(dir: string, name: string): string {
  if (!dir) return name;
  const sep = dir.includes('\\') && !dir.includes('/') ? '\\' : '/';
  return dir.endsWith('/') || dir.endsWith('\\') ? dir + name : dir + sep + name;
}

/** Replace (or add) the extension of a file name or path. */
export function withExtension(p: string, ext: string): string {
  const e = extname(p);
  const base = e ? p.slice(0, -(e.length + 1)) : p;
  return `${base}.${ext}`;
}

/** Shorten a path for display: keep the first segment and the last two. */
export function shortenPath(p: string, max = 48): string {
  if (p.length <= max) return p;
  const parts = p.split(SEP).filter(Boolean);
  if (parts.length <= 3) return '…' + p.slice(-max + 1);
  const sep = p.includes('\\') && !p.includes('/') ? '\\' : '/';
  return [parts[0], '…', ...parts.slice(-2)].join(sep);
}

export function formatBytes(n: number | null | undefined): string {
  if (n == null) return '';
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = n / 1024;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024;
    u++;
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[u]}`;
}
