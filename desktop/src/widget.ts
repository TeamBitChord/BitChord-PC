import { BrowserWindow, ipcMain, nativeTheme, screen } from 'electron';
import { join } from 'node:path';
import type { TrayPlaybackAction, TrayPlaybackState } from './tray';

export type WidgetEdge = 'right' | 'left';
export type WidgetMode = 'edge' | 'free';
export type WidgetTheme = 'dark' | 'light' | 'system';

const THEMES: WidgetTheme[] = ['dark', 'system', 'light'];

const WIDGET_WIDTH = 480;
const WIDGET_HEIGHT = 68;
const PEEK_WIDTH = 14;
const EDGE_MARGIN = 8;
const SLIDE_DURATION_MS = 180;

let widgetWindow: BrowserWindow | null = null;
let getMainWindowRef: (() => BrowserWindow | null) | null = null;
let currentEdge: WidgetEdge = 'right';
let currentMode: WidgetMode = 'edge';
let currentTheme: WidgetTheme = 'dark';
let isExpanded = false;
let slideTimer: ReturnType<typeof setInterval> | null = null;
let latestPlayback: TrayPlaybackState | null = null;

function targetX(expanded: boolean, edge: WidgetEdge): number {
  const { workArea } = screen.getPrimaryDisplay();
  if (edge === 'right') {
    return expanded
      ? workArea.x + workArea.width - WIDGET_WIDTH - EDGE_MARGIN
      : workArea.x + workArea.width - PEEK_WIDTH;
  }
  return expanded
    ? workArea.x + EDGE_MARGIN
    : workArea.x - (WIDGET_WIDTH - PEEK_WIDTH);
}

function defaultY(): number {
  const { workArea } = screen.getPrimaryDisplay();
  return Math.round(workArea.y + (workArea.height - WIDGET_HEIGHT) / 2);
}

function animateToX(destX: number): void {
  if (!widgetWindow || widgetWindow.isDestroyed()) return;
  if (slideTimer) {
    clearInterval(slideTimer);
    slideTimer = null;
  }
  const bounds = widgetWindow.getBounds();
  const startX = bounds.x;
  const delta = destX - startX;
  if (Math.abs(delta) <= 1) {
    widgetWindow.setBounds({ x: destX, y: bounds.y, width: WIDGET_WIDTH, height: WIDGET_HEIGHT });
    return;
  }
  const startTime = Date.now();
  slideTimer = setInterval(() => {
    if (!widgetWindow || widgetWindow.isDestroyed()) {
      if (slideTimer) clearInterval(slideTimer);
      slideTimer = null;
      return;
    }
    const elapsed = Date.now() - startTime;
    const t = Math.min(1, elapsed / SLIDE_DURATION_MS);
    const eased = 1 - Math.pow(1 - t, 3);
    const nextX = Math.round(startX + delta * eased);
    widgetWindow.setBounds({ x: nextX, y: bounds.y, width: WIDGET_WIDTH, height: WIDGET_HEIGHT });
    if (t >= 1) {
      if (slideTimer) clearInterval(slideTimer);
      slideTimer = null;
    }
  }, 16);
}

function resolveTheme(theme: WidgetTheme): 'dark' | 'light' {
  if (theme === 'system') return nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  return theme;
}

function pushState(): void {
  if (!widgetWindow || widgetWindow.isDestroyed()) return;
  widgetWindow.webContents.send('bitchord-widget:state', {
    playback: latestPlayback,
    edge: currentEdge,
    mode: currentMode,
    theme: currentTheme,
    resolvedTheme: resolveTheme(currentTheme),
    expanded: isExpanded,
  });
}

export function setWidgetTheme(theme: WidgetTheme): void {
  if (currentTheme === theme) return;
  currentTheme = theme;
  pushState();
}

export function setWidgetExpanded(expanded: boolean): void {
  if (currentMode !== 'edge') return;
  isExpanded = expanded;
  animateToX(targetX(isExpanded, currentEdge));
  pushState();
}

export function getWidgetSettings(): { visible: boolean; edge: WidgetEdge; mode: WidgetMode; theme: WidgetTheme } {
  return {
    visible: isWidgetVisible(),
    edge: currentEdge,
    mode: currentMode,
    theme: currentTheme,
  };
}

export function setWidgetEdge(edge: WidgetEdge): void {
  if (currentEdge === edge) return;
  currentEdge = edge;
  if (widgetWindow && !widgetWindow.isDestroyed()) {
    const bounds = widgetWindow.getBounds();
    widgetWindow.setBounds({
      x: targetX(isExpanded, currentEdge),
      y: bounds.y,
      width: WIDGET_WIDTH,
      height: WIDGET_HEIGHT,
    });
  }
  pushState();
}

export function setWidgetMode(mode: WidgetMode): void {
  if (currentMode === mode) return;
  currentMode = mode;
  if (slideTimer) {
    clearInterval(slideTimer);
    slideTimer = null;
  }
  isExpanded = true;
  if (widgetWindow && !widgetWindow.isDestroyed()) {
    if (mode === 'free') {
      widgetWindow.setAlwaysOnTop(false);
      widgetWindow.setSkipTaskbar(true);
      const bounds = widgetWindow.getBounds();
      widgetWindow.setBounds({
        x: targetX(true, currentEdge),
        y: bounds.y,
        width: WIDGET_WIDTH,
        height: WIDGET_HEIGHT,
      });
    } else {
      widgetWindow.setAlwaysOnTop(true, 'floating');
      widgetWindow.setSkipTaskbar(true);
      const bounds = widgetWindow.getBounds();
      widgetWindow.setBounds({
        x: targetX(true, currentEdge),
        y: bounds.y,
        width: WIDGET_WIDTH,
        height: WIDGET_HEIGHT,
      });
    }
  }
  pushState();
}

