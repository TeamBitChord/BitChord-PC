import { beforeEach, expect, it, vi } from 'vitest';
import { launchAtLogin } from './launchAtLogin';

const app = vi.hoisted(() => ({
  isPackaged: true,
  getLoginItemSettings: vi.fn(),
  setLoginItemSettings: vi.fn(),
}));
vi.mock('electron', () => ({ app }));

beforeEach(() => {
  vi.resetAllMocks();
  app.isPackaged = true;
  app.getLoginItemSettings.mockReturnValue({ launchItems: [] });
});

it('never registers a development executable or changes other platforms', () => {
  expect(launchAtLogin(true, 'linux')).toBeUndefined();
  expect(launchAtLogin(true, 'darwin')).toBeUndefined();
  app.isPackaged = false;
  expect(launchAtLogin(true, 'win32')).toBeUndefined();
  expect(app.setLoginItemSettings).not.toHaveBeenCalled();
  expect(app.getLoginItemSettings).not.toHaveBeenCalled();
});

it('reads the Windows setting without re-enabling entries disabled in Task Manager', () => {
  expect(launchAtLogin(undefined, 'win32')).toBe(false);
  app.getLoginItemSettings.mockReturnValue({ launchItems: [
    { name: 'BitChord', scope: 'user', enabled: false },
    { name: 'BitChord', scope: 'machine', enabled: true },
    { name: 'Another app', scope: 'user', enabled: true },
  ] });
  expect(launchAtLogin('true', 'win32')).toBe(false);
  expect(app.setLoginItemSettings).not.toHaveBeenCalled();
});

it('enables and removes the named per-user login item on explicit changes', () => {
  app.getLoginItemSettings.mockReturnValueOnce({ launchItems: [{ name: 'BitChord', scope: 'user', enabled: true }] });
  for (const enabled of [true, false]) {
    expect(launchAtLogin(enabled, 'win32')).toBe(enabled);
    expect(app.setLoginItemSettings).toHaveBeenLastCalledWith({ name: 'BitChord', openAtLogin: enabled, enabled });
  }
});

it('rejects a change when Windows did not apply it', () => {
  expect(() => launchAtLogin(true, 'win32')).toThrow('not applied');
});
