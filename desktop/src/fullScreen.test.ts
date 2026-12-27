import { describe, expect, it } from 'vitest';
import { createFullScreenController, isFullScreenShortcut, type FullScreenWindow } from './fullScreen';

function createFakeWindow(initial: { maximized?: boolean; fullscreen?: boolean; destroyed?: boolean } = {}) {
  const calls: string[] = [];
  let maximized = initial.maximized ?? false;
  let fullscreen = initial.fullscreen ?? false;
  let destroyed = initial.destroyed ?? false;

  const win: FullScreenWindow & { calls: string[]; destroy: () => void } = {
    calls,
    destroy() {
      destroyed = true;
    },
    isDestroyed: () => destroyed,
    isFullScreen: () => fullscreen,
    isMaximized: () => maximized,
    setFullScreenable(flag: boolean) {
      calls.push(`setFullScreenable(${flag})`);
    },
    unmaximize() {
      calls.push('unmaximize');
      maximized = false;
    },
    maximize() {
      calls.push('maximize');
      maximized = true;
    },
    setFullScreen(flag: boolean) {
      calls.push(`setFullScreen(${flag})`);
      fullscreen = flag;
    },
    focus() {
      calls.push('focus');
    },
  };
  return win;
}

describe('createFullScreenController', () => {
  it('unmaximizes before entering full screen on Windows and restores maximize on exit', () => {
    const ctrl = createFullScreenController('win32');
    const win = createFakeWindow({ maximized: true });

    expect(ctrl.setFullScreen(win, true)).toBe(true);
    expect(win.calls).toEqual(['setFullScreenable(true)', 'unmaximize', 'setFullScreen(true)', 'focus']);
    expect(win.isFullScreen()).toBe(true);

    win.calls.length = 0;
    expect(ctrl.setFullScreen(win, false)).toBe(false);
    expect(win.calls).toEqual(['setFullScreen(false)', 'maximize']);
    expect(win.isMaximized()).toBe(true);
  });

  it('keeps windowed state on exit when entered from an unmaximized window on Windows', () => {
    const ctrl = createFullScreenController('win32');
    const win = createFakeWindow({ maximized: false });

    expect(ctrl.setFullScreen(win, true)).toBe(true);
    expect(win.calls).toEqual(['setFullScreenable(true)', 'setFullScreen(true)', 'focus']);

    win.calls.length = 0;
    expect(ctrl.setFullScreen(win, false)).toBe(false);
    expect(win.calls).toEqual(['setFullScreen(false)']);
    expect(win.isMaximized()).toBe(false);
  });

  it('does not unmaximize or re-maximize on non-Windows platforms', () => {
    const ctrl = createFullScreenController('darwin');
    const win = createFakeWindow({ maximized: true });

    expect(ctrl.setFullScreen(win, true)).toBe(true);
    expect(win.calls).toEqual(['setFullScreenable(true)', 'setFullScreen(true)', 'focus']);

    win.calls.length = 0;
    expect(ctrl.setFullScreen(win, false)).toBe(false);
    expect(win.calls).toEqual(['setFullScreen(false)']);
  });

  it('exits full screen when maximize/restore control is pressed while in OS full screen', () => {
    const ctrl = createFullScreenController('win32');
    const win = createFakeWindow({ maximized: true });

    ctrl.toggleFullScreen(win);
    expect(win.isFullScreen()).toBe(true);

    win.calls.length = 0;
    ctrl.toggleMaximizeOrExitFullScreen(win);
    expect(win.isFullScreen()).toBe(false);
    expect(win.isMaximized()).toBe(true);
    expect(win.calls).toEqual(['setFullScreen(false)', 'maximize']);

    win.calls.length = 0;
    ctrl.toggleMaximizeOrExitFullScreen(win);
    expect(win.isMaximized()).toBe(false);
    expect(win.calls).toEqual(['unmaximize']);
  });

  it('no-ops safely on destroyed windows', () => {
    const ctrl = createFullScreenController('win32');
    const win = createFakeWindow({ destroyed: true });

    expect(ctrl.setFullScreen(win, true)).toBe(false);
    expect(ctrl.toggleFullScreen(win)).toBe(false);
    ctrl.toggleMaximizeOrExitFullScreen(win);
    expect(win.calls).toEqual([]);
  });
});

describe('isFullScreenShortcut', () => {
  it('matches unmodified F11 keyDown only', () => {
    expect(isFullScreenShortcut({ type: 'keyDown', key: 'F11', control: false, alt: false, meta: false })).toBe(true);
    expect(isFullScreenShortcut({ type: 'keyUp', key: 'F11', control: false, alt: false, meta: false })).toBe(false);
    expect(
      isFullScreenShortcut({ type: 'keyDown', key: 'F11', control: false, alt: false, meta: false, isAutoRepeat: true }),
    ).toBe(false);
    expect(isFullScreenShortcut({ type: 'keyDown', key: 'F11', control: true, alt: false, meta: false })).toBe(false);
    expect(isFullScreenShortcut({ type: 'keyDown', key: 'F11', control: false, alt: true, meta: false })).toBe(false);
    expect(isFullScreenShortcut({ type: 'keyDown', key: 'F12', control: false, alt: false, meta: false })).toBe(false);
  });
});
