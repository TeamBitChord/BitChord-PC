// @vitest-environment happy-dom
import { QueryClientProvider } from '@tanstack/react-query';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FALLBACK_TRIO } from '@/lib/meshPalette';
import { queryClient } from '@/lib/queryClient';
import { useLyricsSettings } from '@/lyrics/settings';
import { DEFAULT_MINI_PLAYER_SNAPSHOT, useMiniPlayer } from '@/state/miniPlayer';
import { useKaraoke } from '@/playback/karaoke/store';
import { usePlayer } from '@/state/player';
import {
  buildOneUiWavePath,
  computeMiniLyricScale,
  computeWordProgress,
  deriveSeekWavePalette,
  flattenWordSegments,
  MINI_LYRIC_SCALE_MAX,
  MINI_LYRIC_SCALE_MIN,
  MiniPlayer,
} from './MiniPlayer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);

  usePlayer.setState({
    nowPlaying: {
      videoId: 'vid-1',
      title: 'Test Song',
      artist: 'Test Artist',
      artworkUrl: null,
      durationSec: 180,
      streamInfo: null,
      stream: null,
    },
    queue: [
      {
        entryId: 'q1',
        tier: 'context',
        source: { title: 'Test Album', type: 'album' },
        track: {
          videoId: 'vid-1',
          title: 'Test Song',
          artists: [{ name: 'Test Artist', id: 'art-1' }],
          album: { name: 'Test Album', id: 'alb-1' },
          durationSec: 180,
          explicit: false,
          thumbnail: null,
          index: null,
          plays: null,
        },
      },
    ],
    index: 0,
    status: 'paused',
  });
  useKaraoke.setState({ on: false, status: 'off', level: 0.2 });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function renderMini() {
  act(() => {
    root.render(
      createElement(QueryClientProvider, { client: queryClient }, createElement(MiniPlayer)),
    );
  });
}

