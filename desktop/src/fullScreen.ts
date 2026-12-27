/** Minimal Electron BrowserWindow surface needed for OS full-screen transitions. */
export interface FullScreenWindow {
  isDestroyed(): boolean;
  isFullScreen(): boolean;
  isMaximized(): boolean;
  setFullScreenable(fullscreenable: boolean): void;
  unmaximize(): void;
  maximize(): void;
  setFullScreen(flag: boolean): void;
  focus(): void;
}

/** Minimal Electron before-input-event payload for matching F11. */
export interface FullScreenInput {
  type: string;
  key: string;
  control: boolean;
  alt: boolean;
  meta: boolean;
  isAutoRepeat?: boolean;
}

/** Matches an unmodified F11 key press (ignoring auto-repeat and key-up). */
export function isFullScreenShortcut(input: FullScreenInput): boolean {
  return (
    input.type === 'keyDown' &&
    input.key === 'F11' &&
    !input.control &&
    !input.alt &&
    !input.meta &&
    !input.isAutoRepeat
  );
}

/**
 * Reliable OS full-screen transitions for frameless desktop windows.
 *
 * On Windows, calling `setFullScreen(true)` directly on a maximized frameless
 * BrowserWindow can leave the window clipped to the work area behind the
 * taskbar. Unmaximizing first lets Windows DWM promote the window above the
 * taskbar cleanly, and the maximized state is restored on exit.
 */
export function createFullScreenController(platform: NodeJS.Platform = process.platform) {
  const wasMaximized = new WeakMap<FullScreenWindow, boolean>();

  const setFullScreen = (win: FullScreenWindow, on: boolean): boolean => {
    if (win.isDestroyed()) return false;
    if (on) {
      if (win.isFullScreen()) return true;
      win.setFullScreenable(true);
      const maximized = win.isMaximized();
      wasMaximized.set(win, maximized);
      if (maximized && platform === 'win32') {
        win.unmaximize();
      }
      win.setFullScreen(true);
      win.focus();
      return win.isFullScreen();
    }
    if (!win.isFullScreen()) {
      wasMaximized.delete(win);
      return false;
    }
    const restoreMax = wasMaximized.get(win) ?? false;
    wasMaximized.delete(win);
    win.setFullScreen(false);
    if (restoreMax && platform === 'win32' && !win.isDestroyed()) {
      win.maximize();
    }
    return win.isFullScreen();
  };

  const toggleFullScreen = (win: FullScreenWindow): boolean => {
    if (win.isDestroyed()) return false;
    return setFullScreen(win, !win.isFullScreen());
  };

  const toggleMaximizeOrExitFullScreen = (win: FullScreenWindow): void => {
    if (win.isDestroyed()) return;
    if (win.isFullScreen()) {
      setFullScreen(win, false);
      return;
    }
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  };

  return {
    setFullScreen,
    toggleFullScreen,
    toggleMaximizeOrExitFullScreen,
  };
}
