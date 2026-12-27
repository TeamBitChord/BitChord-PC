// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { playTopPick, loadTopPicks, topPicksDeps } = vi.hoisted(() => ({
  playTopPick: vi.fn(async () => {}),
  loadTopPicks: vi.fn(async (_opts?: unknown): Promise<unknown> => null),
  topPicksDeps: vi.fn(() => ({})),
}));

const shelves = [
  { title: 'Quick picks', strapline: null, layout: 'square' as const, items: [], seeAll: null },
  { title: 'Mixed for you', strapline: null, layout: 'square' as const, items: [], seeAll: null },
];
const homeData = { pages: [{ data: shelves }] };
const recentTracks = [
  { videoId: 'v1', title: 'Recent song', artists: [{ name: 'Alpha', id: 'UC_a' }], album: null, durationSec: 180, explicit: false, thumbnail: null, index: null, plays: null },
];
const libraryData = { pages: [{ data: { tracks: recentTracks } }] };
const fetchNextPage = vi.fn();
const refetch = vi.fn();

vi.mock('@/data/music/queries', () => ({
  useHome: () => ({
    data: homeData,
    hasNextPage: false,
    isFetchingNextPage: false,
    isFetchNextPageError: false,
    isError: false,
    error: null,
    fetchNextPage,
    refetch,
  }),
  useLibrary: () => ({ data: libraryData }),
  useYouTubeReady: () => ({ ready: true, missing: false }),
}));
vi.mock('@/extension/useYtAuth', () => ({
  useYtAuth: () => ({ state: 'ready', auth: { active: { name: 'Ada Lovelace', id: 'UC_ada' }, signedIn: true } }),
}));
vi.mock('@/data/topPicksRuntime', () => ({ playTopPick, topPicksDeps }));
vi.mock('@/data/topPicks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/data/topPicks')>()),
  loadTopPicks,
}));

import HomePage from './HomePage';
import { useHomeLayout } from '@/data/homeLayout';
import { usePlayer } from '@/state/player';
import { cardText, type TopPick } from '@/data/topPicks';
import { moodById } from '@/lib/moods';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

const topPick: TopPick = {
  kind: 'PERSONAL_STATION',
  title: 'Your Station',
  subtitle: '',
  images: [],
  watch: { playlistId: 'RDTMAKsupermix' },
  exclude: [],
  hints: [],
};

const moodPick: TopPick = {
  kind: 'MOOD',
  title: 'Love',
  subtitle: '',
  images: [],
  mood: moodById('LOVE'),
  exclude: [],
  hints: ['bollywood'],
};

beforeEach(() => {
  localStorage.clear();
  useHomeLayout.getState().reset();
  usePlayer.setState({ hideRecents: false, hideTopPicks: false, hideHomeMoods: false });
  playTopPick.mockClear();
  loadTopPicks.mockReset();
  loadTopPicks.mockImplementation(async (opts?: unknown) => {
    const o = opts as { listener: string; onShow?: (picks: TopPick[], slot: string) => void };
    o.onShow?.([topPick, moodPick], '2026-10-21T15');
    return [topPick, moodPick];
  });
  vi.stubGlobal('IntersectionObserver', class {
    observe() {}
    disconnect() {}
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  localStorage.clear();
});

async function render() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <HomePage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await Promise.resolve();
  });
}

function headings(): string[] {
  return Array.from(host.querySelectorAll('h2')).map((h) => h.textContent ?? '');
}

describe('HomePage sections and content preferences', () => {
  it('applies the natural order and starts a real queue when a Top Picks card is played', async () => {
    await render();
    expect(headings()).toContain('Top Picks for You');
    expect(headings()).toContain('Recents');
    expect(headings()).toContain('Find Your Mood');
    expect(headings()).toContain('Quick picks');
    expect(headings()).toContain('Mixed for you');
    expect(headings().indexOf('Top Picks for You')).toBeLessThan(headings().indexOf('Recents'));
    expect(loadTopPicks).toHaveBeenCalledWith(expect.objectContaining({ listener: 'Ada Lovelace' }));

    const play = Array.from(host.querySelectorAll('button')).find((b) => b.getAttribute('aria-label') === `Play ${cardText(topPick, 'Ada Lovelace').title}`);
    expect(play).toBeDefined();
    act(() => play!.click());
    expect(playTopPick).toHaveBeenCalledWith(topPick, 'Ada’s Station', shelves);
  });

  it('plays a mood tile through the mood station queue with the hints from Top Picks', async () => {
    await render();
    const tile = host.querySelector('[aria-label="Energy"]') as HTMLElement;
    expect(tile).not.toBeNull();
    act(() => tile.click());
    expect(playTopPick).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'MOOD', mood: moodById('ENERGY'), hints: ['bollywood'] }),
      'Energy',
      shelves,
    );
  });

  it('honors Hide Recents, Hide Top Picks and Hide Home Moods', async () => {
    usePlayer.setState({ hideRecents: true, hideTopPicks: true, hideHomeMoods: true });
    await render();
    expect(headings()).not.toContain('Recents');
    expect(headings()).not.toContain('Top Picks for You');
    expect(headings()).not.toContain('Find Your Mood');
    expect(headings()).toContain('Quick picks');
    expect(loadTopPicks).not.toHaveBeenCalled();
  });

  it('applies the saved layout order and visibility', async () => {
    useHomeLayout.getState().setLayout([
      { key: 'shelf:mixed for you', title: 'Mixed for you', visible: true },
      { key: 'recents', title: 'Recents', visible: false },
      { key: 'top_picks', title: 'Top Picks for You', visible: false },
      { key: 'find_your_mood', title: 'Find Your Mood', visible: false },
    ]);
    await render();
    expect(headings()).toEqual(['Mixed for you', 'Quick picks']);
  });
});
