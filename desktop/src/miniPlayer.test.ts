import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: {
    getPath: () => 'C:\\tmp',
    relaunch: () => {},
    exit: () => {},
  },
  ipcMain: {
    handle: () => {},
    on: () => {},
  },
  screen: {
    getAllDisplays: () => [{ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }],
    getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }),
  },
}));

const {
  CARD_TRAVEL,
  CARD_WINDOW_SIZE,
  DEFAULT_MINI_SETTINGS,
  PILL_WINDOW_SIZE,
  STRIP_DEFAULT_SIZE,
  STRIP_LYRICS_HEIGHT,
  STRIP_LYRICS_MAX_HEIGHT,
  STRIP_LYRICS_MIN_HEIGHT,
  STRIP_LYRICS_TRAVEL,
  STRIP_MAX_HEIGHT,
  STRIP_MAX_WIDTH,
  STRIP_MIN_HEIGHT,
  STRIP_MIN_WIDTH,
  applyGhostWindowState,
  computeCardTransition,
  computeCornerBounds,
  computeDraggedBounds,
  computeResizedBounds,
  computeStripLyricsTransition,
  isBoundsVisibleOnDisplays,
  miniModeLimits,
  needsMiniTransparency,
  normalizeMiniSettings,
} = await import('./miniPlayer');

