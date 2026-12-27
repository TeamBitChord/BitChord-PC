import { describe, expect, it, vi } from 'vitest';
import type { BrowserWindow } from 'electron';
import { normalizeTaskbarProgress, setUpTaskbarProgress } from './taskbarProgress';

function makeWindow(destroyed = false) {
  const setProgressBar = vi.fn();
  const win = {
    isDestroyed: () => destroyed,
    setProgressBar,
  };
  return { win: win as unknown as BrowserWindow, setProgressBar };
}

describe('normalizeTaskbarProgress', () => {
  it('accepts valid modes and clamps ratios into [0, 1]', () => {
    expect(normalizeTaskbarProgress({ mode: 'normal', ratio: 0.42 })).toEqual({ mode: 'normal', ratio: 0.42 });
    expect(normalizeTaskbarProgress({ mode: 'paused', ratio: 1.5 })).toEqual({ mode: 'paused', ratio: 1 });
    expect(normalizeTaskbarProgress({ mode: 'indeterminate', ratio: 0 })).toEqual({ mode: 'indeterminate', ratio: 2 });
    expect(normalizeTaskbarProgress({ mode: 'none', ratio: 0.5 })).toEqual({ mode: 'none', ratio: -1 });
    expect(normalizeTaskbarProgress({ mode: 'normal', ratio: -0.2 })).toEqual({ mode: 'none', ratio: -1 });
  });

  it('rejects malformed or non-finite payloads', () => {
    expect(normalizeTaskbarProgress(null)).toBeNull();
    expect(normalizeTaskbarProgress({ mode: 'unknown', ratio: 0.5 })).toBeNull();
    expect(normalizeTaskbarProgress({ mode: 'normal', ratio: Number.NaN })).toBeNull();
    expect(normalizeTaskbarProgress({ mode: 'paused', ratio: Number.POSITIVE_INFINITY })).toBeNull();
  });
});

describe('setUpTaskbarProgress', () => {
  it('applies normal, paused, indeterminate and none states on Windows and deduplicates repeats', () => {
    const { win, setProgressBar } = makeWindow();
    const ctrl = setUpTaskbarProgress(() => win, true, 'win32');

    ctrl.update({ mode: 'normal', ratio: 0.25 });
    ctrl.update({ mode: 'normal', ratio: 0.25 });
    expect(setProgressBar).toHaveBeenCalledTimes(1);
    expect(setProgressBar).toHaveBeenLastCalledWith(0.25, { mode: 'normal' });

    ctrl.update({ mode: 'paused', ratio: 0.25 });
    expect(setProgressBar).toHaveBeenLastCalledWith(0.25, { mode: 'paused' });

    ctrl.update({ mode: 'indeterminate', ratio: 0 });
    expect(setProgressBar).toHaveBeenLastCalledWith(2, { mode: 'indeterminate' });

    ctrl.update({ mode: 'none', ratio: -1 });
    expect(setProgressBar).toHaveBeenLastCalledWith(-1);
  });

  it('clears immediately when disabled and restores the last progress when re-enabled', () => {
    const { win, setProgressBar } = makeWindow();
    const ctrl = setUpTaskbarProgress(() => win, true, 'win32');

    ctrl.update({ mode: 'normal', ratio: 0.6 });
    expect(setProgressBar).toHaveBeenLastCalledWith(0.6, { mode: 'normal' });

    ctrl.setEnabled(false);
    expect(setProgressBar).toHaveBeenLastCalledWith(-1);

    ctrl.update({ mode: 'paused', ratio: 0.75 });
    expect(setProgressBar).toHaveBeenLastCalledWith(-1);

    ctrl.setEnabled(true);
    expect(setProgressBar).toHaveBeenLastCalledWith(0.75, { mode: 'paused' });
  });

  it('re-applies state on attach and ignores non-Windows or destroyed windows', () => {
    const { win: destroyedWin, setProgressBar: destroyedSpy } = makeWindow(true);
    const destroyedCtrl = setUpTaskbarProgress(() => destroyedWin, true, 'win32');
    destroyedCtrl.update({ mode: 'normal', ratio: 0.5 });
    expect(destroyedSpy).not.toHaveBeenCalled();

    const { win: macWin, setProgressBar: macSpy } = makeWindow();
    const macCtrl = setUpTaskbarProgress(() => macWin, true, 'darwin');
    macCtrl.update({ mode: 'normal', ratio: 0.5 });
    expect(macSpy).not.toHaveBeenCalled();

    const { win: freshWin, setProgressBar: freshSpy } = makeWindow();
    const winCtrl = setUpTaskbarProgress(() => null, true, 'win32');
    winCtrl.update({ mode: 'normal', ratio: 0.8 });
    winCtrl.attach(freshWin);
    expect(freshSpy).toHaveBeenCalledWith(0.8, { mode: 'normal' });
  });
});
