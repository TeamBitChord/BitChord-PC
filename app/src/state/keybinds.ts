import { create } from 'zustand';

export type ShortcutCmd =
  | 'togglePlay'
  | 'next'
  | 'prev'
  | 'seekForward'
  | 'seekBackward'
  | 'volumeUp'
  | 'volumeDown'
  | 'mute'
  | 'lyrics'
  | 'queue'
  | 'nowPlaying'
  | 'fullScreen'
  | 'search'
  | 'miniPlayer'
  | 'back'
  | 'forward';

export interface ShortcutMeta {
  cmd: ShortcutCmd;
  label: string;
  desktopOnly?: boolean;
  repeatAllowed?: boolean;
}

export const SHORTCUT_META: readonly ShortcutMeta[] = [
  { cmd: 'togglePlay', label: 'Play / pause' },
  { cmd: 'next', label: 'Next song' },
  { cmd: 'prev', label: 'Previous song' },
  { cmd: 'seekForward', label: 'Seek forwards', repeatAllowed: true },
  { cmd: 'seekBackward', label: 'Seek backwards', repeatAllowed: true },
  { cmd: 'volumeUp', label: 'Volume up', repeatAllowed: true },
  { cmd: 'volumeDown', label: 'Volume down', repeatAllowed: true },
  { cmd: 'mute', label: 'Mute' },
  { cmd: 'lyrics', label: 'Lyrics' },
  { cmd: 'queue', label: 'Queue' },
  { cmd: 'nowPlaying', label: 'Now playing' },
  { cmd: 'fullScreen', label: 'Full-screen player' },
  { cmd: 'search', label: 'Search' },
  { cmd: 'miniPlayer', label: 'Mini player', desktopOnly: true },
  { cmd: 'back', label: 'Back' },
  { cmd: 'forward', label: 'Forward' },
] as const;

export type KeybindMap = Record<ShortcutCmd, string>;

export interface ParsedCombo {
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  cmd: boolean;
  key: string;
}

const KEYBINDS_STORAGE_KEY = 'bitchord:keybinds';

function detectMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /mac/i.test(navigator.platform || navigator.userAgent);
}

export function defaultCombo(cmd: ShortcutCmd, isMac = detectMacPlatform()): string {
  switch (cmd) {
    case 'togglePlay':
      return 'Space';
    case 'next':
      return 'ctrl+ArrowRight';
    case 'prev':
      return 'ctrl+ArrowLeft';
    case 'seekForward':
      return 'ArrowRight';
    case 'seekBackward':
      return 'ArrowLeft';
    case 'volumeUp':
      return 'ctrl+ArrowUp';
    case 'volumeDown':
      return 'ctrl+ArrowDown';
    case 'mute':
      return 'M';
    case 'lyrics':
      return 'L';
    case 'queue':
      return 'Q';
    case 'nowPlaying':
      return 'F';
    case 'fullScreen':
      return 'shift+F';
    case 'search':
      return 'Slash';
    case 'miniPlayer':
      return 'ctrl+M';
    case 'back':
      return isMac ? 'cmd+ArrowLeft' : 'alt+ArrowLeft';
    case 'forward':
      return isMac ? 'cmd+ArrowRight' : 'alt+ArrowRight';
  }
}

export function defaultBindings(isMac = detectMacPlatform()): KeybindMap {
  const out = {} as KeybindMap;
  for (const { cmd } of SHORTCUT_META) {
    out[cmd] = defaultCombo(cmd, isMac);
  }
  return out;
}

const CANONICAL_KEYS: Record<string, string> = {
  a: 'A', b: 'B', c: 'C', d: 'D', e: 'E', f: 'F', g: 'G', h: 'H', i: 'I',
  j: 'J', k: 'K', l: 'L', m: 'M', n: 'N', o: 'O', p: 'P', q: 'Q', r: 'R',
  s: 'S', t: 'T', u: 'U', v: 'V', w: 'W', x: 'X', y: 'Y', z: 'Z',
  '0': '0', '1': '1', '2': '2', '3': '3', '4': '4',
  '5': '5', '6': '6', '7': '7', '8': '8', '9': '9',
  f1: 'F1', f2: 'F2', f3: 'F3', f4: 'F4', f5: 'F5', f6: 'F6',
  f7: 'F7', f8: 'F8', f9: 'F9', f10: 'F10', f11: 'F11', f12: 'F12',
  arrowup: 'ArrowUp', up: 'ArrowUp',
  arrowdown: 'ArrowDown', down: 'ArrowDown',
  arrowleft: 'ArrowLeft', left: 'ArrowLeft',
  arrowright: 'ArrowRight', right: 'ArrowRight',
  space: 'Space', ' ': 'Space',
  enter: 'Enter', return: 'Enter', numpadenter: 'Enter',
  tab: 'Tab',
  backspace: 'Backspace',
  delete: 'Delete',
  insert: 'Insert',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  minus: 'Minus', '-': 'Minus',
  equals: 'Equals', plus: 'Equals', '=': 'Equals', '+': 'Equals',
  comma: 'Comma', ',': 'Comma',
  period: 'Period', '.': 'Period',
  semicolon: 'Semicolon', ';': 'Semicolon',
  slash: 'Slash', '/': 'Slash',
  backslash: 'Backslash', '\\': 'Backslash',
  openbracket: 'OpenBracket', '[': 'OpenBracket',
  closebracket: 'CloseBracket', ']': 'CloseBracket',
  backtick: 'Backtick', '`': 'Backtick',
  quote: 'Quote', "'": 'Quote',
};

