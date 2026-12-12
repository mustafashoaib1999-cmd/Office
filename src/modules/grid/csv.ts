import type { Raw } from './engine';
import { parseInput, parseDateTime } from './engine';

/** Pick the delimiter that splits the first lines most consistently. */
export function detectDelimiter(text: string): string {
  const sample = text.split(/\r?\n/).slice(0, 10).filter((l) => l.length);
  let best = ',';
  let bestScore = -1;
  for (const d of [',', '\t', ';', '|']) {
    const counts = sample.map((l) => splitLine(l, d).length);
    if (!counts.length || counts[0] < 2) continue;
    const consistent = counts.filter((c) => c === counts[0]).length;
    const score = consistent * 100 + counts[0];
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}

function splitLine(line: string, d: string): string[] {
  return parseCsv(line, d)[0] ?? [];
}

/** RFC 4180 parser: quoted fields, doubled quotes, embedded delimiters and newlines. */
export function parseCsv(text: string, delimiter = ','): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else q = false;
      } else field += ch;
    } else if (ch === '"' && field === '') q = true;
    else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** CSV text → cell contents with types inferred (numbers, dates, booleans; leading-zero codes stay text). */
export function csvToRaws(text: string, delimiter = detectDelimiter(text)): { data: Raw[][]; formats: Map<string, string> } {
  const rows = parseCsv(text.replace(/^﻿/, ''), delimiter);
  const formats = new Map<string, string>();
  const data = rows.map((r, i) =>
    r.map((v, j) => {
      if (v === '') return null;
      // Keep zip codes, IDs and phone numbers with leading zeros as text.
      if (/^0\d+$/.test(v.trim()) || (/^\+?\d[\d -]{9,}$/.test(v.trim()) && !parseDateTime(v.trim()))) return `'${v}`;
      // Formulas in CSV are treated as text for safety (CSV injection).
      if (/^[=+\-@]/.test(v) && !/^[+-]?\d/.test(v)) return `'${v}`;
      const p = parseInput(v);
      if (p.fmt) formats.set(`${i},${j}`, p.fmt);
      return typeof p.raw === 'string' && !p.raw.startsWith("'") && (isFinite(Number(p.raw)) || /^(true|false)$/i.test(p.raw)) ? `'${p.raw}` : p.raw;
    }),
  );
  return { data, formats };
}

/** Quote a field when needed; neutralise leading formula characters so spreadsheets don't execute them. */
export function csvField(s: string, delimiter: string): string {
  let v = s;
  if (/^[=+\-@\t\r]/.test(v) && !/^[+-]?\d/.test(v)) v = `'${v}`;
  return /["\r\n]/.test(v) || v.includes(delimiter) || /^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function rowsToCsv(rows: string[][], delimiter = ','): string {
  return rows.map((r) => r.map((v) => csvField(v, delimiter)).join(delimiter)).join('\r\n') + '\r\n';
}