export function toggleWidgetMode(): void {
  setWidgetMode(currentMode === 'edge' ? 'free' : 'edge');
}

export function cycleWidgetTheme(): void {
  const idx = THEMES.indexOf(currentTheme);
  currentTheme = THEMES[(idx + 1) % THEMES.length] ?? 'dark';
  pushState();
}

export function toggleWidgetEdge(): void {
  currentEdge = currentEdge === 'right' ? 'left' : 'right';
  if (widgetWindow && !widgetWindow.isDestroyed()) {
    const bounds = widgetWindow.getBounds();
    widgetWindow.setBounds({
      x: targetX(isExpanded, currentEdge),
      y: bounds.y,
      width: WIDGET_WIDTH,
      height: WIDGET_HEIGHT,
    });
  }
  pushState();
}

export function updateWidgetPlayback(state: TrayPlaybackState): void {
  latestPlayback = state;
  pushState();
}

export function isWidgetVisible(): boolean {
  return Boolean(widgetWindow && !widgetWindow.isDestroyed() && widgetWindow.isVisible());
}

export function toggleWidgetVisibility(): boolean {
  if (!widgetWindow || widgetWindow.isDestroyed()) {
    if (getMainWindowRef) createWidgetWindow(getMainWindowRef);
    return true;
  }
  if (widgetWindow.isVisible()) {
    widgetWindow.hide();
    return false;
  }
  widgetWindow.showInactive();
  return true;
}

export function createWidgetWindow(getMainWindow: () => BrowserWindow | null): BrowserWindow {
  getMainWindowRef = getMainWindow;
  if (widgetWindow && !widgetWindow.isDestroyed()) {
    widgetWindow.showInactive();
    return widgetWindow;
  }

  widgetWindow = new BrowserWindow({
    width: WIDGET_WIDTH,
    height: WIDGET_HEIGHT,
    x: targetX(false, currentEdge),
    y: defaultY(),
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: join(__dirname, 'widgetPreload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  widgetWindow.setAlwaysOnTop(true, 'floating');
  widgetWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  void widgetWindow.loadFile(join(__dirname, 'widget.html'));

  widgetWindow.once('ready-to-show', () => {
    widgetWindow?.showInactive();
    pushState();
  });

  widgetWindow.on('closed', () => {
    if (slideTimer) {
      clearInterval(slideTimer);
      slideTimer = null;
    }
    widgetWindow = null;
  });

  return widgetWindow;
}

export function registerWidgetIpc(getMainWindow: () => BrowserWindow | null): void {
  nativeTheme.on('updated', () => {
    if (currentTheme === 'system') pushState();
  });

  ipcMain.handle('bitchord-widget:get-settings', () => getWidgetSettings());

  ipcMain.handle(
    'bitchord-widget:set-settings',
    (
      _event,
      change: Partial<{ visible: boolean; edge: WidgetEdge; mode: WidgetMode; theme: WidgetTheme }>,
    ) => {
      if (typeof change.visible === 'boolean' && change.visible !== isWidgetVisible()) {
        toggleWidgetVisibility();
      }
      if (change.mode === 'edge' || change.mode === 'free') {
        setWidgetMode(change.mode);
      }
      if (change.edge === 'right' || change.edge === 'left') {
        setWidgetEdge(change.edge);
      }
      if (change.theme && THEMES.includes(change.theme)) {
        setWidgetTheme(change.theme);
      }
      return getWidgetSettings();
    },
  );

  ipcMain.handle('bitchord-widget:get-state', () => ({
    playback: latestPlayback,
    edge: currentEdge,
    mode: currentMode,
    theme: currentTheme,
    expanded: isExpanded,
  }));

  ipcMain.on('bitchord-widget:expand', () => setWidgetExpanded(true));
  ipcMain.on('bitchord-widget:collapse', () => setWidgetExpanded(false));
  ipcMain.on('bitchord-widget:toggle-edge', () => toggleWidgetEdge());
  ipcMain.on('bitchord-widget:toggle-mode', () => toggleWidgetMode());
  ipcMain.on('bitchord-widget:cycle-theme', () => cycleWidgetTheme());
  ipcMain.on('bitchord-widget:move-y', (_event, deltaY: number) => {
    if (!widgetWindow || widgetWindow.isDestroyed() || typeof deltaY !== 'number' || !Number.isFinite(deltaY)) return;
    const { workArea } = screen.getPrimaryDisplay();
    const bounds = widgetWindow.getBounds();
    const minY = workArea.y + EDGE_MARGIN;
    const maxY = workArea.y + workArea.height - WIDGET_HEIGHT - EDGE_MARGIN;
    const nextY = Math.max(minY, Math.min(maxY, Math.round(bounds.y + deltaY)));
    widgetWindow.setBounds({ x: bounds.x, y: nextY, width: WIDGET_WIDTH, height: WIDGET_HEIGHT });
  });

  ipcMain.on('bitchord-widget:action', (_event, action: TrayPlaybackAction | 'show') => {
    const mainWin = getMainWindow();
    if (!mainWin || mainWin.isDestroyed()) return;
    if (action === 'show') {
      if (mainWin.isMinimized()) mainWin.restore();
      mainWin.show();
      mainWin.focus();
      return;
    }
    mainWin.webContents.send('bitchord-playback:action', action);
  });
}