const CODE_TO_KEY: Record<string, string> = {
  Space: 'Space',
  Slash: 'Slash',
  Minus: 'Minus',
  Equal: 'Equals',
  Comma: 'Comma',
  Period: 'Period',
  Semicolon: 'Semicolon',
  Backslash: 'Backslash',
  BracketLeft: 'OpenBracket',
  BracketRight: 'CloseBracket',
  Backquote: 'Backtick',
  Quote: 'Quote',
  Enter: 'Enter',
  NumpadEnter: 'Enter',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Insert: 'Insert',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  ArrowUp: 'ArrowUp',
  ArrowDown: 'ArrowDown',
  ArrowLeft: 'ArrowLeft',
  ArrowRight: 'ArrowRight',
};

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'OS']);

export function normalizeKeyToken(raw: string): string | null {
  if (raw === ' ') return 'Space';
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return CANONICAL_KEYS[trimmed.toLowerCase()] ?? null;
}

/** Parses a stored combination string like `"ctrl+ArrowRight"` or `"Space"`. */
export function parseCombo(combo: string): ParsedCombo | null {
  if (typeof combo !== 'string' || !combo.trim()) return null;
  let ctrl = false;
  let alt = false;
  let shift = false;
  let cmd = false;
  let key: string | null = null;

  for (const part of combo.split('+')) {
    const token = part.trim();
    if (!token) continue;
    const lower = token.toLowerCase();
    if (lower === 'ctrl' || lower === 'control') ctrl = true;
    else if (lower === 'alt' || lower === 'option') alt = true;
    else if (lower === 'shift') shift = true;
    else if (lower === 'cmd' || lower === 'command' || lower === 'mac_cmd' || lower === 'meta') cmd = true;
    else key = normalizeKeyToken(token) ?? key;
  }

  if (!key) return null;
  return { ctrl, alt, shift, cmd, key };
}

export function buildCombo(mods: { ctrl?: boolean; alt?: boolean; shift?: boolean; cmd?: boolean }, key: string): string {
  const parts: string[] = [];
  if (mods.ctrl) parts.push('ctrl');
  if (mods.alt) parts.push('alt');
  if (mods.shift) parts.push('shift');
  if (mods.cmd) parts.push('cmd');
  parts.push(key);
  return parts.join('+');
}

export function comboHasModifier(parsed: ParsedCombo): boolean {
  return parsed.ctrl || parsed.alt || parsed.shift || parsed.cmd;
}

function capLabel(stored: string, isMac: boolean): string {
  switch (stored.toLowerCase()) {
    case 'ctrl':
    case 'control':
      return 'Ctrl';
    case 'shift':
      return 'Shift';
    case 'alt':
    case 'option':
      return isMac ? '⌥' : 'Alt';
    case 'cmd':
    case 'command':
    case 'mac_cmd':
    case 'meta':
      return isMac ? '⌘' : 'Cmd';
    case 'arrowup':
      return '↑';
    case 'arrowdown':
      return '↓';
    case 'arrowleft':
      return '←';
    case 'arrowright':
      return '→';
    case 'slash':
      return '/';
    case 'comma':
      return ',';
    case 'period':
      return '.';
    case 'minus':
      return '-';
    case 'equals':
      return '=';
    case 'semicolon':
      return ';';
    case 'backslash':
      return '\\';
    case 'openbracket':
      return '[';
    case 'closebracket':
      return ']';
    case 'backtick':
      return '`';
    case 'quote':
      return "'";
    case 'backspace':
      return '⌫';
    case 'enter':
      return '⏎';
    case 'tab':
      return '⇥';
    default:
      return stored;
  }
}

/** Splits a combination string into display keycap tokens (e.g. `["Ctrl", "→"]`). */
export function formatKeycaps(combo: string, isMac = detectMacPlatform()): string[] {
  return combo
    .split('+')
    .map((part) => capLabel(part.trim(), isMac))
    .filter(Boolean);
}

