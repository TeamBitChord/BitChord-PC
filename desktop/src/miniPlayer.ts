import { app, ipcMain, screen, type BrowserWindow, type Rectangle } from 'electron';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { configSet } from './configStore';
import { FileStorage } from './storage';

export type MiniPlayerStyle = 'strip' | 'pill';
export type MiniPlayerMode = 'full' | 'strip' | 'pill' | 'video';
export type MiniResizeEdge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

const RESIZE_EDGES = new Set<MiniResizeEdge>(['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']);

function isResizeEdge(value: unknown): value is MiniResizeEdge {
  return typeof value === 'string' && RESIZE_EDGES.has(value as MiniResizeEdge);
}

export interface MiniPlayerBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MiniPlayerSettings {
  style: MiniPlayerStyle;
  pinned: boolean;
  lyrics: boolean;
  lyricsAutohide: boolean;
  alwaysShowWave: boolean;
  transparentLyrics: boolean;
  lyricsOpacity: number;
  coverBg: boolean;
  pillExtended: boolean;
  coverBlur: number;
  coverOpacity: number;
}

export interface MiniPlayerSnapshot {
  mode: MiniPlayerMode;
  pinned: boolean;
  ghostMode: boolean;
  cardExpanded: boolean;
  cardOpensUp: boolean;
  transparentCapable: boolean;
  restartRequired: boolean;
  settings: MiniPlayerSettings;
}

export const FULL_MIN_WIDTH = 760;
export const FULL_MIN_HEIGHT = 560;
export const FULL_DEFAULT_WIDTH = 1280;
export const FULL_DEFAULT_HEIGHT = 820;

export const STRIP_DEFAULT_SIZE = { width: 400, height: 112 } as const;
export const STRIP_MIN_WIDTH = 300;
export const STRIP_MAX_WIDTH = 900;
export const STRIP_MIN_HEIGHT = 96;
export const STRIP_MAX_HEIGHT = 360;
export const STRIP_LYRICS_HEIGHT = 320;
export const STRIP_LYRICS_MIN_HEIGHT = 220;
export const STRIP_LYRICS_MAX_HEIGHT = 960;
export const STRIP_LYRICS_TRAVEL = STRIP_LYRICS_HEIGHT - STRIP_DEFAULT_SIZE.height;

export const PILL_WINDOW_SIZE = { width: 320, height: 60 } as const;
export const CARD_WINDOW_SIZE = { width: 320, height: 260 } as const;
export const CARD_TRAVEL = CARD_WINDOW_SIZE.height - PILL_WINDOW_SIZE.height;

export const VIDEO_DEFAULT_SIZE = { width: 480, height: 270 } as const;
export const VIDEO_MIN_SIZE = { width: 240, height: 135 } as const;
export const VIDEO_MAX_SIZE = { width: 1280, height: 720 } as const;

const CORNER_MARGIN = 16;

export const DEFAULT_MINI_SETTINGS: MiniPlayerSettings = {
  style: 'strip',
  pinned: true,
  lyrics: false,
  lyricsAutohide: true,
  alwaysShowWave: false,
  transparentLyrics: false,
  lyricsOpacity: 20,
  coverBg: true,
  pillExtended: false,
  coverBlur: 3,
  coverOpacity: 69,
};

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export function normalizeMiniSettings(raw: unknown): MiniPlayerSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_MINI_SETTINGS };
  const v = raw as Partial<MiniPlayerSettings>;
  return {
    style: v.style === 'pill' ? 'pill' : 'strip',
    pinned: typeof v.pinned === 'boolean' ? v.pinned : DEFAULT_MINI_SETTINGS.pinned,
    lyrics: typeof v.lyrics === 'boolean' ? v.lyrics : DEFAULT_MINI_SETTINGS.lyrics,
    lyricsAutohide: typeof v.lyricsAutohide === 'boolean' ? v.lyricsAutohide : DEFAULT_MINI_SETTINGS.lyricsAutohide,
    alwaysShowWave: typeof v.alwaysShowWave === 'boolean' ? v.alwaysShowWave : DEFAULT_MINI_SETTINGS.alwaysShowWave,
    transparentLyrics: typeof v.transparentLyrics === 'boolean' ? v.transparentLyrics : DEFAULT_MINI_SETTINGS.transparentLyrics,
    lyricsOpacity: Math.round(clampNumber(v.lyricsOpacity, 0, 100, DEFAULT_MINI_SETTINGS.lyricsOpacity)),
    coverBg: typeof v.coverBg === 'boolean' ? v.coverBg : DEFAULT_MINI_SETTINGS.coverBg,
    pillExtended: typeof v.pillExtended === 'boolean' ? v.pillExtended : DEFAULT_MINI_SETTINGS.pillExtended,
    coverBlur: Math.round(clampNumber(v.coverBlur, 0, 10, DEFAULT_MINI_SETTINGS.coverBlur)),
    coverOpacity: Math.round(clampNumber(v.coverOpacity, 0, 100, DEFAULT_MINI_SETTINGS.coverOpacity)),
  };
}

