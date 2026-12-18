// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const playerMocks = {
  nowPlaying: { videoId: 'abc' },
  volume: 0.5,
  togglePlay: vi.fn(),
  toggleMute: vi.fn(),
  setVolume: vi.fn((v: number) => {
    playerMocks.volume = v;
  }),
  next: vi.fn(),
  previous: vi.fn(),
  seek: vi.fn(),
};

const uiMocks = {
  fullScreen: false,
  sidePanel: null as 'lyrics' | 'up-next' | null,
  fullScreenPanel: null as 'lyrics' | 'queue' | null,
  setFullScreen: vi.fn((open: boolean) => {
    uiMocks.fullScreen = open;
  }),
  toggleSidePanel: vi.fn((panel: 'lyrics' | 'up-next') => {
    uiMocks.sidePanel = uiMocks.sidePanel === panel ? null : panel;
  }),
  closeSidePanel: vi.fn(() => {
    uiMocks.sidePanel = null;
  }),
  setFullScreenPanel: vi.fn((panel: 'lyrics' | 'queue' | null) => {
    uiMocks.fullScreenPanel = panel;
  }),
  revealVolume: vi.fn(),
};

vi.mock('@/state/player', () => ({
  usePlayer: {
    getState: () => playerMocks,
  },
  getPlayhead: () => ({ sec: 27, paused: false }),
}));

vi.mock('@/state/ui', () => ({
  useUi: {
    getState: () => uiMocks,
  },
}));

import { ShortcutsHost, useShortcutsSheet } from './ShortcutsSheet';
import { useKeyboardShortcuts } from './useKeyboardShortcuts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Harness() {
  useKeyboardShortcuts();
  return createElement(ShortcutsHost);
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  playerMocks.nowPlaying = { videoId: 'abc' };
  playerMocks.volume = 0.5;
  playerMocks.togglePlay.mockClear();
  playerMocks.toggleMute.mockClear();
  playerMocks.setVolume.mockClear();
  playerMocks.next.mockClear();
  playerMocks.previous.mockClear();
  playerMocks.seek.mockClear();
  useShortcutsSheet.getState().setOpen(false);
  uiMocks.fullScreen = false;
  uiMocks.sidePanel = null;
  uiMocks.fullScreenPanel = null;
  uiMocks.setFullScreen.mockClear();
  uiMocks.toggleSidePanel.mockClear();
  uiMocks.closeSidePanel.mockClear();
  uiMocks.setFullScreenPanel.mockClear();

  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root.render(createElement(MemoryRouter, null, createElement(Harness)));
  });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function press(key: string, init: KeyboardEventInit = {}, target: EventTarget = window) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

describe('useKeyboardShortcuts', () => {
  it('toggles play on Space anywhere outside inputs, including focused buttons', () => {
    press(' ');
    expect(playerMocks.togglePlay).toHaveBeenCalledTimes(1);

    const btn = document.createElement('button');
    host.append(btn);
    press(' ', { code: 'Space' }, btn);
    expect(playerMocks.togglePlay).toHaveBeenCalledTimes(2);

    const input = document.createElement('input');
    host.append(input);
    press(' ', {}, input);
    expect(playerMocks.togglePlay).toHaveBeenCalledTimes(2);
  });

  it('toggles fullscreen (F), mute (M), and lyrics panel / fullscreen lyrics (L)', () => {
    press('f');
    expect(uiMocks.setFullScreen).toHaveBeenCalledWith(true);

    press('L');
    expect(uiMocks.setFullScreenPanel).toHaveBeenCalledWith('lyrics');
    press('l');
    expect(uiMocks.setFullScreenPanel).toHaveBeenCalledWith(null);

    uiMocks.fullScreen = false;
    press('l');
    expect(uiMocks.toggleSidePanel).toHaveBeenCalledWith('lyrics');

    press('m');
    expect(playerMocks.toggleMute).toHaveBeenCalledTimes(1);
  });

  it('adjusts volume with Up/Down arrows and skips with Ctrl+Left/Right', () => {
    press('ArrowUp');
    expect(playerMocks.setVolume).toHaveBeenLastCalledWith(0.55);

    press('ArrowDown');
    expect(playerMocks.setVolume).toHaveBeenLastCalledWith(0.5);

    press('ArrowRight', { ctrlKey: true });
    expect(playerMocks.next).toHaveBeenCalledTimes(1);

    press('ArrowLeft', { ctrlKey: true });
    expect(playerMocks.previous).toHaveBeenCalledTimes(1);
  });

  it('seeks 10 seconds with Left/Right, skips with Shift+Left/Right, toggles Up Next (Q) and the shortcuts sheet (?)', () => {
    press('ArrowRight');
    expect(playerMocks.seek).toHaveBeenLastCalledWith(37);
    press('ArrowLeft');
    expect(playerMocks.seek).toHaveBeenLastCalledWith(17);

    press('ArrowRight', { shiftKey: true });
    expect(playerMocks.next).toHaveBeenCalledTimes(1);
    press('ArrowLeft', { shiftKey: true });
    expect(playerMocks.previous).toHaveBeenCalledTimes(1);
    expect(playerMocks.seek).toHaveBeenCalledTimes(2);

    press('q');
    expect(uiMocks.toggleSidePanel).toHaveBeenCalledWith('up-next');
    uiMocks.fullScreen = true;
    press('Q');
    expect(uiMocks.setFullScreenPanel).toHaveBeenCalledWith('queue');
    press('q');
    expect(uiMocks.setFullScreenPanel).toHaveBeenLastCalledWith(null);

    press('?', { shiftKey: true });
    expect(useShortcutsSheet.getState().open).toBe(true);
  });

  /** A focused element with only [role], as the seek slider is after a click. */
  const withRole = (role: string) => {
    const element = document.createElement('div');
    element.setAttribute('role', role);
    host.append(element);
    return element;
  };

  it('still plays and pauses on Space, mutes on M and skips on Shift+→ with a slider focused', () => {
    const slider = withRole('slider');
    press(' ', {}, slider);
    press('m', {}, slider);
    press('ArrowRight', { shiftKey: true }, slider);
    expect(playerMocks.togglePlay).toHaveBeenCalledTimes(1);
    expect(playerMocks.toggleMute).toHaveBeenCalledTimes(1);
    expect(playerMocks.next).toHaveBeenCalledTimes(1);
  });

  it('gives a slider its own Left/Right', () => {
    const slider = withRole('slider');
    for (const k of ['ArrowLeft', 'ArrowRight']) expect(press(k, {}, slider).defaultPrevented, k).toBe(false);
    expect(playerMocks.seek).not.toHaveBeenCalled();
  });

  it('still gives a menu every key', () => {
    const menu = withRole('menu');
    for (const k of ['m', 'q', '?', 'ArrowLeft', 'ArrowRight']) expect(press(k, { shiftKey: k === '?' }, menu).defaultPrevented, k).toBe(false);
    expect(playerMocks.seek).not.toHaveBeenCalled();
    expect(useShortcutsSheet.getState().open).toBe(false);
  });

  it('keeps Tab on the open shortcuts sheet and closes it on Esc', () => {
    act(() => useShortcutsSheet.getState().setOpen(true));
    expect(press('Tab').defaultPrevented).toBe(true);
    act(() => void press('Escape'));
    expect(useShortcutsSheet.getState().open).toBe(false);
    expect(press('Tab').defaultPrevented).toBe(false);
  });
});
