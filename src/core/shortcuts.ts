/**
 * Keyboard shortcut parsing and matching. Shortcuts are written "Ctrl+Shift+S";
 * "Mod" means Ctrl on Windows/Linux and Cmd on macOS.
 */

export interface ParsedShortcut {
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  meta: boolean;
  key: string; // normalised lower-case key, e.g. "s", "f2", "enter", "+", "tab"
}

const ALIASES: Record<string, string> = {
  plus: '+',
  minus: '-',
  space: ' ',
  esc: 'escape',
  del: 'delete',
  pgup: 'pageup',
  pgdn: 'pagedown',
  return: 'enter',
};

export const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform || '');

export function parseShortcut(s: string): ParsedShortcut {
  // Split on "+" but allow a literal "+" key ("Ctrl++" or "Ctrl+Plus").
  const parts = s.split(/\+(?!$)/).map((p) => p.trim());
  const out: ParsedShortcut = { ctrl: false, shift: false, alt: false, meta: false, key: '' };
  for (const raw of parts) {
    const p = raw.toLowerCase();
    if (p === 'ctrl' || p === 'control') out.ctrl = true;
    else if (p === 'shift') out.shift = true;
    else if (p === 'alt' || p === 'option') out.alt = true;
    else if (p === 'cmd' || p === 'meta') out.meta = true;
    else if (p === 'mod') isMac ? (out.meta = true) : (out.ctrl = true);
    else out.key = ALIASES[p] ?? p;
  }
  return out;
}

function eventKey(e: Pick<KeyboardEvent, 'key' | 'code'>): string {
  // Use the physical code for letters/digits so Shift and keyboard layouts don't change it.
  if (/^Key[A-Z]$/.test(e.code)) return e.code.slice(3).toLowerCase();
  if (/^Digit\d$/.test(e.code)) return e.code.slice(5);
  if (e.code === 'NumpadAdd') return '+';
  if (e.code === 'NumpadSubtract') return '-';
  if (e.code === 'Equal' && e.key === '+') return '+';
  if (e.code === 'Equal') return '=';
  if (e.code === 'Minus') return '-';
  return e.key.toLowerCase();
}

export function matches(
  e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey'>,
  shortcut: string | ParsedShortcut,
): boolean {
  const s = typeof shortcut === 'string' ? parseShortcut(shortcut) : shortcut;
  let key = eventKey(e);
  // "Ctrl+Plus" should also match Ctrl+= (the unshifted + key on most layouts).
  if (s.key === '+' && key === '=') key = '+';
  const shiftOk = s.key === '+' ? true : e.shiftKey === s.shift;
  return (
    key === s.key &&
    e.ctrlKey === s.ctrl &&
    e.altKey === s.alt &&
    e.metaKey === s.meta &&
    shiftOk
  );
}

/** Display form: "Ctrl+Shift+S" (or ⌘⇧S on macOS). */
export function formatShortcut(s: string): string {
  const p = parseShortcut(s);
  const key =
    p.key === ' ' ? 'Space' : p.key.length === 1 ? p.key.toUpperCase() : p.key[0].toUpperCase() + p.key.slice(1);
  if (isMac) {
    return `${p.ctrl ? '⌃' : ''}${p.alt ? '⌥' : ''}${p.shift ? '⇧' : ''}${p.meta ? '⌘' : ''}${key}`;
  }
  return [p.ctrl && 'Ctrl', p.alt && 'Alt', p.shift && 'Shift', p.meta && 'Win', key].filter(Boolean).join('+');
}