export function miniModeLimits(
  mode: MiniPlayerMode,
  expanded: boolean,
): { minWidth: number; minHeight: number; maxWidth: number; maxHeight: number; resizable: boolean } {
  switch (mode) {
    case 'strip': {
      return expanded
        ? {
            minWidth: STRIP_MIN_WIDTH,
            minHeight: STRIP_LYRICS_MIN_HEIGHT,
            maxWidth: STRIP_MAX_WIDTH,
            maxHeight: STRIP_LYRICS_MAX_HEIGHT,
            resizable: true,
          }
        : {
            minWidth: STRIP_MIN_WIDTH,
            minHeight: STRIP_MIN_HEIGHT,
            maxWidth: STRIP_MAX_WIDTH,
            maxHeight: STRIP_MAX_HEIGHT,
            resizable: true,
          };
    }
    case 'pill': {
      const size = expanded ? CARD_WINDOW_SIZE : PILL_WINDOW_SIZE;
      return {
        minWidth: size.width,
        minHeight: size.height,
        maxWidth: size.width,
        maxHeight: size.height,
        resizable: false,
      };
    }
    case 'video':
      return {
        minWidth: VIDEO_MIN_SIZE.width,
        minHeight: VIDEO_MIN_SIZE.height,
        maxWidth: VIDEO_MAX_SIZE.width,
        maxHeight: VIDEO_MAX_SIZE.height,
        resizable: true,
      };
    case 'full':
    default:
      return {
        minWidth: FULL_MIN_WIDTH,
        minHeight: FULL_MIN_HEIGHT,
        maxWidth: 0,
        maxHeight: 0,
        resizable: true,
      };
  }
}

export function sanitizeBounds(raw: unknown): MiniPlayerBounds | null {
  if (!raw || typeof raw !== 'object') return null;
  const b = raw as Partial<MiniPlayerBounds>;
  if (
    typeof b.x !== 'number' || !Number.isFinite(b.x) ||
    typeof b.y !== 'number' || !Number.isFinite(b.y) ||
    typeof b.width !== 'number' || !Number.isFinite(b.width) || b.width <= 0 ||
    typeof b.height !== 'number' || !Number.isFinite(b.height) || b.height <= 0
  ) {
    return null;
  }
  return {
    x: Math.round(b.x),
    y: Math.round(b.y),
    width: Math.round(b.width),
    height: Math.round(b.height),
  };
}

export function clampMiniBounds(bounds: MiniPlayerBounds, mode: Exclude<MiniPlayerMode, 'full'>): MiniPlayerBounds {
  const limits = miniModeLimits(mode, false);
  const width =
    limits.maxWidth > 0
      ? Math.min(limits.maxWidth, Math.max(limits.minWidth, bounds.width))
      : Math.max(limits.minWidth, bounds.width);
  const height =
    limits.maxHeight > 0
      ? Math.min(limits.maxHeight, Math.max(limits.minHeight, bounds.height))
      : Math.max(limits.minHeight, bounds.height);
  return {
    x: Math.round(bounds.x),
    y: Math.round(bounds.y),
    width: Math.round(width),
    height: Math.round(height),
  };
}

/** Checks that the top-center grip area overlaps at least one active display workArea. */
export function isBoundsVisibleOnDisplays(
  bounds: MiniPlayerBounds,
  displays: readonly { workArea: Rectangle }[],
): boolean {
  const gripW = Math.min(bounds.width, 120);
  const gripX0 = bounds.x + (bounds.width - gripW) / 2;
  const gripX1 = gripX0 + gripW;
  const gripY0 = bounds.y + 4;
  const gripY1 = bounds.y + 20;

  return displays.some(({ workArea: w }) => {
    const overlapX = Math.min(gripX1, w.x + w.width) - Math.max(gripX0, w.x);
    const overlapY = Math.min(gripY1, w.y + w.height) - Math.max(gripY0, w.y);
    return overlapX > 16 && overlapY > 8;
  });
}

export function computeCornerBounds(
  workArea: Rectangle,
  width: number,
  height: number,
  margin = CORNER_MARGIN,
): MiniPlayerBounds {
  const w = Math.min(width, workArea.width);
  const h = Math.min(height, workArea.height);
  const x = Math.max(workArea.x, Math.round(workArea.x + workArea.width - w - margin));
  const y = Math.max(workArea.y, Math.round(workArea.y + workArea.height - h - margin));
  return { x, y, width: Math.round(w), height: Math.round(h) };
}

export function computeCenteredBounds(workArea: Rectangle, width: number, height: number): MiniPlayerBounds {
  const w = Math.min(width, workArea.width);
  const h = Math.min(height, workArea.height);
  return {
    x: Math.round(workArea.x + (workArea.width - w) / 2),
    y: Math.round(workArea.y + (workArea.height - h) / 2),
    width: Math.round(w),
    height: Math.round(h),
  };
}

