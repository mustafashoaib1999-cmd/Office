/**
 * Excel-style number formatting for display. Supports the format codes people actually use:
 * General, 0 / # / ? digit placeholders, thousands separators, decimals, %, scientific (0.00E+00),
 * literal text ("…", \x), [Red]-style colours, up to four sections (pos;neg;zero;text), "@" text,
 * and dates/times (yyyy yy mmmm mmm mm m dddd ddd dd d hh h mm ss AM/PM, [h] elapsed hours).
 */

export interface Formatted {
  text: string;
  color?: string;
}

const COLORS: Record<string, string> = {
  red: '#FF0000', blue: '#0000FF', green: '#008000', black: '#000000', white: '#FFFFFF',
  magenta: '#FF00FF', yellow: '#FFFF00', cyan: '#00FFFF',
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Excel serial (1900 system, epoch 1899-12-30) → UTC parts. */
export function serialToDate(serial: number) {
  const ms = Math.round((serial - 25569) * 86400000);
  const d = new Date(ms);
  return {
    y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), dow: d.getUTCDay(),
    h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds(), ms: d.getUTCMilliseconds(),
  };
}

export function dateToSerial(y: number, m: number, d: number, h = 0, mi = 0, s = 0): number {
  return Date.UTC(y, m - 1, d, h, mi, s) / 86400000 + 25569;
}