/** Extracts the canonical key name from a DOM KeyboardEvent, falling back to `event.key` when `event.code` is empty. */
export function eventToKeyName(event: Pick<KeyboardEvent, 'code' | 'key'>): string | null {
  if (MODIFIER_KEYS.has(event.key)) return null;

  const code = event.code;
  if (code) {
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit[0-9]$/.test(code)) return code.slice(5);
    if (/^F(?:[1-9]|1[0-2])$/.test(code)) return code;
    if (CODE_TO_KEY[code]) return CODE_TO_KEY[code];
  }

  return normalizeKeyToken(event.key);
}

export function eventToCombo(event: Pick<KeyboardEvent, 'code' | 'key' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>): string | null {
  const key = eventToKeyName(event);
  if (!key) return null;
  return buildCombo(
    {
      ctrl: event.ctrlKey,
      alt: event.altKey,
      shift: event.shiftKey,
      cmd: event.metaKey,
    },
    key,
  );
}

export function matchesCombo(
  event: Pick<KeyboardEvent, 'code' | 'key' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey' | 'repeat'>,
  combo: string,
  once = false,
): boolean {
  if (once && event.repeat) return false;
  const parsed = parseCombo(combo);
  if (!parsed) return false;
  const key = eventToKeyName(event);
  if (key !== parsed.key) return false;
  return (
    event.ctrlKey === parsed.ctrl &&
    event.altKey === parsed.alt &&
    event.shiftKey === parsed.shift &&
    event.metaKey === parsed.cmd
  );
}

export function findConflict(bindings: KeybindMap, combo: string, except: ShortcutCmd): ShortcutCmd | null {
  const normalized = parseCombo(combo);
  if (!normalized) return null;
  const canonical = buildCombo(normalized, normalized.key);
  for (const { cmd } of SHORTCUT_META) {
    if (cmd === except) continue;
    const other = parseCombo(bindings[cmd]);
    if (other && buildCombo(other, other.key) === canonical) return cmd;
  }
  return null;
}

export function shortcutLabel(cmd: ShortcutCmd): string {
  return SHORTCUT_META.find((m) => m.cmd === cmd)?.label ?? cmd;
}

function readStoredBindings(): KeybindMap {
  const base = defaultBindings();
  if (typeof localStorage === 'undefined') return base;
  try {
    const raw = localStorage.getItem(KEYBINDS_STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return base;
    for (const { cmd } of SHORTCUT_META) {
      const value = parsed[cmd];
      if (typeof value === 'string') {
        const combo = parseCombo(value);
        if (combo) base[cmd] = buildCombo(combo, combo.key);
      }
    }
  } catch {
    // Keep defaults on corrupted storage.
  }
  return base;
}

function writeStoredBindings(bindings: KeybindMap): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(KEYBINDS_STORAGE_KEY, JSON.stringify(bindings));
  } catch {
    // Ignore storage quota errors.
  }
}

interface KeybindsState {
  bindings: KeybindMap;
  capturing: ShortcutCmd | null;
  setBinding: (cmd: ShortcutCmd, combo: string) => void;
  resetBinding: (cmd: ShortcutCmd) => void;
  resetAll: () => void;
  setCapturing: (cmd: ShortcutCmd | null) => void;
  hydrate: (partial: Record<string, unknown>) => void;
}

export const useKeybinds = create<KeybindsState>()((set) => ({
  bindings: readStoredBindings(),
  capturing: null,
  setBinding: (cmd, combo) =>
    set((s) => {
      const parsed = parseCombo(combo);
      if (!parsed) return s;
      const next = { ...s.bindings, [cmd]: buildCombo(parsed, parsed.key) };
      writeStoredBindings(next);
      return { bindings: next, capturing: null };
    }),
  resetBinding: (cmd) =>
    set((s) => {
      const next = { ...s.bindings, [cmd]: defaultCombo(cmd) };
      writeStoredBindings(next);
      return { bindings: next };
    }),
  resetAll: () =>
    set(() => {
      const next = defaultBindings();
      writeStoredBindings(next);
      return { bindings: next };
    }),
  setCapturing: (capturing) => set({ capturing }),
  hydrate: (partial) =>
    set((s) => {
      const next = { ...s.bindings };
      let changed = false;
      for (const { cmd } of SHORTCUT_META) {
        const raw = partial[cmd];
        if (typeof raw !== 'string') continue;
        const parsed = parseCombo(raw);
        if (!parsed) continue;
        const canonical = buildCombo(parsed, parsed.key);
        if (next[cmd] !== canonical) {
          next[cmd] = canonical;
          changed = true;
        }
      }
      if (!changed) return s;
      writeStoredBindings(next);
      return { bindings: next };
    }),
}));