export function computeCardTransition(
  current: MiniPlayerBounds,
  workArea: Rectangle,
  expanding: boolean,
  wasOpensUp: boolean,
): { bounds: MiniPlayerBounds; opensUp: boolean } {
  if (expanding) {
    const fitsUp = current.y - CARD_TRAVEL >= workArea.y;
    const fitsDown = current.y + CARD_WINDOW_SIZE.height <= workArea.y + workArea.height;
    const opensUp = fitsUp || !fitsDown;
    const y = opensUp ? Math.max(workArea.y, current.y - CARD_TRAVEL) : current.y;
    return {
      opensUp,
      bounds: {
        x: Math.round(current.x),
        y: Math.round(y),
        width: CARD_WINDOW_SIZE.width,
        height: CARD_WINDOW_SIZE.height,
      },
    };
  }

  const maxY = Math.max(workArea.y, workArea.y + workArea.height - PILL_WINDOW_SIZE.height);
  const y = wasOpensUp ? Math.min(maxY, current.y + CARD_TRAVEL) : current.y;
  return {
    opensUp: wasOpensUp,
    bounds: {
      x: Math.round(current.x),
      y: Math.round(y),
      width: PILL_WINDOW_SIZE.width,
      height: PILL_WINDOW_SIZE.height,
    },
  };
}

export function computeStripLyricsTransition(
  current: MiniPlayerBounds,
  workArea: Rectangle,
  expanding: boolean,
  wasOpensUp: boolean,
  targetLyricsHeight: number = STRIP_LYRICS_HEIGHT,
  targetCollapsedHeight: number = STRIP_DEFAULT_SIZE.height,
): { bounds: MiniPlayerBounds; opensUp: boolean } {
  const width = Math.min(STRIP_MAX_WIDTH, Math.max(STRIP_MIN_WIDTH, Math.round(current.width)));
  const lyricsHeight = Math.round(
    clampNumber(targetLyricsHeight, STRIP_LYRICS_MIN_HEIGHT, STRIP_LYRICS_MAX_HEIGHT, STRIP_LYRICS_HEIGHT),
  );
  const collapsedHeight = Math.round(
    clampNumber(targetCollapsedHeight, STRIP_MIN_HEIGHT, STRIP_MAX_HEIGHT, STRIP_DEFAULT_SIZE.height),
  );

  if (expanding) {
    const travel = Math.max(0, lyricsHeight - current.height);
    const fitsUp = current.y - travel >= workArea.y;
    const fitsDown = current.y + lyricsHeight <= workArea.y + workArea.height;
    const opensUp = fitsUp || !fitsDown;
    const y = opensUp ? Math.max(workArea.y, current.y - travel) : current.y;
    return {
      opensUp,
      bounds: {
        x: Math.round(current.x),
        y: Math.round(y),
        width,
        height: lyricsHeight,
      },
    };
  }

  const travel = Math.max(0, current.height - collapsedHeight);
  const maxY = Math.max(workArea.y, workArea.y + workArea.height - collapsedHeight);
  const y = wasOpensUp ? Math.min(maxY, current.y + travel) : current.y;
  return {
    opensUp: wasOpensUp,
    bounds: {
      x: Math.round(current.x),
      y: Math.round(y),
      width,
      height: collapsedHeight,
    },
  };
}

function clampAxis(value: number, min: number, max: number): number {
  return max > 0 ? Math.min(max, Math.max(min, value)) : Math.max(min, value);
}

/** Computes resized window bounds anchored at the opposite corner/edge with min/max & optional aspect-ratio clamping. */
export function computeResizedBounds(
  anchor: { edge: MiniResizeEdge; cursorX: number; cursorY: number; bounds: MiniPlayerBounds },
  cursor: { x: number; y: number },
  limits: { minWidth: number; minHeight: number; maxWidth: number; maxHeight: number },
  aspectRatio = 0,
): MiniPlayerBounds {
  const dx = cursor.x - anchor.cursorX;
  const dy = cursor.y - anchor.cursorY;
  const rightEdge = anchor.bounds.x + anchor.bounds.width;
  const bottomEdge = anchor.bounds.y + anchor.bounds.height;

  let width = anchor.bounds.width;
  if (anchor.edge.includes('e')) width = anchor.bounds.width + dx;
  else if (anchor.edge.includes('w')) width = anchor.bounds.width - dx;
  width = clampAxis(width, limits.minWidth, limits.maxWidth);

  let height = anchor.bounds.height;
  if (anchor.edge.includes('s')) height = anchor.bounds.height + dy;
  else if (anchor.edge.includes('n')) height = anchor.bounds.height - dy;
  height = clampAxis(height, limits.minHeight, limits.maxHeight);

  if (aspectRatio > 0) {
    if (anchor.edge === 'n' || anchor.edge === 's') {
      width = clampAxis(Math.round(height * aspectRatio), limits.minWidth, limits.maxWidth);
      height = clampAxis(Math.round(width / aspectRatio), limits.minHeight, limits.maxHeight);
    } else {
      height = clampAxis(Math.round(width / aspectRatio), limits.minHeight, limits.maxHeight);
      width = clampAxis(Math.round(height * aspectRatio), limits.minWidth, limits.maxWidth);
    }
  }

  const roundedW = Math.round(width);
  const roundedH = Math.round(height);
  const x = anchor.edge.includes('w') ? rightEdge - roundedW : anchor.bounds.x;
  const y = anchor.edge.includes('n') ? bottomEdge - roundedH : anchor.bounds.y;

  return {
    x: Math.round(x),
    y: Math.round(y),
    width: roundedW,
    height: roundedH,
  };
}

