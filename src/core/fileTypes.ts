/**
 * File-format registry. `availableIn` is the roadmap phase in which opening/saving that
 * format is implemented; the UI uses it to tell the user honestly what works today.
 */

import { extname } from './path';

export type DocKind = 'docs' | 'grid' | 'reader';

export interface FormatInfo {
  ext: string;
  kind: DocKind;
  label: string;
  /** Roadmap phase in which opening is (or will be) implemented — used in messages. */
  openPhase: number;
  /** Roadmap phase for saving (null = never written directly). */
  savePhase: number | null;
  /** True only when opening is actually implemented in this build. */
  open: boolean;
  /** True only when saving is actually implemented in this build. */
  save: boolean;
}

/** The roadmap phase currently in progress. */
export const CURRENT_PHASE = 2;

export const FORMATS: Record<string, FormatInfo> = {
  docx: { ext: 'docx', kind: 'docs', label: 'Word document', openPhase: 2, savePhase: 2, open: true, save: true },
  doc: { ext: 'doc', kind: 'docs', label: 'Word 97–2003 document', openPhase: 2, savePhase: 2, open: false, save: false },
  odt: { ext: 'odt', kind: 'docs', label: 'OpenDocument text', openPhase: 2, savePhase: 2, open: false, save: false },
  rtf: { ext: 'rtf', kind: 'docs', label: 'Rich Text Format', openPhase: 2, savePhase: 2, open: false, save: false },
  html: { ext: 'html', kind: 'docs', label: 'Web page', openPhase: 1, savePhase: 1, open: true, save: true },
  htm: { ext: 'htm', kind: 'docs', label: 'Web page', openPhase: 1, savePhase: 1, open: true, save: true },
  txt: { ext: 'txt', kind: 'docs', label: 'Plain text', openPhase: 1, savePhase: 1, open: true, save: true },
  xlsx: { ext: 'xlsx', kind: 'grid', label: 'Excel workbook', openPhase: 3, savePhase: 3, open: true, save: true },
  xls: { ext: 'xls', kind: 'grid', label: 'Excel 97–2003 workbook', openPhase: 3, savePhase: null, open: false, save: false },
  ods: { ext: 'ods', kind: 'grid', label: 'OpenDocument spreadsheet', openPhase: 3, savePhase: 3, open: false, save: false },
  csv: { ext: 'csv', kind: 'grid', label: 'Comma-separated values', openPhase: 3, savePhase: 3, open: true, save: true },
  tsv: { ext: 'tsv', kind: 'grid', label: 'Tab-separated values', openPhase: 3, savePhase: 3, open: true, save: true },
  pdf: { ext: 'pdf', kind: 'reader', label: 'PDF document', openPhase: 4, savePhase: 4, open: false, save: false },
};

export function formatForPath(path: string): FormatInfo | null {
  return FORMATS[extname(path)] ?? null;
}

export function kindForPath(path: string): DocKind | null {
  return formatForPath(path)?.kind ?? null;
}

export function canOpen(path: string): boolean {
  return !!formatForPath(path)?.open;
}

export function canSave(ext: string): boolean {
  return !!FORMATS[ext.toLowerCase()]?.save;
}

export function openableExtensions(kind?: DocKind): string[] {
  return Object.values(FORMATS)
    .filter((f) => f.open && (!kind || f.kind === kind))
    .map((f) => f.ext);
}

/** Formats a document can be saved as, the primary format first. */
export function saveFormats(kind: DocKind): FormatInfo[] {
  return Object.values(FORMATS).filter((f) => f.kind === kind && f.save && f.ext !== 'htm');
}

export const KIND_LABEL: Record<DocKind, string> = {
  docs: 'Docs',
  grid: 'Grid',
  reader: 'Reader',
};

export const KIND_NOUN: Record<DocKind, string> = {
  docs: 'document',
  grid: 'workbook',
  reader: 'PDF',
};

/** Human explanation used when a format is recognised but not implemented yet. */
export function unsupportedReason(path: string): string | null {
  const f = formatForPath(path);
  if (!f) return `Tessera Office does not recognise “.${extname(path) || '?'}” files.`;
  if (!f.open) {
    const modern = f.kind === 'docs' ? 'Word document (.docx)' : f.kind === 'grid' ? 'Excel workbook (.xlsx)' : 'PDF';
    return `${f.label} files (.${f.ext}) can't be opened by Tessera Office. Save it as a ${modern} in the app that made it, then open that file.`;
  }
  return null;
}
