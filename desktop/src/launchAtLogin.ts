import { app } from 'electron';

// Keep the value name in sync with build/installer.nsh.
const name = 'BitChord';

/** Windows owns this preference. Task Manager can change it while BitChord is open. */
export function launchAtLogin(change?: unknown, platform = process.platform): boolean | undefined {
  if (platform !== 'win32' || !app.isPackaged) return undefined;
  if (typeof change === 'boolean') {
    app.setLoginItemSettings({ name, openAtLogin: change, enabled: change });
  }
  const enabled = app.getLoginItemSettings().launchItems.some(
    item => item.name === name && item.scope === 'user' && item.enabled,
  );
  if (typeof change === 'boolean' && enabled !== change) throw new Error('Windows startup setting was not applied');
  return enabled;
}