export function computeDraggedBounds(
  anchor: { cursorX: number; cursorY: number; bounds: MiniPlayerBounds },
  cursor: { x: number; y: number },
): MiniPlayerBounds {
  return {
    x: Math.round(anchor.bounds.x + (cursor.x - anchor.cursorX)),
    y: Math.round(anchor.bounds.y + (cursor.y - anchor.cursorY)),
    width: anchor.bounds.width,
    height: anchor.bounds.height,
  };
}

function miniStorePath(): string {
  return join(app.getPath('userData'), 'bitchord-mini.json');
}

export function needsMiniTransparency(
  settings: Pick<MiniPlayerSettings, 'style' | 'transparentLyrics'>,
): boolean {
  return settings.style === 'pill' || settings.transparentLyrics;
}

/** Reads saved miniplayer transparency settings synchronously before creating BrowserWindow so `transparent` matches on launch. */
export function readInitialMiniTransparentSync(): boolean {
  try {
    const parsed = JSON.parse(readFileSync(miniStorePath(), 'utf8')) as { settings?: unknown };
    return needsMiniTransparency(normalizeMiniSettings(parsed?.settings));
  } catch {
    return false;
  }
}

let store: FileStorage | null = null;
function miniStore(): FileStorage {
  store ??= new FileStorage(miniStorePath());
  return store;
}

export function flushMiniPlayerSettings(): void {
  store?.flush();
}

let currentSettings: MiniPlayerSettings = { ...DEFAULT_MINI_SETTINGS };
let stripBounds: MiniPlayerBounds | null = null;
let stripLyricsHeight = STRIP_LYRICS_HEIGHT;
let pillBounds: MiniPlayerBounds | null = null;
let videoBounds: MiniPlayerBounds | null = null;

let activeMode: MiniPlayerMode = 'full';
let ghostMode = false;
let cardExpanded = false;
let cardOpensUp = true;
let stripLyricsOpensUp = true;
let transparentCapable = false;
let switching = false;
let videoAspectRatio = 16 / 9;
let fullWindowBackup: { bounds: MiniPlayerBounds; maximized: boolean } | null = null;
let dragAnchor: { cursorX: number; cursorY: number; bounds: MiniPlayerBounds } | null = null;
let resizeAnchor: { edge: MiniResizeEdge; cursorX: number; cursorY: number; bounds: MiniPlayerBounds } | null = null;
let boundsSaveTimer: ReturnType<typeof setTimeout> | null = null;
let getMainWindow: (() => BrowserWindow | null) | null = null;

function buildSnapshot(): MiniPlayerSnapshot {
  return {
    mode: activeMode,
    pinned: activeMode === 'full' ? false : currentSettings.pinned,
    ghostMode: activeMode === 'full' ? false : ghostMode,
    cardExpanded: activeMode === 'pill' ? cardExpanded : false,
    cardOpensUp: activeMode === 'pill' ? cardOpensUp : true,
    transparentCapable,
    restartRequired: needsMiniTransparency(currentSettings) !== transparentCapable,
    settings: { ...currentSettings },
  };
}

export function isGhostMode(): boolean {
  return ghostMode && activeMode !== 'full';
}

export interface GhostWindowTarget {
  setAlwaysOnTop(flag: boolean, level?: 'normal' | 'floating' | 'torn-off-menu' | 'modal-panel' | 'main-menu' | 'status' | 'pop-up-menu' | 'screen-saver'): void;
  setFocusable(focusable: boolean): void;
  setIgnoreMouseEvents(ignore: boolean): void;
  blur(): void;
}

export function applyGhostWindowState(win: GhostWindowTarget, enabled: boolean, pinned: boolean): void {
  if (enabled) {
    win.setAlwaysOnTop(true, 'floating');
    win.setFocusable(false);
    win.setIgnoreMouseEvents(true);
    win.blur();
  } else {
    win.setIgnoreMouseEvents(false);
    win.setFocusable(true);
    win.setAlwaysOnTop(pinned, 'floating');
  }
}

export function setGhostMode(enabled: boolean): MiniPlayerSnapshot {
  const win = getMainWindow?.();
  if (activeMode === 'full' || !win || win.isDestroyed()) {
    ghostMode = false;
    return buildSnapshot();
  }
  ghostMode = enabled;
  applyGhostWindowState(win, enabled, currentSettings.pinned);
  broadcastSnapshot();
  return buildSnapshot();
}

export function toggleGhostMode(): MiniPlayerSnapshot {
  if (activeMode === 'full') return buildSnapshot();
  return setGhostMode(!ghostMode);
}

