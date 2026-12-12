import { create } from 'zustand';
import { platform } from '../platform';

export type ThemeMode = 'light' | 'dark' | 'system';

export interface Settings {
  theme: ThemeMode;
  accent: string;
  reduceMotion: boolean;
  /** Seconds between recovery snapshots of unsaved work. */
  recoveryInterval: number;
  /** Also write changes straight to the file (only for documents that already have a path). */
  autoSaveToFile: boolean;
  defaultSaveFolder: string | null;
  recentLimit: number;
  quickAccess: string[];
  showStatusBar: boolean;
  ribbonCollapsed: boolean;
  userName: string;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  accent: '#2563EB',
  reduceMotion: false,
  recoveryInterval: 30,
  autoSaveToFile: false,
  defaultSaveFolder: null,
  recentLimit: 50,
  quickAccess: ['file.save', 'edit.undo', 'edit.redo'],
  showStatusBar: true,
  ribbonCollapsed: false,
  userName: '',
};

export const ACCENTS = [
  { name: 'Cobalt', value: '#2563EB' },
  { name: 'Teal', value: '#0D9488' },
  { name: 'Emerald', value: '#059669' },
  { name: 'Violet', value: '#7C3AED' },
  { name: 'Rose', value: '#E11D48' },
  { name: 'Amber', value: '#D97706' },
  { name: 'Slate', value: '#475569' },
];

/** Validate a stored value against the default's type; bad values fall back to defaults. */
export function sanitize(raw: Record<string, unknown>): Settings {
  const out: Settings = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    const v = raw[key];
    const d = DEFAULT_SETTINGS[key];
    if (v === undefined) continue;
    if (d === null ? typeof v === 'string' || v === null : Array.isArray(d) ? Array.isArray(v) : typeof v === typeof d) {
      (out as unknown as Record<string, unknown>)[key] = v;
    }
  }
  if (!['light', 'dark', 'system'].includes(out.theme)) out.theme = 'system';
  if (!/^#[0-9a-f]{6}$/i.test(out.accent)) out.accent = DEFAULT_SETTINGS.accent;
  out.recoveryInterval = Math.min(600, Math.max(5, Math.round(out.recoveryInterval)));
  out.recentLimit = Math.min(200, Math.max(5, Math.round(out.recentLimit)));
  out.quickAccess = out.quickAccess.filter((x) => typeof x === 'string');
  return out;
}

interface SettingsState extends Settings {
  loaded: boolean;
  load(): Promise<void>;
  set<K extends keyof Settings>(key: K, value: Settings[K]): Promise<void>;
}

export const useSettings = create<SettingsState>((set) => ({
  ...DEFAULT_SETTINGS,
  loaded: false,
  async load() {
    try {
      const raw = await platform().settingsGetAll();
      set({ ...sanitize(raw), loaded: true });
    } catch (e) {
      console.error('settings load failed', e);
      set({ loaded: true });
    }
  },
  async set(key, value) {
    const clean = sanitize({ ...useSettings.getState(), [key]: value })[key];
    set({ [key]: clean } as Partial<SettingsState>);
    await platform().settingsSet(key, clean);
  },
}));

export function settings(): Settings {
  return useSettings.getState();
}
