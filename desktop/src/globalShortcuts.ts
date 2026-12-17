import { app, globalShortcut, ipcMain, type BrowserWindow } from 'electron';
import { join } from 'node:path';
import { toggleGhostMode, toggleMiniFromGlobal, toggleMiniLyricsFromGlobal } from './miniPlayer';
import { FileStorage } from './storage';

export type GlobalShortcutCmd = 'togglePlay' | 'next' | 'prev' | 'miniPlayer' | 'lyrics' | 'ghostMode';
export type GlobalShortcutMap = Record<GlobalShortcutCmd, string>;

export interface GlobalShortcutsSettings {
  enabled: boolean;
  bindings: GlobalShortcutMap;
}

export interface GlobalShortcutsSnapshot extends GlobalShortcutsSettings {
  failed: GlobalShortcutCmd[];
}

export const GLOBAL_SHORTCUT_CMDS: readonly GlobalShortcutCmd[] = [
  'togglePlay',
  'next',
  'prev',
  'miniPlayer',
  'lyrics',
  'ghostMode',
] as const;

export const DEFAULT_GLOBAL_SHORTCUTS: GlobalShortcutMap = {
  togglePlay: 'ctrl+alt+Space',
  next: 'ctrl+alt+ArrowRight',
  prev: 'ctrl+alt+ArrowLeft',
  miniPlayer: 'ctrl+alt+M',
  lyrics: 'ctrl+alt+L',
  ghostMode: 'ctrl+alt+G',
};

const KEY_TO_ELECTRON: Record<string, string> = {
  arrowup: 'Up',
  up: 'Up',
  arrowdown: 'Down',
  down: 'Down',
  arrowleft: 'Left',
  left: 'Left',
  arrowright: 'Right',
  right: 'Right',
  space: 'Space',
  ' ': 'Space',
  slash: '/',
  '/': '/',
  minus: '-',
  '-': '-',
  equals: '=',
  plus: '=',
  '=': '=',
  '+': '=',
  period: '.',
  '.': '.',
  comma: ',',
  ',': ',',
  semicolon: ';',
  ';': ';',
  backslash: '\\',
  '\\': '\\',
  openbracket: '[',
  '[': '[',
  closebracket: ']',
  ']': ']',
  backtick: '`',
  '`': '`',
  quote: "'",
  "'": "'",
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  insert: 'Insert',
  delete: 'Delete',
  enter: 'Enter',
  return: 'Enter',
  backspace: 'Backspace',
  tab: 'Tab',
};

function mapKeyToElectron(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (KEY_TO_ELECTRON[lower]) return KEY_TO_ELECTRON[lower];
  if (/^[a-z0-9]$/.test(lower)) return lower.toUpperCase();
  if (/^f([1-9]|1[0-2])$/.test(lower)) return lower.toUpperCase();
  return null;
}

/**
 * Converts our internal combo string (e.g. `"ctrl+alt+ArrowRight"`) into an
 * Electron `globalShortcut` accelerator, rejecting unmodified non-function keys
 * so OS typing can never be hijacked.
 */
export function comboToElectronAccelerator(combo: string): string | null {
  if (typeof combo !== 'string' || !combo.trim()) return null;
  const mods: string[] = [];
  let hasMod = false;
  let keyToken: string | null = null;

  for (const part of combo.split('+')) {
    const token = part.trim();
    if (!token) continue;
    const lower = token.toLowerCase();
    if (lower === 'ctrl' || lower === 'control') {
      if (!mods.includes('CommandOrControl')) mods.push('CommandOrControl');
      hasMod = true;
    } else if (lower === 'alt' || lower === 'option') {
      if (!mods.includes('Alt')) mods.push('Alt');
      hasMod = true;
    } else if (lower === 'shift') {
      if (!mods.includes('Shift')) mods.push('Shift');
      hasMod = true;
    } else if (lower === 'cmd' || lower === 'command' || lower === 'mac_cmd' || lower === 'meta') {
      if (!mods.includes('Super')) mods.push('Super');
      hasMod = true;
    } else {
      keyToken = mapKeyToElectron(token) ?? keyToken;
    }
  }

  if (!keyToken) return null;
  const isFunctionKey = /^F([1-9]|1[0-2])$/.test(keyToken);
  if (!hasMod && !isFunctionKey) return null;
  return mods.length > 0 ? `${mods.join('+')}+${keyToken}` : keyToken;
}

export function normalizeGlobalShortcuts(raw: unknown): GlobalShortcutsSettings {
  const input = raw && typeof raw === 'object' ? (raw as Partial<GlobalShortcutsSettings>) : {};
  const enabled = typeof input.enabled === 'boolean' ? input.enabled : true;
  const rawBindings =
    input.bindings && typeof input.bindings === 'object'
      ? (input.bindings as Partial<Record<GlobalShortcutCmd, unknown>>)
      : {};
  const bindings = { ...DEFAULT_GLOBAL_SHORTCUTS };
  for (const cmd of GLOBAL_SHORTCUT_CMDS) {
    const candidate = rawBindings[cmd];
    if (typeof candidate === 'string' && comboToElectronAccelerator(candidate)) {
      bindings[cmd] = candidate;
    }
  }
  return { enabled, bindings };
}