export function disableGhostModeIfActive(): void {
  if (ghostMode) setGhostMode(false);
}

export async function toggleMiniFromGlobal(): Promise<MiniPlayerSnapshot> {
  if (activeMode !== 'full') return exitMiniMode();
  return enterMiniMode(false);
}

export async function toggleMiniLyricsFromGlobal(): Promise<boolean> {
  const win = getMainWindow?.();
  if (!win || win.isDestroyed() || activeMode !== 'strip') return false;
  currentSettings = { ...currentSettings, lyrics: !currentSettings.lyrics };
  await miniStore().set({ settings: currentSettings });
  configSet({ miniPlayer: currentSettings });
  setStripLyricsExpanded(currentSettings.lyrics);
  broadcastSnapshot();
  return true;
}

function broadcastSnapshot(): void {
  const win = getMainWindow?.();
  if (!win || win.isDestroyed()) return;
  win.webContents.send('bitchord-mini:state', buildSnapshot());
}

function applyWindowLimits(win: BrowserWindow, mode: MiniPlayerMode, expanded: boolean): void {
  const limits = miniModeLimits(mode, expanded);
  // Set resizable true before adjusting min/max on Windows so Electron commits bounds cleanly.
  win.setResizable(true);
  win.setMinimumSize(limits.minWidth, limits.minHeight);
  win.setMaximumSize(limits.maxWidth, limits.maxHeight);
  win.setResizable(limits.resizable);
  win.setMaximizable(mode === 'full');
}

function savedBoundsForMode(mode: Exclude<MiniPlayerMode, 'full'>): MiniPlayerBounds | null {
  if (mode === 'strip') return stripBounds;
  if (mode === 'pill') return pillBounds;
  return videoBounds;
}

function defaultSizeForMode(mode: Exclude<MiniPlayerMode, 'full'>): { width: number; height: number } {
  if (mode === 'strip') return STRIP_DEFAULT_SIZE;
  if (mode === 'pill') return PILL_WINDOW_SIZE;
  return VIDEO_DEFAULT_SIZE;
}

function persistBoundsForMode(mode: Exclude<MiniPlayerMode, 'full'>, rawBounds: MiniPlayerBounds): void {
  if (mode === 'strip' && currentSettings.lyrics) {
    const nextLyricsHeight = Math.round(
      clampNumber(rawBounds.height, STRIP_LYRICS_MIN_HEIGHT, STRIP_LYRICS_MAX_HEIGHT, stripLyricsHeight),
    );
    const collapsedHeight = Math.round(
      clampNumber(stripBounds?.height, STRIP_MIN_HEIGHT, STRIP_MAX_HEIGHT, STRIP_DEFAULT_SIZE.height),
    );
    const normalized = clampMiniBounds(
      {
        x: rawBounds.x,
        y: stripLyricsOpensUp ? rawBounds.y + Math.max(0, nextLyricsHeight - collapsedHeight) : rawBounds.y,
        width: rawBounds.width,
        height: collapsedHeight,
      },
      'strip',
    );
    stripLyricsHeight = nextLyricsHeight;
    stripBounds = normalized;
    void miniStore().set({ stripBounds: normalized, stripLyricsHeight });
    return;
  }

  const normalized =
    mode === 'pill' && cardExpanded && cardOpensUp
      ? {
          x: rawBounds.x,
          y: rawBounds.y + CARD_TRAVEL,
          width: PILL_WINDOW_SIZE.width,
          height: PILL_WINDOW_SIZE.height,
        }
      : clampMiniBounds(rawBounds, mode);

  if (mode === 'strip') {
    stripBounds = normalized;
    void miniStore().set({ stripBounds: normalized });
  } else if (mode === 'pill') {
    pillBounds = normalized;
    void miniStore().set({ pillBounds: normalized });
  } else {
    videoBounds = normalized;
    void miniStore().set({ videoBounds: normalized });
  }
}

function scheduleBoundsSave(win: BrowserWindow): void {
  if (
    activeMode === 'full' ||
    switching ||
    dragAnchor !== null ||
    resizeAnchor !== null ||
    win.isDestroyed() ||
    win.isMinimized() ||
    win.isMaximized()
  ) {
    return;
  }
  const mode = activeMode;
  if (boundsSaveTimer) clearTimeout(boundsSaveTimer);
  boundsSaveTimer = setTimeout(() => {
    boundsSaveTimer = null;
    if (activeMode !== mode || switching || win.isDestroyed() || win.isMinimized() || win.isMaximized()) return;
    persistBoundsForMode(mode, win.getBounds());
  }, 180);
}

async function leaveFullScreenIfNeeded(win: BrowserWindow): Promise<void> {
  if (!win.isFullScreen()) return;
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      win.removeListener('leave-full-screen', finish);
      resolve();
    };
    win.once('leave-full-screen', finish);
    win.setFullScreen(false);
    setTimeout(finish, 180);
  });
}

