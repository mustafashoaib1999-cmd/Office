import { describe, expect, it } from 'vitest';
import { sanitize, DEFAULT_SETTINGS, useSettings } from './settings';
import { platform } from '../platform';

describe('settings', () => {
  it('falls back to defaults for invalid values', () => {
    const s = sanitize({ theme: 'neon', accent: 'blue', recoveryInterval: 1, recentLimit: '9', quickAccess: [1, 'file.save'], defaultSaveFolder: '/docs' });
    expect(s.theme).toBe('system');
    expect(s.accent).toBe(DEFAULT_SETTINGS.accent);
    expect(s.recoveryInterval).toBe(5);
    expect(s.recentLimit).toBe(DEFAULT_SETTINGS.recentLimit);
    expect(s.quickAccess).toEqual(['file.save']);
    expect(s.defaultSaveFolder).toBe('/docs');
  });
  it('persists through the platform', async () => {
    await useSettings.getState().set('theme', 'dark');
    await useSettings.getState().set('accent', '#123456');
    expect((await platform().settingsGetAll()).theme).toBe('dark');
    useSettings.setState({ theme: 'light' });
    await useSettings.getState().load();
    expect(useSettings.getState().theme).toBe('dark');
    expect(useSettings.getState().accent).toBe('#123456');
  });
});