let store: FileStorage | null = null;
function shortcutsStore(): FileStorage {
  store ??= new FileStorage(join(app.getPath('userData'), 'bitchord-global-shortcuts.json'));
  return store;
}

export function flushGlobalShortcuts(): void {
  store?.flush();
}

let settings: GlobalShortcutsSettings = {
  enabled: true,
  bindings: { ...DEFAULT_GLOBAL_SHORTCUTS },
};
let failedCmds: GlobalShortcutCmd[] = [];
const registeredAccelerators = new Set<string>();
let getMainWindow: (() => BrowserWindow | null) | null = null;

function buildSnapshot(): GlobalShortcutsSnapshot {
  return {
    enabled: settings.enabled,
    bindings: { ...settings.bindings },
    failed: [...failedCmds],
  };
}

function broadcastSnapshot(): void {
  const win = getMainWindow?.();
  if (!win || win.isDestroyed()) return;
  win.webContents.send('bitchord-global-shortcuts:state', buildSnapshot());
}

export function unregisterGlobalShortcuts(): void {
  for (const accel of registeredAccelerators) {
    try {
      globalShortcut.unregister(accel);
    } catch {
      // Ignore if app is already tearing down.
    }
  }
  registeredAccelerators.clear();
  failedCmds = [];
}

async function trigger(cmd: GlobalShortcutCmd): Promise<void> {
  const win = getMainWindow?.();
  if (cmd === 'ghostMode') {
    toggleGhostMode();
    if (win && !win.isDestroyed()) {
      win.webContents.send('bitchord-global-shortcut:action', 'ghostMode');
    }
    return;
  }
  if (cmd === 'miniPlayer') {
    await toggleMiniFromGlobal();
    return;
  }
  if (cmd === 'lyrics') {
    const handled = await toggleMiniLyricsFromGlobal();
    if (!handled && win && !win.isDestroyed()) {
      win.webContents.send('bitchord-global-shortcut:action', 'lyrics');
    }
    return;
  }
  if (win && !win.isDestroyed()) {
    win.webContents.send('bitchord-global-shortcut:action', cmd);
  }
}

function applyRegistrations(): void {
  unregisterGlobalShortcuts();
  if (!settings.enabled) return;

  for (const cmd of GLOBAL_SHORTCUT_CMDS) {
    const accel = comboToElectronAccelerator(settings.bindings[cmd]);
    if (!accel) {
      failedCmds.push(cmd);
      continue;
    }
    let ok = false;
    try {
      ok = globalShortcut.register(accel, () => {
        void trigger(cmd);
      });
    } catch {
      ok = false;
    }
    if (ok) {
      registeredAccelerators.add(accel);
    } else {
      failedCmds.push(cmd);
    }
  }
}

export async function setUpGlobalShortcuts(
  getWindow: () => BrowserWindow | null,
  fromPage: (event: { sender: Electron.WebContents; senderFrame?: Electron.WebFrameMain | null }) => boolean,
): Promise<void> {
  getMainWindow = getWindow;
  const saved = await shortcutsStore().get('settings');
  settings = normalizeGlobalShortcuts(saved.settings);
  applyRegistrations();

  ipcMain.handle('bitchord-global-shortcuts:snapshot', (event) => (fromPage(event) ? buildSnapshot() : null));

  ipcMain.handle('bitchord-global-shortcuts:set-enabled', async (event, enabled: unknown) => {
    if (!fromPage(event) || typeof enabled !== 'boolean') return null;
    settings = { ...settings, enabled };
    await shortcutsStore().set({ settings });
    applyRegistrations();
    broadcastSnapshot();
    return buildSnapshot();
  });

  ipcMain.handle('bitchord-global-shortcuts:set-binding', async (event, cmd: unknown, combo: unknown) => {
    if (!fromPage(event)) return null;
    if (typeof cmd !== 'string' || !GLOBAL_SHORTCUT_CMDS.includes(cmd as GlobalShortcutCmd)) return null;
    if (typeof combo !== 'string' || !comboToElectronAccelerator(combo)) return null;
    settings = {
      ...settings,
      bindings: { ...settings.bindings, [cmd as GlobalShortcutCmd]: combo },
    };
    await shortcutsStore().set({ settings });
    applyRegistrations();
    broadcastSnapshot();
    return buildSnapshot();
  });

  ipcMain.handle('bitchord-global-shortcuts:reset', async (event) => {
    if (!fromPage(event)) return null;
    settings = { enabled: true, bindings: { ...DEFAULT_GLOBAL_SHORTCUTS } };
    await shortcutsStore().set({ settings });
    applyRegistrations();
    broadcastSnapshot();
    return buildSnapshot();
  });
}