async function enterMiniMode(preferVideo: boolean): Promise<MiniPlayerSnapshot> {
  const win = getMainWindow?.();
  if (!win || win.isDestroyed()) return buildSnapshot();

  const targetMode: Exclude<MiniPlayerMode, 'full'> = preferVideo
    ? 'video'
    : currentSettings.style === 'pill' && transparentCapable
      ? 'pill'
      : 'strip';

  if (activeMode === targetMode) return buildSnapshot();
  if (switching) return buildSnapshot();

  switching = true;
  dragAnchor = null;
  resizeAnchor = null;
  try {
    if (win.webContents.isDevToolsOpened()) {
      win.webContents.closeDevTools();
    }
    if (activeMode === 'full') {
      await leaveFullScreenIfNeeded(win);
      const maximized = win.isMaximized();
      const normal = sanitizeBounds(win.getNormalBounds()) ?? {
        x: 0,
        y: 0,
        width: FULL_DEFAULT_WIDTH,
        height: FULL_DEFAULT_HEIGHT,
      };
      fullWindowBackup = { bounds: normal, maximized };
      if (maximized) win.unmaximize();
    } else {
      persistBoundsForMode(activeMode, win.getBounds());
      win.setIgnoreMouseEvents(false);
      win.setAspectRatio(0);
    }

    ghostMode = false;
    win.setIgnoreMouseEvents(false);
    win.setFocusable(true);
    cardExpanded = false;
    cardOpensUp = true;
    activeMode = targetMode;

    const displays = screen.getAllDisplays();
    const saved = savedBoundsForMode(targetMode);
    const currentDisplay = screen.getDisplayMatching(win.getBounds());
    const fallbackSize = defaultSizeForMode(targetMode);
    const baseBounds =
      saved && isBoundsVisibleOnDisplays(saved, displays)
        ? clampMiniBounds(saved, targetMode)
        : computeCornerBounds(currentDisplay.workArea, fallbackSize.width, fallbackSize.height);

    let targetBounds = baseBounds;
    let expanded = false;
    if (targetMode === 'strip' && currentSettings.lyrics) {
      const transition = computeStripLyricsTransition(
        baseBounds,
        currentDisplay.workArea,
        true,
        stripLyricsOpensUp,
        stripLyricsHeight,
        baseBounds.height,
      );
      stripLyricsOpensUp = transition.opensUp;
      targetBounds = transition.bounds;
      expanded = true;
    }

    if (targetMode === 'video') {
      videoAspectRatio = 16 / 9;
    }

    // Clear limits before setting bounds across modes with differing min/max constraints.
    win.setResizable(true);
    win.setMinimumSize(1, 1);
    win.setMaximumSize(0, 0);
    win.setBounds(targetBounds);
    applyWindowLimits(win, targetMode, expanded);
    win.setAlwaysOnTop(currentSettings.pinned, 'floating');
    win.setAspectRatio(targetMode === 'video' ? videoAspectRatio : 0);

    broadcastSnapshot();
    return buildSnapshot();
  } finally {
    switching = false;
  }
}

async function exitMiniMode(): Promise<MiniPlayerSnapshot> {
  const win = getMainWindow?.();
  if (!win || win.isDestroyed() || activeMode === 'full') return buildSnapshot();
  if (switching) return buildSnapshot();

  switching = true;
  dragAnchor = null;
  resizeAnchor = null;
  try {
    if (boundsSaveTimer) {
      clearTimeout(boundsSaveTimer);
      boundsSaveTimer = null;
    }
    persistBoundsForMode(activeMode, win.getBounds());

    ghostMode = false;
    win.setIgnoreMouseEvents(false);
    win.setFocusable(true);
    win.setAspectRatio(0);
    win.setAlwaysOnTop(false);
    applyWindowLimits(win, 'full', false);

    const displays = screen.getAllDisplays();
    const backup = fullWindowBackup;
    fullWindowBackup = null;

    if (backup && isBoundsVisibleOnDisplays(backup.bounds, displays)) {
      win.setBounds(backup.bounds);
      if (backup.maximized) win.maximize();
    } else {
      const workArea = screen.getDisplayMatching(win.getBounds()).workArea;
      const w = backup?.bounds.width ?? FULL_DEFAULT_WIDTH;
      const h = backup?.bounds.height ?? FULL_DEFAULT_HEIGHT;
      win.setBounds(computeCenteredBounds(workArea, w, h));
      if (backup?.maximized) win.maximize();
    }

    activeMode = 'full';
    ghostMode = false;
    cardExpanded = false;
    cardOpensUp = true;
    broadcastSnapshot();
    return buildSnapshot();
  } finally {
    switching = false;
  }
}

function setCardExpanded(expanded: boolean): MiniPlayerSnapshot {
  const win = getMainWindow?.();
  if (!win || win.isDestroyed() || activeMode !== 'pill') return buildSnapshot();
  if (cardExpanded === expanded) return buildSnapshot();

  const current = win.getBounds();
  const workArea = screen.getDisplayMatching(current).workArea;
  const transition = computeCardTransition(current, workArea, expanded, cardOpensUp);

  cardExpanded = expanded;
  cardOpensUp = transition.opensUp;

  switching = true;
  try {
    win.setResizable(true);
    win.setMinimumSize(1, 1);
    win.setMaximumSize(0, 0);
    win.setBounds(transition.bounds);
    applyWindowLimits(win, 'pill', expanded);
  } finally {
    switching = false;
  }

  broadcastSnapshot();
  return buildSnapshot();
}