/** Split on ';' outside quotes and brackets. */
function sections(fmt: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  let br = false;
  for (let i = 0; i < fmt.length; i++) {
    const ch = fmt[i];
    if (ch === '\\' && !q) {
      cur += ch + (fmt[i + 1] ?? '');
      i++;
      continue;
    }
    if (ch === '"') q = !q;
    else if (!q && ch === '[') br = true;
    else if (!q && ch === ']') br = false;
    if (ch === ';' && !q && !br) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

/** Remove quoted literals and escapes, to inspect the format's tokens. */
const bare = (s: string) => s.replace(/"[^"]*"/g, '').replace(/\\./g, '').replace(/\[[^\]]*\]/g, (m) => (/^\[h+\]$|^\[m+\]$|^\[s+\]$/i.test(m) ? m : ''));

export const isDateFormat = (fmt: string) => {
  const b = bare(sections(fmt)[0]);
  return /[ydhs]|(?<![#0?.,])m/i.test(b) && !/[0#?]/.test(b.replace(/\.0+|s+\.0+/gi, ''));
};

function formatGeneral(v: number): string {
  if (!isFinite(v)) return v > 0 ? '∞' : '-∞';
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e11 || a < 1e-9) {
    return v.toExponential(5).replace(/\.?0+e/, 'E').replace(/E([+-])(\d)$/, 'E$10$2').toUpperCase();
  }
  // Up to 10 significant digits, trimmed.
  const s = Number(v.toPrecision(10)).toString();
  return s.includes('e') ? Number(v.toPrecision(10)).toFixed(10).replace(/\.?0+$/, '') : s;
}

function groupThousands(int: string): string {
  return int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function formatNumber(v: number, sec: string): string {
  // Literal pieces are kept in place; digits fill the numeric pattern.
  let pct = 0;
  let pattern = '';
  const pieces: { lit?: string; num?: true }[] = [];
  let inNum = false;
  for (let i = 0; i < sec.length; i++) {
    const ch = sec[i];
    if (ch === '"') {
      const j = sec.indexOf('"', i + 1);
      pieces.push({ lit: sec.slice(i + 1, j < 0 ? undefined : j) });
      i = j < 0 ? sec.length : j;
      inNum = false;
    } else if (ch === '\\') {
      pieces.push({ lit: sec[i + 1] ?? '' });
      i++;
      inNum = false;
    } else if (ch === '[') {
      const j = sec.indexOf(']', i);
      i = j < 0 ? sec.length : j;
    } else if (ch === '_') {
      pieces.push({ lit: ' ' });
      i++;
    } else if (ch === '*') {
      i++;
    } else if ('0#?.,'.includes(ch) || ((ch === 'E' || ch === 'e') && /[+-]/.test(sec[i + 1] ?? ''))) {
      if (!inNum) {
        pieces.push({ num: true });
        inNum = true;
      }
      if (ch === 'E' || ch === 'e') {
        pattern += sec.slice(i, i + 2);
        i++;
        while (sec[i + 1] === '0') pattern += sec[++i];
      } else pattern += ch;
    } else {
      if (ch === '%') pct++;
      pieces.push({ lit: ch });
      inNum = false;
    }
  }
  let x = Math.abs(v) * Math.pow(100, pct);
  let numText = '';
  const exp = /E[+-](0+)/i.exec(pattern);
  const main = pattern.replace(/E[+-]0+/i, '');
  // Trailing commas scale by thousands.
  const scale = /,+$/.exec(main.replace(/\..*$/, ''))?.[0].length ?? 0;
  x /= Math.pow(1000, scale);
  const [ip, dp = ''] = main.replace(/,+$/, '').split('.');
  const decimals = dp.replace(/[^0#?]/g, '').length;
  const minDec = dp.replace(/[^0]/g, '').length;
  const grouping = ip.includes(',');
  const minInt = ip.replace(/[^0]/g, '').length;
  if (exp) {
    let e = x === 0 ? 0 : Math.floor(Math.log10(x));
    let mant = x / Math.pow(10, e);
    if (Number(mant.toFixed(decimals)) >= 10) {
      mant /= 10;
      e++;
    }
    numText = `${mant.toFixed(decimals)}E${e < 0 ? '-' : '+'}${String(Math.abs(e)).padStart(exp[1].length, '0')}`;
  } else {
    let s = x.toFixed(decimals);
    let [i, d = ''] = s.split('.');
    while (d.length > minDec && d.endsWith('0')) d = d.slice(0, -1);
    if (i === '0' && minInt === 0) i = '';
    i = i.padStart(minInt, '0');
    if (grouping) i = groupThousands(i);
    s = d.length ? `${i}.${d}` : dp.length && dp.includes('0') ? `${i}.` : i;
    numText = s === '' ? '0' : s;
    if (s.endsWith('.') && !minDec) numText = s.slice(0, -1) || '0';
  }
  if (!pieces.some((p) => p.num)) {
    // A section of only literal text shows just that text.
    if (pieces.some((p) => p.lit && p.lit.trim())) return pieces.map((p) => p.lit).join('');
    pieces.push({ num: true });
  }
  return pieces.map((p) => (p.num ? numText : p.lit)).join('');
}

function formatDate(v: number, sec: string): string {
  const t = serialToDate(v);
  const hasAmPm = /AM\/PM|A\/P/i.test(sec);
  const tokens = sec.match(/"[^"]*"|\\.|\[[^\]]+\]|AM\/PM|A\/P|y+|m+|d+|h+|s+(\.0+)?|./gi) ?? [];
  // "m" means minutes when it follows h or precedes s.
  const out: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i];
    const lower = tk.toLowerCase();
    const prev = tokens.slice(0, i).reverse().find((x) => /^\[?[a-z]/i.test(x) && !/^(am\/pm|a\/p)$/i.test(x));
    const next = tokens.slice(i + 1).find((x) => /^[a-z]/i.test(x));
    if (tk.startsWith('"')) out.push(tk.slice(1, -1));
    else if (tk.startsWith('\\')) out.push(tk.slice(1));
    else if (/^\[h+\]$/i.test(tk)) out.push(String(Math.floor(v * 24)));
    else if (/^\[m+\]$/i.test(tk)) out.push(String(Math.floor(v * 1440)));
    else if (/^\[s+\]$/i.test(tk)) out.push(String(Math.floor(v * 86400)));
    else if (tk.startsWith('[')) continue;
    else if (lower.startsWith('y')) out.push(lower.length <= 2 ? String(t.y).slice(-2) : String(t.y));
    else if (lower.startsWith('m')) {
      const isMin = (prev && /^\[?h/i.test(prev)) || (next && /^s/i.test(next));
      if (isMin && lower.length <= 2) out.push(lower.length === 2 ? String(t.mi).padStart(2, '0') : String(t.mi));
      else if (lower.length === 1) out.push(String(t.m));
      else if (lower.length === 2) out.push(String(t.m).padStart(2, '0'));
      else if (lower.length === 3) out.push(MONTHS[t.m - 1].slice(0, 3));
      else if (lower.length === 5) out.push(MONTHS[t.m - 1][0]);
      else out.push(MONTHS[t.m - 1]);
    } else if (lower.startsWith('d')) {
      if (lower.length === 1) out.push(String(t.d));
      else if (lower.length === 2) out.push(String(t.d).padStart(2, '0'));
      else if (lower.length === 3) out.push(DAYS[t.dow].slice(0, 3));
      else out.push(DAYS[t.dow]);
    } else if (lower.startsWith('h')) {
      let h = t.h;
      if (hasAmPm) h = h % 12 || 12;
      out.push(lower.length >= 2 ? String(h).padStart(2, '0') : String(h));
    } else if (lower.startsWith('s')) {
      const frac = /\.(0+)/.exec(lower);
      let s = String(t.s).padStart(lower.replace(/\..*/, '').length >= 2 ? 2 : 1, '0');
      if (frac) s += '.' + String(t.ms).padStart(3, '0').slice(0, frac[1].length);
      out.push(s);
    } else if (/^am\/pm$/i.test(tk)) out.push(t.h < 12 ? 'AM' : 'PM');
    else if (/^a\/p$/i.test(tk)) out.push(t.h < 12 ? 'A' : 'P');
    else out.push(tk);
  }
  return out.join('');
}

/** Format a computed value for display. Strings pass through text sections; booleans are upper-case. */
export function formatValue(v: unknown, fmt: string | undefined): Formatted {
  if (v === null || v === undefined || v === '') return { text: '' };
  if (typeof v === 'boolean') return { text: v ? 'TRUE' : 'FALSE' };
  if (typeof v !== 'number') {
    const secs = fmt ? sections(fmt) : [];
    const textSec = secs.length === 4 ? secs[3] : secs.find((s) => s.includes('@'));
    if (textSec) return { text: textSec.replace(/"([^"]*)"/g, '$1').replace(/@/g, String(v)) };
    return { text: String(v) };
  }
  if (!fmt || /^general$/i.test(fmt.trim())) return { text: formatGeneral(v) };
  const secs = sections(fmt);
  let sec = secs[0];
  let val = v;
  if (secs.length >= 2 && v < 0) {
    sec = secs[1];
    val = -v;
  } else if (secs.length >= 3 && v === 0) sec = secs[2];
  const colorM = /\[(red|blue|green|black|white|magenta|yellow|cyan)\]/i.exec(sec);
  const color = colorM ? COLORS[colorM[1].toLowerCase()] : undefined;
  if (/^\s*@\s*$/.test(sec)) return { text: formatGeneral(v), color };
  if (/^general$/i.test(sec.replace(/\[[^\]]*\]/g, '').trim())) return { text: formatGeneral(val), color };
  let text: string;
  try {
    text = isDateFormat(sec) ? formatDate(val, sec) : formatNumber(val, sec);
  } catch {
    text = formatGeneral(v);
  }
  // A negative number in a single-section format keeps its minus sign (unless it rounds to zero).
  if (v < 0 && secs.length < 2 && !isDateFormat(sec) && /[1-9]/.test(text)) text = '-' + text;
  return { text, color };
}

/** Built-in formats offered in the ribbon (Excel codes). */
export const NUMBER_FORMATS: { id: string; label: string; code: string }[] = [
  { id: 'general', label: 'General', code: 'General' },
  { id: 'number', label: 'Number', code: '#,##0.00' },
  { id: 'currency', label: 'Currency', code: '"$"#,##0.00' },
  { id: 'accounting', label: 'Accounting', code: '"$"#,##0.00;("$"#,##0.00)' },
  { id: 'shortDate', label: 'Short Date', code: 'm/d/yyyy' },
  { id: 'longDate', label: 'Long Date', code: 'dddd, mmmm d, yyyy' },
  { id: 'time', label: 'Time', code: 'h:mm:ss AM/PM' },
  { id: 'percent', label: 'Percentage', code: '0.00%' },
  { id: 'scientific', label: 'Scientific', code: '0.00E+00' },
  { id: 'text', label: 'Text', code: '@' },
];

/** Change the number of decimals in a format (Increase/Decrease Decimal). */
export function bumpDecimals(fmt: string | undefined, dir: 1 | -1, sample: number): string {
  if (!fmt || /^general$/i.test(fmt)) {
    const s = formatGeneral(sample);
    const cur = s.includes('.') && !s.includes('E') ? s.split('.')[1].length : 0;
    const n = Math.max(0, cur + dir);
    return n ? `0.${'0'.repeat(n)}` : '0';
  }
  return sections(fmt)
    .map((sec) => {
      if (isDateFormat(sec)) return sec;
      const m = /(0)(\.0*)?(?![^"]*")/.exec(sec);
      if (!m) return sec;
      const at = sec.lastIndexOf(m[0]);
      const decs = (m[2] ?? '').length ? (m[2] ?? '').length - 1 : 0;
      const n = Math.max(0, decs + dir);
      return sec.slice(0, at) + '0' + (n ? '.' + '0'.repeat(n) : '') + sec.slice(at + m[0].length);
    })
    .join(';');
}
