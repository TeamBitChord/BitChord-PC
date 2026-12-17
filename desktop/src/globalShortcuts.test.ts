import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: {
    getPath: () => 'C:\\tmp',
  },
  globalShortcut: {
    register: () => true,
    unregister: () => {},
  },
  ipcMain: {
    handle: () => {},
    on: () => {},
  },
}));

const {
  comboToElectronAccelerator,
  DEFAULT_GLOBAL_SHORTCUTS,
  normalizeGlobalShortcuts,
} = await import('./globalShortcuts');

describe('globalShortcuts', () => {
  it('converts modified combos and F-keys to Electron accelerators and rejects bare typing keys', () => {
    expect(comboToElectronAccelerator('ctrl+alt+Space')).toBe('CommandOrControl+Alt+Space');
    expect(comboToElectronAccelerator('ctrl+alt+ArrowRight')).toBe('CommandOrControl+Alt+Right');
    expect(comboToElectronAccelerator('ctrl+shift+M')).toBe('CommandOrControl+Shift+M');
    expect(comboToElectronAccelerator('F8')).toBe('F8');

    expect(comboToElectronAccelerator('Space')).toBeNull();
    expect(comboToElectronAccelerator('L')).toBeNull();
    expect(comboToElectronAccelerator('ctrl+')).toBeNull();
  });

  it('normalizes global shortcut settings with safe fallbacks', () => {
    expect(normalizeGlobalShortcuts(null)).toEqual({
      enabled: true,
      bindings: DEFAULT_GLOBAL_SHORTCUTS,
    });
    expect(
      normalizeGlobalShortcuts({
        enabled: false,
        bindings: {
          togglePlay: 'F9',
          ghostMode: 'G', // unsafe bare key ignored
        },
      }),
    ).toEqual({
      enabled: false,
      bindings: {
        ...DEFAULT_GLOBAL_SHORTCUTS,
        togglePlay: 'F9',
      },
    });
  });
});
