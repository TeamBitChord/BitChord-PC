// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

import HomePage from './HomePage';
import { useHomeLayout } from '@/data/homeLayout';
import { usePlayer } from '@/state/player';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  localStorage.clear();
  useHomeLayout.getState().reset();
  usePlayer.setState({ hideRecents: false });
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

describe('HomePage sections', () => {
  it('shows Recents and the feed shelves without Top Picks or moods', async () => {
    await render();
    expect(headings()).toEqual(['Recents', 'Quick picks', 'Mixed for you']);
    expect(host.textContent).not.toContain('Top Picks for You');
    expect(host.textContent).not.toContain('Find Your Mood');
  });

  it('honors Hide Recents', async () => {
    usePlayer.setState({ hideRecents: true });
    await render();
    expect(headings()).toEqual(['Quick picks', 'Mixed for you']);
  });

  it('applies the saved layout order and visibility', async () => {
    useHomeLayout.getState().setLayout([
      { key: 'shelf:mixed for you', title: 'Mixed for you', visible: true },
      { key: 'recents', title: 'Recents', visible: false },
    ]);
    await render();
    expect(headings()).toEqual(['Mixed for you', 'Quick picks']);
  });
});
