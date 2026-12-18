import { describe, expect, it } from 'vitest';
import { basename, dirname, extname, join, stem, withExtension, shortenPath, formatBytes } from './path';
import { canOpen, canSave, kindForPath, openableExtensions, saveFormats, unsupportedReason } from './fileTypes';
import { matches, parseShortcut, formatShortcut } from './shortcuts';
import { fuzzyFilter, fuzzyScore } from './fuzzy';

const key = (k: string, code: string, mods: Partial<Record<'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey', boolean>> = {}) => ({
  key: k, code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...mods,
});

describe('path', () => {
  it('handles POSIX and Windows paths', () => {
    expect(basename('/home/u/Report.docx')).toBe('Report.docx');
    expect(basename('C:\\Users\\u\\Budget.xlsx')).toBe('Budget.xlsx');
    expect(dirname('/home/u/a.txt')).toBe('/home/u');
    expect(dirname('C:\\Users\\a.txt')).toBe('C:\\Users');
    expect(extname('/x/Archive.TAR.GZ')).toBe('gz');
    expect(extname('/x/.bashrc')).toBe('');
    expect(stem('/x/My.Notes.txt')).toBe('My.Notes');
    expect(join('/home/u', 'a.txt')).toBe('/home/u/a.txt');
    expect(join('C:\\Users', 'a.txt')).toBe('C:\\Users\\a.txt');
    expect(withExtension('/a/b.html', 'txt')).toBe('/a/b.txt');
    expect(withExtension('Document 1', 'html')).toBe('Document 1.html');
  });
  it('shortens and formats', () => {
    expect(shortenPath('/a/b/c/d/e/f/g/h/i/j/k/l/m/n/o/p/q/file.txt', 20)).toBe('a/…/q/file.txt');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });
});

describe('fileTypes', () => {
  it('maps extensions to modules', () => {
    expect(kindForPath('/a.docx')).toBe('docs');
    expect(kindForPath('/a.XLSX')).toBe('grid');
    expect(kindForPath('/a.pdf')).toBe('reader');
    expect(kindForPath('/a.exe')).toBeNull();
  });
  it('reports what is actually implemented', () => {
    expect(canOpen('/a.html')).toBe(true);
    expect(canOpen('/a.docx')).toBe(true);
    expect(canOpen('/a.odt')).toBe(false);
    expect(canOpen('/a.xlsx')).toBe(true);
    expect(canOpen('/a.xls')).toBe(false);
    expect(canSave('docx')).toBe(true);
    expect(canSave('xls')).toBe(false);
    expect(openableExtensions('docs').sort()).toEqual(['docx', 'htm', 'html', 'txt']);
    expect(saveFormats('docs').map((f) => f.ext)).toEqual(['docx', 'html', 'txt']);
    expect(unsupportedReason('/a.ods')).toMatch(/\.xlsx/);
    expect(unsupportedReason('/a.zzz')).toMatch(/does not recognise/);
    expect(unsupportedReason('/a.txt')).toBeNull();
  });
});

describe('shortcuts', () => {
  it('parses', () => {
    expect(parseShortcut('Ctrl+Shift+S')).toEqual({ ctrl: true, shift: true, alt: false, meta: false, key: 's' });
    expect(parseShortcut('Ctrl++').key).toBe('+');
    expect(parseShortcut('Ctrl+Plus').key).toBe('+');
  });
  it('matches by physical key and exact modifiers', () => {
    expect(matches(key('s', 'KeyS', { ctrlKey: true }), 'Ctrl+S')).toBe(true);
    expect(matches(key('S', 'KeyS', { ctrlKey: true, shiftKey: true }), 'Ctrl+S')).toBe(false);
    expect(matches(key('S', 'KeyS', { ctrlKey: true, shiftKey: true }), 'Ctrl+Shift+S')).toBe(true);
    expect(matches(key('ы', 'KeyS', { ctrlKey: true }), 'Ctrl+S')).toBe(true); // Cyrillic layout
    expect(matches(key('=', 'Equal', { ctrlKey: true }), 'Ctrl+Plus')).toBe(true);
    expect(matches(key('+', 'NumpadAdd', { ctrlKey: true }), 'Ctrl+Plus')).toBe(true);
    expect(matches(key('F2', 'F2'), 'F2')).toBe(true);
    expect(matches(key('Tab', 'Tab', { ctrlKey: true, shiftKey: true }), 'Ctrl+Shift+Tab')).toBe(true);
  });
  it('formats', () => {
    expect(formatShortcut('Ctrl+Shift+s')).toBe('Ctrl+Shift+S');
    expect(formatShortcut('Alt+q')).toBe('Alt+Q');
  });
});

describe('fuzzy', () => {
  it('ranks prefix and word-start matches first', () => {
    expect(fuzzyScore('sav', 'Save As')).toBeGreaterThan(fuzzyScore('sav', 'Unsaved'));
    expect(fuzzyScore('xyz', 'Save')).toBe(-1);
    expect(fuzzyFilter(['Open', 'Save', 'Save As', 'Close'], 'sa', (x) => x)).toEqual(['Save', 'Save As']);
  });
});