describe('miniPlayer', () => {
  it('normalizes and clamps miniplayer settings', () => {
    expect(normalizeMiniSettings(null)).toEqual(DEFAULT_MINI_SETTINGS);
    expect(
      normalizeMiniSettings({
        style: 'pill',
        pinned: false,
        lyrics: true,
        alwaysShowWave: true,
        lyricsOpacity: 150,
        coverBlur: 99,
        coverOpacity: -5,
      }),
    ).toEqual({
      ...DEFAULT_MINI_SETTINGS,
      style: 'pill',
      pinned: false,
      lyrics: true,
      alwaysShowWave: true,
      lyricsOpacity: 100,
      coverBlur: 10,
      coverOpacity: 0,
    });
  });

  it('computes mode size limits cleanly', () => {
    expect(miniModeLimits('strip', false)).toEqual({
      minWidth: STRIP_MIN_WIDTH,
      minHeight: STRIP_MIN_HEIGHT,
      maxWidth: STRIP_MAX_WIDTH,
      maxHeight: STRIP_MAX_HEIGHT,
      resizable: true,
    });
    expect(miniModeLimits('strip', true)).toEqual({
      minWidth: STRIP_MIN_WIDTH,
      minHeight: STRIP_LYRICS_MIN_HEIGHT,
      maxWidth: STRIP_MAX_WIDTH,
      maxHeight: STRIP_LYRICS_MAX_HEIGHT,
      resizable: true,
    });
    expect(miniModeLimits('pill', false)).toEqual({
      minWidth: 320,
      minHeight: 60,
      maxWidth: 320,
      maxHeight: 60,
      resizable: false,
    });
    expect(miniModeLimits('pill', true)).toEqual({
      minWidth: 320,
      minHeight: 260,
      maxWidth: 320,
      maxHeight: 260,
      resizable: false,
    });
    expect(miniModeLimits('full', false).maxWidth).toBe(0);
  });

  it('validates bounds visibility and bottom-right corner placement', () => {
    const displays = [{ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }];
    expect(isBoundsVisibleOnDisplays({ x: 1500, y: 900, width: 400, height: 112 }, displays)).toBe(true);
    expect(isBoundsVisibleOnDisplays({ x: 2500, y: 900, width: 400, height: 112 }, displays)).toBe(false);

    expect(computeCornerBounds(displays[0]!.workArea, 400, 112, 16)).toEqual({
      x: 1504,
      y: 912,
      width: 400,
      height: 112,
    });
  });

  it('preserves pill anchor position across upward and downward card transitions', () => {
    const workArea = { x: 0, y: 0, width: 1920, height: 1040 };
    const bottomCornerPill = { x: 1584, y: 964, width: PILL_WINDOW_SIZE.width, height: PILL_WINDOW_SIZE.height };
    const expandedUp = computeCardTransition(bottomCornerPill, workArea, true, true);
    expect(expandedUp.opensUp).toBe(true);
    expect(expandedUp.bounds).toEqual({
      x: 1584,
      y: 964 - CARD_TRAVEL,
      width: CARD_WINDOW_SIZE.width,
      height: CARD_WINDOW_SIZE.height,
    });

    const collapsedBack = computeCardTransition(expandedUp.bounds, workArea, false, expandedUp.opensUp);
    expect(collapsedBack.bounds).toEqual(bottomCornerPill);

    const topCornerPill = { x: 1584, y: 20, width: PILL_WINDOW_SIZE.width, height: PILL_WINDOW_SIZE.height };
    const expandedDown = computeCardTransition(topCornerPill, workArea, true, true);
    expect(expandedDown.opensUp).toBe(false);
    expect(expandedDown.bounds.y).toBe(20);
  });

  it('expands and collapses Strip lyrics height while keeping anchor position', () => {
    const workArea = { x: 0, y: 0, width: 1920, height: 1040 };
    const bottomStrip = { x: 1500, y: 900, width: 460, height: STRIP_DEFAULT_SIZE.height };
    const expandedUp = computeStripLyricsTransition(bottomStrip, workArea, true, true);
    expect(expandedUp.opensUp).toBe(true);
    expect(expandedUp.bounds).toEqual({
      x: 1500,
      y: 900 - STRIP_LYRICS_TRAVEL,
      width: 460,
      height: STRIP_LYRICS_HEIGHT,
    });

    const collapsedBack = computeStripLyricsTransition(expandedUp.bounds, workArea, false, expandedUp.opensUp);
    expect(collapsedBack.bounds).toEqual(bottomStrip);

    const topStrip = { x: 1500, y: 20, width: 460, height: STRIP_DEFAULT_SIZE.height };
    const expandedDown = computeStripLyricsTransition(topStrip, workArea, true, true);
    expect(expandedDown.opensUp).toBe(false);
    expect(expandedDown.bounds.y).toBe(20);

    const customStart = { x: 1500, y: 900, width: 480, height: 140 };
    const expandedCustom = computeStripLyricsTransition(customStart, workArea, true, true, 440, 140);
    expect(expandedCustom.bounds).toEqual({
      x: 1500,
      y: 600,
      width: 480,
      height: 440,
    });
    const collapsedCustom = computeStripLyricsTransition(expandedCustom.bounds, workArea, false, true, 440, 140);
    expect(collapsedCustom.bounds).toEqual(customStart);
  });

  it('computes resized window bounds with opposite-edge anchoring, clamping, and optional aspect ratio', () => {
    const limits = miniModeLimits('strip', true);
    const seGrown = computeResizedBounds(
      { edge: 'se', cursorX: 500, cursorY: 400, bounds: { x: 100, y: 200, width: 400, height: 320 } },
      { x: 1200, y: 1200 },
      limits,
    );
    expect(seGrown).toEqual({ x: 100, y: 200, width: STRIP_MAX_WIDTH, height: STRIP_LYRICS_MAX_HEIGHT });

    const nwAnchor = { x: 500, y: 400, width: 420, height: 360 };
    const nwResized = computeResizedBounds(
      { edge: 'nw', cursorX: 500, cursorY: 400, bounds: nwAnchor },
      { x: 1200, y: 1200 },
      limits,
    );
    expect(nwResized.width).toBe(STRIP_MIN_WIDTH);
    expect(nwResized.height).toBe(STRIP_LYRICS_MIN_HEIGHT);
    expect(nwResized.x + nwResized.width).toBe(nwAnchor.x + nwAnchor.width);
    expect(nwResized.y + nwResized.height).toBe(nwAnchor.y + nwAnchor.height);

    const videoLimits = miniModeLimits('video', false);
    const videoEast = computeResizedBounds(
      { edge: 'e', cursorX: 480, cursorY: 200, bounds: { x: 100, y: 100, width: 480, height: 270 } },
      { x: 640, y: 250 },
      videoLimits,
      16 / 9,
    );
    expect(videoEast).toEqual({ x: 100, y: 100, width: 640, height: 360 });

    const videoSouth = computeResizedBounds(
      { edge: 's', cursorX: 200, cursorY: 370, bounds: { x: 100, y: 100, width: 480, height: 270 } },
      { x: 200, y: 550 },
      videoLimits,
      16 / 9,
    );
    expect(videoSouth).toEqual({ x: 100, y: 100, width: 800, height: 450 });
  });

  it('computes dragged window bounds preserving exact size', () => {
    const anchor = {
      cursorX: 500,
      cursorY: 400,
      bounds: { x: 1200, y: 800, width: 400, height: 112 },
    };
    expect(computeDraggedBounds(anchor, { x: 545, y: 370 })).toEqual({
      x: 1245,
      y: 770,
      width: 400,
      height: 112,
    });
  });

  it('requires window transparency for pill style or strip transparent lyrics', () => {
    expect(needsMiniTransparency({ style: 'strip', transparentLyrics: false })).toBe(false);
    expect(needsMiniTransparency({ style: 'strip', transparentLyrics: true })).toBe(true);
    expect(needsMiniTransparency({ style: 'pill', transparentLyrics: false })).toBe(true);
  });

  it('applies pure Windows click-through and focus state cleanly when toggling Ghost Mode', () => {
    const calls: string[] = [];
    const mockWin = {
      setAlwaysOnTop: (flag: boolean, level?: string) => calls.push(`alwaysOnTop:${flag}:${level ?? ''}`),
      setFocusable: (focusable: boolean) => calls.push(`focusable:${focusable}`),
      setIgnoreMouseEvents: (ignore: boolean, opts?: unknown) =>
        calls.push(`ignoreMouse:${ignore}:${opts ? 'forwarded' : 'pure'}`),
      blur: () => calls.push('blur'),
    };

    applyGhostWindowState(mockWin, true, false);
    expect(calls).toEqual(['alwaysOnTop:true:floating', 'focusable:false', 'ignoreMouse:true:pure', 'blur']);

    calls.length = 0;
    applyGhostWindowState(mockWin, false, true);
    expect(calls).toEqual(['ignoreMouse:false:pure', 'focusable:true', 'alwaysOnTop:true:floating']);
  });
});