describe('MiniPlayer', () => {
  it('renders strip, pill, expanded card, and video modes without infinite update loops', () => {
    useMiniPlayer.setState({
      snapshot: { ...DEFAULT_MINI_PLAYER_SNAPSHOT, mode: 'strip', pinned: true },
    });
    renderMini();
    expect(host.textContent).toContain('Test Song');
    expect(host.querySelector('[data-full-screen]')).not.toBeNull();
    expect(host.querySelector('[aria-hidden="true"]')).not.toBeNull();
    expect((host.firstElementChild as HTMLElement | null)?.className).toContain('rounded-[16px]');
    const stripHandles = host.querySelectorAll('[data-resize-edge]');
    expect(stripHandles.length).toBe(8);
    expect([...stripHandles].every((el) => el.hasAttribute('data-no-drag'))).toBe(true);

    useMiniPlayer.setState({
      snapshot: {
        ...DEFAULT_MINI_PLAYER_SNAPSHOT,
        mode: 'pill',
        cardExpanded: false,
        transparentCapable: true,
      },
    });
    renderMini();
    expect(host.textContent).toContain('Test Song');

    useMiniPlayer.setState({
      snapshot: {
        ...DEFAULT_MINI_PLAYER_SNAPSHOT,
        mode: 'pill',
        cardExpanded: true,
        transparentCapable: true,
      },
    });
    renderMini();
    expect(host.textContent).toContain('Test Album');

    useMiniPlayer.setState({
      snapshot: { ...DEFAULT_MINI_PLAYER_SNAPSHOT, mode: 'video', pinned: true },
    });
    renderMini();
    expect(host.querySelector('[aria-label="Play"]')).not.toBeNull();
    expect(host.querySelectorAll('[data-resize-edge]').length).toBe(8);

    useMiniPlayer.setState({
      snapshot: {
        ...DEFAULT_MINI_PLAYER_SNAPSHOT,
        mode: 'strip',
        settings: { ...DEFAULT_MINI_PLAYER_SNAPSHOT.settings, lyrics: true },
      },
    });
    renderMini();
    const lyricsEl = host.querySelector('[data-mini-lyrics]');
    const playerEl = host.querySelector('[data-mini-player-bar]');
    const romanjiBtn = host.querySelector('[aria-label="Toggle romanji"]');
    const translateBtn = host.querySelector('[aria-label="Toggle translate"]');
    expect(lyricsEl).not.toBeNull();
    expect(playerEl).not.toBeNull();
    expect(
      Boolean(lyricsEl && playerEl && (lyricsEl.compareDocumentPosition(playerEl) & Node.DOCUMENT_POSITION_FOLLOWING)),
    ).toBe(true);
    expect(romanjiBtn?.textContent?.trim()).toBe('');
    expect(translateBtn?.textContent?.trim()).toBe('');
    expect(host.querySelector('[aria-label="Karaoke: turn the vocals down"]')).not.toBeNull();

    useKaraoke.setState({ on: true, status: 'singing', level: 0.3 });
    renderMini();
    expect(host.querySelector('[aria-label="Vocal level"]')).not.toBeNull();

    useMiniPlayer.setState({
      snapshot: {
        ...DEFAULT_MINI_PLAYER_SNAPSHOT,
        mode: 'strip',
        transparentCapable: true,
        settings: {
          ...DEFAULT_MINI_PLAYER_SNAPSHOT.settings,
          lyrics: true,
          transparentLyrics: true,
          lyricsAutohide: true,
        },
      },
    });
    renderMini();
    const transparentRoot = host.firstElementChild as HTMLElement | null;
    const hiddenBar = host.querySelector('[data-mini-player-bar]') as HTMLElement | null;
    expect(transparentRoot?.className).toContain('bg-transparent');
    expect(hiddenBar?.className).toContain('opacity-0');
    const backdrop = host.querySelector('[data-mini-lyrics-backdrop]') as HTMLElement | null;
    expect(backdrop).not.toBeNull();
    expect(backdrop?.style.opacity).toBe('0.2');
    expect(backdrop?.style.backgroundColor).not.toBe('');
    expect(hiddenBar?.querySelector('[aria-hidden="true"]')).not.toBeNull();
    expect(host.querySelector('[data-scrubber]')?.className).toContain('opacity-0');
    expect(host.querySelector('[data-wave-path]')).not.toBeNull();
    expect(host.querySelectorAll('[data-resize-edge]').length).toBe(8);

    useMiniPlayer.setState({
      snapshot: {
        ...DEFAULT_MINI_PLAYER_SNAPSHOT,
        mode: 'strip',
        transparentCapable: true,
        settings: {
          ...DEFAULT_MINI_PLAYER_SNAPSHOT.settings,
          lyrics: true,
          transparentLyrics: true,
          lyricsOpacity: 0,
          lyricsAutohide: true,
          alwaysShowWave: true,
        },
      },
    });
    renderMini();
    expect(host.querySelector('[data-mini-lyrics-backdrop]')).toBeNull();
    expect((host.querySelector('[data-mini-player-bar]') as HTMLElement | null)?.className).toContain('opacity-0');
    expect(host.querySelector('[data-scrubber]')?.className).toContain('opacity-100');
  });

  it('generates empty silk wave path when paused and rising layered curves when playing', () => {
    const flat = buildOneUiWavePath({
      width: 300,
      baseY: 17,
      maxHeight: 14.5,
      progress: 0.5,
      phase: 1.2,
      activity: 0,
      layer: 0,
      spectrum: null,
      energy: -1,
    });
    expect(flat).toBe('');

    const spectrum = new Uint8Array(32).fill(180);
    const layer0 = buildOneUiWavePath({
      width: 300,
      baseY: 17,
      maxHeight: 14.5,
      progress: 0.5,
      phase: 1.2,
      activity: 1,
      layer: 0,
      spectrum,
      energy: 0.7,
    });
    const layer1 = buildOneUiWavePath({
      width: 300,
      baseY: 17,
      maxHeight: 14.5,
      progress: 0.5,
      phase: 1.2,
      activity: 1,
      layer: 1,
      spectrum,
      energy: 0.7,
    });
    const layer2 = buildOneUiWavePath({
      width: 300,
      baseY: 17,
      maxHeight: 14.5,
      progress: 0.5,
      phase: 1.2,
      activity: 1,
      layer: 2,
      spectrum,
      energy: 0.7,
    });
    expect(layer0.endsWith('Z')).toBe(true);
    expect(layer1).not.toBe(layer0);
    expect(layer2).not.toBe(layer1);

    const yValues = [...layer0.matchAll(/[ML]\s+[\d.]+\s+([\d.]+)/g)].map((m) => Number(m[1]));
    expect(Math.min(...yValues)).toBeLessThan(17);
    expect(Math.max(...yValues)).toBeLessThanOrEqual(17);
  });

  it('scales lyric font factor proportionally within min/max bounds', () => {
    expect(computeMiniLyricScale(400, 208)).toBe(1);
    expect(computeMiniLyricScale(0, 0)).toBe(1);
    const medium = computeMiniLyricScale(600, 320);
    expect(medium).toBeGreaterThan(1);
    expect(medium).toBeLessThan(MINI_LYRIC_SCALE_MAX);
    expect(computeMiniLyricScale(900, 800)).toBe(MINI_LYRIC_SCALE_MAX);
    expect(computeMiniLyricScale(280, 100)).toBe(MINI_LYRIC_SCALE_MIN);
    expect(computeMiniLyricScale(300, 600)).toBeLessThanOrEqual(0.95);
  });

  it('derives deeper song-matched wave colors for colorful covers and pastel lift for dark/noir covers', () => {
    const parseLightness = (hsl: string) => Number(hsl.match(/(\d+)%\)$/)?.[1] ?? '0');

    const colorful = deriveSeekWavePalette({
      deep: [0.18, 0.04, 0.04],
      prim: [0.46, 0.14, 0.12],
      acc: [0.62, 0.24, 0.16],
    });
    expect(colorful.mode).toBe('dark');
    expect(parseLightness(colorful.line)).toBeLessThanOrEqual(48);

    const darkColored = deriveSeekWavePalette({
      deep: [0.05, 0.03, 0.09],
      prim: [0.10, 0.06, 0.16],
      acc: [0.16, 0.10, 0.24],
    });
    expect(darkColored.mode).toBe('pastel');
    expect(parseLightness(darkColored.line)).toBeGreaterThanOrEqual(70);

    const darkNoir = deriveSeekWavePalette({
      deep: [0.06, 0.06, 0.06],
      prim: [0.13, 0.13, 0.13],
      acc: [0.22, 0.22, 0.22],
    });
    expect(darkNoir.mode).toBe('pastel');
    expect(parseLightness(darkNoir.line)).toBeGreaterThanOrEqual(70);

    expect(deriveSeekWavePalette(FALLBACK_TRIO).mode).toBe('pastel');
  });

  it('pauses lyric auto-scroll on manual wheel scroll and snaps back via Resume auto-scroll button', () => {
    const ls = useLyricsSettings.getState();
    const order = ls.order.filter((id) => !ls.disabled.includes(id)).join(',');
    const lyricsKey = ['lyrics', 'vid-1', 'Test Song', 'Test Artist', null, null, order, ls.preferSyllables];
    queryClient.setQueryData(lyricsKey, {
      synced: true,
      source: 'lrclib',
      lines: [
        { timeMs: 0, text: 'Line one', words: [], sungUntilMs: null, background: null, alignment: 'start' },
        { timeMs: 5000, text: 'Line two', words: [], sungUntilMs: null, background: null, alignment: 'start' },
      ],
    });

    const scrollSpy = vi.fn();
    const origScrollIntoView = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scrollSpy;

    try {
      useMiniPlayer.setState({
        snapshot: {
          ...DEFAULT_MINI_PLAYER_SNAPSHOT,
          mode: 'strip',
          settings: { ...DEFAULT_MINI_PLAYER_SNAPSHOT.settings, lyrics: true },
        },
      });
      renderMini();

      expect(host.querySelector('[aria-label="Resume auto-scroll"]')).toBeNull();
      const scroller = host.querySelector('[data-mini-lyrics-scroll]') as HTMLElement | null;
      expect(scroller).not.toBeNull();

      act(() => {
        scroller?.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true }));
      });

      const resumeBtn = host.querySelector('[aria-label="Resume auto-scroll"]') as HTMLButtonElement | null;
      expect(resumeBtn).not.toBeNull();
      const callsBeforeClick = scrollSpy.mock.calls.length;

      act(() => {
        resumeBtn?.click();
      });

      expect(host.querySelector('[aria-label="Resume auto-scroll"]')).toBeNull();
      expect(scrollSpy.mock.calls.length).toBeGreaterThan(callsBeforeClick);
    } finally {
      HTMLElement.prototype.scrollIntoView = origScrollIntoView;
      queryClient.removeQueries({ queryKey: ['lyrics'] });
    }
  });

  it('supports word-by-word segments, quick lyrics offset adjustments, and Ghost Mode button', () => {
    expect(computeWordProgress(1000, 2000, 500)).toBe(0);
    expect(computeWordProgress(1000, 2000, 1500)).toBe(0.5);
    expect(computeWordProgress(1000, 2000, 2500)).toBe(1);

    const segments = flattenWordSegments([
      {
        startMs: 0,
        endMs: 600,
        text: 'hello',
        syllables: [
          { startMs: 0, endMs: 250, startChar: 0, endChar: 2 },
          { startMs: 250, endMs: 600, startChar: 2, endChar: 5 },
        ],
      },
      { startMs: 650, endMs: 1100, text: 'world', syllables: [] },
    ]);
    expect(segments).toEqual([
      { text: 'he', startMs: 0, endMs: 250, spaceAfter: false },
      { text: 'llo', startMs: 250, endMs: 600, spaceAfter: true },
      { text: 'world', startMs: 650, endMs: 1100, spaceAfter: false },
    ]);

    const ls = useLyricsSettings.getState();
    ls.setOffsetMs(0);
    const order = ls.order.filter((id) => !ls.disabled.includes(id)).join(',');
    const lyricsKey = ['lyrics', 'vid-1', 'Test Song', 'Test Artist', null, null, order, ls.preferSyllables];
    queryClient.setQueryData(lyricsKey, {
      synced: true,
      source: 'lrclib',
      lines: [
        {
          timeMs: 0,
          text: 'hello world',
          sungUntilMs: 2000,
          background: null,
          alignment: 'start',
          words: [
            { startMs: 0, endMs: 500, text: 'hello', syllables: [] },
            { startMs: 550, endMs: 1200, text: 'world', syllables: [] },
          ],
        },
      ],
    });

    try {
      useMiniPlayer.setState({
        snapshot: {
          ...DEFAULT_MINI_PLAYER_SNAPSHOT,
          mode: 'strip',
          settings: { ...DEFAULT_MINI_PLAYER_SNAPSHOT.settings, lyrics: true },
        },
      });
      renderMini();

      expect(host.querySelectorAll('[data-lyric-word]').length).toBe(2);
      expect(host.querySelector('[aria-label="Ghost mode (click-through)"]')).not.toBeNull();

      const offsetToggle = host.querySelector('[aria-label="Toggle lyrics offset"]') as HTMLButtonElement | null;
      expect(offsetToggle).not.toBeNull();
      act(() => {
        offsetToggle?.click();
      });

      const plusBtn = host.querySelector('[aria-label="Lyrics offset +0.1s"]') as HTMLButtonElement | null;
      const resetBtn = host.querySelector('[aria-label="Reset lyrics offset"]') as HTMLButtonElement | null;
      expect(plusBtn).not.toBeNull();
      expect(resetBtn?.textContent).toContain('+0.0 s');

      act(() => {
        plusBtn?.click();
      });
      expect(useLyricsSettings.getState().offsetMs).toBe(100);

      act(() => {
        (host.querySelector('[aria-label="Reset lyrics offset"]') as HTMLButtonElement | null)?.click();
      });
      expect(useLyricsSettings.getState().offsetMs).toBe(0);
    } finally {
      ls.setOffsetMs(0);
      queryClient.removeQueries({ queryKey: ['lyrics'] });
    }
  });
});
