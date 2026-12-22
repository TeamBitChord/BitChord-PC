import type { BrowserWindow, Rectangle } from 'electron';

interface WindowState {
  bounds?: Rectangle;
  maximized: boolean;
  fullscreen: boolean;
}

export function readWindowState(raw: unknown, displays: Rectangle[]): WindowState {
  const saved = raw as Partial<WindowState> | null;
  const mode = { maximized: saved?.maximized === true, fullscreen: saved?.fullscreen === true };
  const b = saved?.bounds;
  if (!b || ![b.x, b.y, b.width, b.height].every(Number.isSafeInteger) || b.width < 760 || b.height < 560) return mode;
  // A removed monitor or changed display scale must not strand the title bar.
  const area = displays.find((d) => b.x >= d.x && b.y >= d.y && b.x < d.x + d.width && b.y < d.y + d.height);
  if (!area) return mode;
  const width = Math.min(b.width, area.width);
  const height = Math.min(b.height, area.height);
  const x = Math.min(b.x, area.x + area.width - width);
  const y = Math.min(b.y, area.y + area.height - height);
  return { ...mode, bounds: { x, y, width, height } };
}

export function restoreWindow(win: BrowserWindow, saved: WindowState, save: (state: WindowState) => void) {
  let maximized = saved.maximized;
  let fullscreen = saved.fullscreen;
  let bounds = saved.bounds ?? win.getBounds();
  const remember = () => {
    if (!win.isMinimized() && !fullscreen && !win.isFullScreen()) {
      maximized = win.isMaximized();
      const normal = win.getNormalBounds();
      // Fractional display scaling can round the frame outwards on each launch.
      // Keep the original rectangle until the window actually moves or resizes.
      if (Math.abs(normal.x - bounds.x) > 2 || Math.abs(normal.y - bounds.y) > 2 ||
          Math.abs(normal.width - bounds.width) > 6 || Math.abs(normal.height - bounds.height) > 6) {
        bounds = normal;
      }
    }
    save({ bounds, maximized, fullscreen });
  };
  const setFullScreen = (on: boolean) => {
    if (on && !win.isFullScreen()) {
      remember();
      // Windows can emit unmaximize while entering full screen.
      fullscreen = true;
    }
    win.setFullScreen(on);
  };
  win.once('ready-to-show', () => {
    // Enter full screen directly so Windows keeps the normal restore bounds.
    if (saved.fullscreen) win.setFullScreen(true);
    else if (saved.maximized) win.maximize();
    win.show();
    win.on('maximize', remember);
    win.on('unmaximize', remember);
    win.on('enter-full-screen', () => {
      fullscreen = true;
      remember();
    });
    win.on('leave-full-screen', () => {
      fullscreen = false;
      if (maximized && !win.isMaximized()) win.maximize();
      remember();
    });
    win.on('resized', remember);
    win.on('moved', remember);
    win.on('close', remember);
  });
  return { remember, setFullScreen };
}