function setStripLyricsExpanded(expanding: boolean): void {
  const win = getMainWindow?.();
  if (!win || win.isDestroyed() || activeMode !== 'strip') return;
  const current = win.getBounds();
  const workArea = screen.getDisplayMatching(current).workArea;

  if (expanding) {
    stripBounds = clampMiniBounds(current, 'strip');
  } else {
    stripLyricsHeight = Math.round(
      clampNumber(current.height, STRIP_LYRICS_MIN_HEIGHT, STRIP_LYRICS_MAX_HEIGHT, stripLyricsHeight),
    );
  }
  const collapsedHeight = Math.round(
    clampNumber(stripBounds?.height, STRIP_MIN_HEIGHT, STRIP_MAX_HEIGHT, STRIP_DEFAULT_SIZE.height),
  );
  const transition = computeStripLyricsTransition(
    current,
    workArea,
    expanding,
    stripLyricsOpensUp,
    stripLyricsHeight,
    collapsedHeight,
  );
  stripLyricsOpensUp = transition.opensUp;

  if (!expanding) {
    stripBounds = clampMiniBounds(transition.bounds, 'strip');
  }
  void miniStore().set({ stripBounds: stripBounds ?? transition.bounds, stripLyricsHeight });

  switching = true;
  try {
    win.setResizable(true);
    win.setMinimumSize(1, 1);
    win.setMaximumSize(0, 0);
    win.setBounds(transition.bounds);
    applyWindowLimits(win, 'strip', expanding);
  } finally {
    switching = false;
  }
}

export function attachMiniWindow(window: BrowserWindow): void {
  window.on('move', () => scheduleBoundsSave(window));
  window.on('resize', () => scheduleBoundsSave(window));
  window.on('maximize', () => {
    if (activeMode !== 'full' && !switching && !window.isDestroyed()) {
      window.unmaximize();
    }
  });
  window.on('closed', () => {
    if (boundsSaveTimer) {
      clearTimeout(boundsSaveTimer);
      boundsSaveTimer = null;
    }
    activeMode = 'full';
    ghostMode = false;
    cardExpanded = false;
    dragAnchor = null;
    resizeAnchor = null;
    fullWindowBackup = null;
  });
}

