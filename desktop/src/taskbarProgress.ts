import type { BrowserWindow } from 'electron';

export type TaskbarProgressMode = 'none' | 'normal' | 'paused' | 'indeterminate';

export interface TaskbarProgressState {
  /** Normalized playback position in [0, 1], or -1 when cleared. */
  ratio: number;
  mode: TaskbarProgressMode;
}

export interface TaskbarProgressController {
  /** Re-applies the latest progress state when the main window is created or restored. */
  attach(window: BrowserWindow): void;
  /** Validates and applies an incoming progress update from the renderer. */
  update(raw: unknown): void;
  /** Enables or disables the taskbar progress indicator immediately. */
  setEnabled(enabled: boolean): void;
  /** Clears the taskbar progress indicator. */
  clear(): void;
}

const VALID_MODES = new Set<TaskbarProgressMode>(['none', 'normal', 'paused', 'indeterminate']);

/** Validates an untrusted IPC payload into a safe TaskbarProgressState, or null if malformed. */
export function normalizeTaskbarProgress(raw: unknown): TaskbarProgressState | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as { ratio?: unknown; mode?: unknown };
  if (typeof record.mode !== 'string' || !VALID_MODES.has(record.mode as TaskbarProgressMode)) return null;
  const mode = record.mode as TaskbarProgressMode;
  if (mode === 'none') return { ratio: -1, mode: 'none' };
  if (mode === 'indeterminate') return { ratio: 2, mode: 'indeterminate' };
  if (typeof record.ratio !== 'number' || !Number.isFinite(record.ratio)) return null;
  if (record.ratio < 0) return { ratio: -1, mode: 'none' };
  return { ratio: Math.max(0, Math.min(1, record.ratio)), mode };
}

/**
 * Mirrors playback progress onto the Windows taskbar button (`BrowserWindow.setProgressBar`).
 * No-ops on platforms other than Windows.
 */
export function setUpTaskbarProgress(
  getWindow: () => BrowserWindow | null,
  initialEnabled: boolean,
  platform: NodeJS.Platform = process.platform,
): TaskbarProgressController {
  const supported = platform === 'win32';
  let enabled = initialEnabled;
  let lastState: TaskbarProgressState = { ratio: -1, mode: 'none' };
  let appliedKey = '';

  const applyTo = (win: BrowserWindow | null, force = false): void => {
    if (!supported || !win || win.isDestroyed()) return;
    if (!enabled || lastState.mode === 'none') {
      if (!force && appliedKey === 'none') return;
      appliedKey = 'none';
      win.setProgressBar(-1);
      return;
    }
    if (lastState.mode === 'indeterminate') {
      if (!force && appliedKey === 'indeterminate') return;
      appliedKey = 'indeterminate';
      win.setProgressBar(2, { mode: 'indeterminate' });
      return;
    }
    const key = `${lastState.mode}:${lastState.ratio}`;
    if (!force && appliedKey === key) return;
    appliedKey = key;
    win.setProgressBar(lastState.ratio, { mode: lastState.mode });
  };

  return {
    attach(window) {
      applyTo(window, true);
    },
    update(raw) {
      const next = normalizeTaskbarProgress(raw);
      if (!next) return;
      lastState = next;
      applyTo(getWindow(), false);
    },
    setEnabled(next) {
      enabled = next;
      applyTo(getWindow(), true);
    },
    clear() {
      lastState = { ratio: -1, mode: 'none' };
      applyTo(getWindow(), true);
    },
  };
}