export async function setUpMiniPlayer(
  getWindow: () => BrowserWindow | null,
  fromPage: (event: { sender: Electron.WebContents; senderFrame?: Electron.WebFrameMain | null }) => boolean,
  isTransparentCapable: boolean,
): Promise<void> {
  getMainWindow = getWindow;
  transparentCapable = isTransparentCapable;

  const saved = await miniStore().get(['settings', 'stripBounds', 'stripLyricsHeight', 'pillBounds', 'videoBounds']);
  currentSettings = normalizeMiniSettings(saved.settings);
  stripBounds = sanitizeBounds(saved.stripBounds);
  stripLyricsHeight = Math.round(
    clampNumber(saved.stripLyricsHeight, STRIP_LYRICS_MIN_HEIGHT, STRIP_LYRICS_MAX_HEIGHT, STRIP_LYRICS_HEIGHT),
  );
  pillBounds = sanitizeBounds(saved.pillBounds);
  videoBounds = sanitizeBounds(saved.videoBounds);

  ipcMain.handle('bitchord-mini:snapshot', (event) => (fromPage(event) ? buildSnapshot() : null));

  ipcMain.handle('bitchord-mini:set-settings', async (event, patch: unknown) => {
    if (!fromPage(event)) return null;
    const rawPatch = patch && typeof patch === 'object' ? (patch as Partial<MiniPlayerSettings>) : {};
    const prevLyrics = currentSettings.lyrics;
    currentSettings = normalizeMiniSettings({ ...currentSettings, ...rawPatch });
    await miniStore().set({ settings: currentSettings });
    configSet({ miniPlayer: currentSettings });

    const win = getMainWindow?.();
    if (win && !win.isDestroyed() && activeMode !== 'full') {
      if (typeof rawPatch.pinned === 'boolean') {
        win.setAlwaysOnTop(currentSettings.pinned, 'floating');
      }
      if (activeMode === 'strip' && typeof rawPatch.lyrics === 'boolean' && currentSettings.lyrics !== prevLyrics) {
        setStripLyricsExpanded(currentSettings.lyrics);
      }
    }
    broadcastSnapshot();
    return buildSnapshot();
  });

  ipcMain.handle('bitchord-mini:toggle', async (event, preferVideo?: unknown) => {
    if (!fromPage(event)) return null;
    if (activeMode !== 'full') return exitMiniMode();
    return enterMiniMode(Boolean(preferVideo));
  });

  ipcMain.handle('bitchord-mini:enter', async (event, preferVideo?: unknown) => {
    if (!fromPage(event)) return null;
    return enterMiniMode(Boolean(preferVideo));
  });

  ipcMain.handle('bitchord-mini:exit', async (event) => {
    if (!fromPage(event)) return null;
    return exitMiniMode();
  });

  ipcMain.handle('bitchord-mini:set-pinned', async (event, pinned: unknown) => {
    if (!fromPage(event) || typeof pinned !== 'boolean') return null;
    currentSettings = { ...currentSettings, pinned };
    await miniStore().set({ settings: currentSettings });
    configSet({ miniPlayer: currentSettings });
    const win = getMainWindow?.();
    if (win && !win.isDestroyed() && activeMode !== 'full') {
      win.setAlwaysOnTop(pinned, 'floating');
    }
    broadcastSnapshot();
    return buildSnapshot();
  });

  ipcMain.handle('bitchord-mini:set-card', (event, expanded: unknown) => {
    if (!fromPage(event) || typeof expanded !== 'boolean') return null;
    return setCardExpanded(expanded);
  });

  ipcMain.handle('bitchord-mini:set-ghost', (event, enabled: unknown) => {
    if (!fromPage(event) || typeof enabled !== 'boolean') return null;
    return setGhostMode(enabled);
  });

  ipcMain.on('bitchord-mini:set-aspect-ratio', (event, ratio: unknown) => {
    if (!fromPage(event) || activeMode !== 'video') return;
    if (typeof ratio !== 'number' || !Number.isFinite(ratio) || ratio < 0.5 || ratio > 3) return;
    videoAspectRatio = ratio;
    const win = getMainWindow?.();
    if (win && !win.isDestroyed()) win.setAspectRatio(ratio);
  });

  ipcMain.on('bitchord-mini:ignore-mouse', (event, ignore: unknown) => {
    if (!fromPage(event) || activeMode !== 'pill' || !transparentCapable) return;
    if (typeof ignore !== 'boolean') return;
    const win = getMainWindow?.();
    if (win && !win.isDestroyed()) win.setIgnoreMouseEvents(ignore, { forward: true });
  });

  ipcMain.on('bitchord-mini:drag-start', (event) => {
    if (!fromPage(event) || activeMode === 'full') return;
    const win = getMainWindow?.();
    if (!win || win.isDestroyed()) return;
    resizeAnchor = null;
    const cursor = screen.getCursorScreenPoint();
    dragAnchor = { cursorX: cursor.x, cursorY: cursor.y, bounds: win.getBounds() };
  });

  ipcMain.on('bitchord-mini:drag-move', (event) => {
    if (!fromPage(event) || activeMode === 'full' || !dragAnchor) return;
    const win = getMainWindow?.();
    if (!win || win.isDestroyed()) return;
    win.setBounds(computeDraggedBounds(dragAnchor, screen.getCursorScreenPoint()));
  });

  ipcMain.on('bitchord-mini:drag-end', (event) => {
    if (!fromPage(event)) return;
    const wasDragging = dragAnchor !== null;
    dragAnchor = null;
    if (!wasDragging || activeMode === 'full') return;
    const win = getMainWindow?.();
    if (win && !win.isDestroyed()) persistBoundsForMode(activeMode, win.getBounds());
  });

  ipcMain.on('bitchord-mini:resize-start', (event, edge: unknown) => {
    if (!fromPage(event) || (activeMode !== 'strip' && activeMode !== 'video') || !isResizeEdge(edge)) return;
    const win = getMainWindow?.();
    if (!win || win.isDestroyed()) return;
    dragAnchor = null;
    applyWindowLimits(win, activeMode, activeMode === 'strip' ? currentSettings.lyrics : false);
    const cursor = screen.getCursorScreenPoint();
    resizeAnchor = { edge, cursorX: cursor.x, cursorY: cursor.y, bounds: win.getBounds() };
  });

  ipcMain.on('bitchord-mini:resize-move', (event) => {
    if (!fromPage(event) || !resizeAnchor || (activeMode !== 'strip' && activeMode !== 'video')) return;
    const win = getMainWindow?.();
    if (!win || win.isDestroyed()) return;
    const limits = miniModeLimits(activeMode, activeMode === 'strip' ? currentSettings.lyrics : false);
    const ratio = activeMode === 'video' ? videoAspectRatio : 0;
    win.setBounds(computeResizedBounds(resizeAnchor, screen.getCursorScreenPoint(), limits, ratio), false);
  });

  ipcMain.on('bitchord-mini:resize-end', (event) => {
    if (!fromPage(event)) return;
    const wasResizing = resizeAnchor !== null;
    resizeAnchor = null;
    if (!wasResizing || (activeMode !== 'strip' && activeMode !== 'video')) return;
    const win = getMainWindow?.();
    if (win && !win.isDestroyed()) persistBoundsForMode(activeMode, win.getBounds());
  });

  ipcMain.handle('bitchord-mini:relaunch', (event) => {
    if (!fromPage(event)) return false;
    flushMiniPlayerSettings();
    app.relaunch();
    app.exit(0);
    return true;
  });
}
