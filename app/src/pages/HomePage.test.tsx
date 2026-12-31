// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Shelf } from '@/data/music/types';
import { useHomeShelves } from '@/home/layout';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const shelf = (title: string, strapline: string | null = null): Shelf => ({ title, strapline, layout: 'square', items: [], seeAll: null });

const feed = vi.hoisted(() => ({
  pages: [] as { data: unknown[] }[],
  recent: [] as unknown[],
  more: false,
  historyLoading: false,
  fetchNextPage: (() => {}) as () => void,
}));

vi.mock('@/data/music/queries', () => ({
  useYouTubeReady: () => ({ missing: false }),
  useHome: () => ({
    data: feed.pages ? { pages: feed.pages } : undefined,
    hasNextPage: feed.more,
    isFetchingNextPage: false,
    isFetchNextPageError: false,
    isError: false,
    fetchNextPage: feed.fetchNextPage,
  }),
  useLibrary: () => ({ data: { pages: [{ data: { tracks: feed.recent } }] }, isLoading: feed.historyLoading }),
}));
vi.mock('@/components/music/ShelfView', () => ({
  ShelfView: ({ shelf }: { shelf: Shelf }) => <section>{shelf.title}</section>,
  TrackShelf: ({ title }: { title: string }) => <section>{title}</section>,
}));
vi.mock('@/components/PageHeader', () => ({ PageHeader: () => null }));
vi.mock('@/components/music/States', () => ({ LoadError: () => null, LoadMoreError: () => null, NeedsExtension: () => null }));
vi.mock('@/skeletons/PageSkeletons', () => ({ HomeSkeleton: () => null }));
vi.mock('@/skeletons/ShelfSkeleton', () => ({ ShelfSkeleton: () => null }));

const { default: HomePage } = await import('./HomePage');

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  localStorage.clear();
  useHomeShelves.setState({ order: [], disabled: [], seen: [], present: [] });
  feed.pages = [];
  feed.recent = [];
  feed.more = false;
  feed.historyLoading = false;
  feed.fetchNextPage = vi.fn();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  globalThis.IntersectionObserver ??= class {
    observe() {}
    disconnect() {}
  } as never;
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const titles = () => [...host.querySelectorAll('section')].map((s) => s.textContent);
const render = () => act(() => root.render(<HomePage />));

describe('HomePage shelves', () => {
  it("shows YouTube's order, after Recently Played, when nothing is saved", () => {
    feed.recent = [{ videoId: 'v1' }];
    feed.pages = [{ data: [shelf('Quick picks'), shelf('Listen again')] }];
    render();
    expect(titles()).toEqual(['Recently Played', 'Quick picks', 'Listen again']);
  });

  it('applies the saved order and hides switched-off shelves, Recently Played included', () => {
    feed.recent = [{ videoId: 'v1' }];
    feed.pages = [{ data: [shelf('Quick picks'), shelf('Listen again'), shelf('Mixed for you')] }];
    useHomeShelves.setState({ order: ['t:listen again', 't:quick picks'], disabled: ['t:recently played'] });
    render();
    expect(titles()).toEqual(['Listen again', 'Quick picks', 'Mixed for you']);
  });

  it('remembers the shelves it showed', () => {
    feed.pages = [{ data: [shelf('Quick picks')] }];
    render();
    expect(useHomeShelves.getState().seen.map((e) => e.title)).toEqual(['Quick picks']);
  });

  it('puts Recently Played first when the history loads after the feed', () => {
    feed.pages = [{ data: [shelf('Song mixes'), shelf('Listen again')] }];
    render();
    feed.recent = [{ videoId: 'v1' }];
    render();
    expect(titles()).toEqual(['Recently Played', 'Song mixes', 'Listen again']);
    expect(useHomeShelves.getState().present).toEqual(['t:recently played', 't:song mixes', 't:listen again']);
  });

  it('places Recently Played by the saved order when the history loads before the feed', () => {
    feed.recent = [{ videoId: 'v1' }];
    useHomeShelves.setState({ order: ['t:listen again', 't:recently played'] });
    feed.pages = undefined as never;
    render();
    feed.pages = [{ data: [shelf('Listen again')] }];
    render();
    expect(titles()).toEqual(['Listen again', 'Recently Played']);
  });

  it('re-sorts when the saved layout arrives after Home has drawn', () => {
    feed.pages = [{ data: [shelf('A'), shelf('B'), shelf('C')] }];
    render();
    act(() => useHomeShelves.getState().hydrate({ order: ['t:c', 't:a', 't:b'], disabled: ['t:b'] }));
    expect(titles()).toEqual(['C', 'A']);
  });

  it('waits for a placed shelf on a later page instead of drawing the ones below it first', () => {
    feed.pages = [{ data: [shelf('A'), shelf('C')] }];
    feed.more = true;
    useHomeShelves.setState({ order: ['t:a', 't:b', 't:c'] });
    render();
    expect(titles()).toEqual(['A']);
    expect(feed.fetchNextPage).toHaveBeenCalled();
    feed.pages = [...feed.pages, { data: [shelf('B')] }];
    feed.more = false;
    render();
    expect(titles()).toEqual(['A', 'B', 'C']);
  });

  it('shows everything once the feed ends, skipping placed shelves not in it', () => {
    feed.pages = [{ data: [shelf('A'), shelf('C')] }];
    useHomeShelves.setState({ order: ['t:a', 't:b', 't:c'] });
    render();
    expect(titles()).toEqual(['A', 'C']);
  });

  it('stops waiting after three pages for a placed shelf that may not be in the feed', () => {
    feed.pages = [{ data: [shelf('A')] }, { data: [shelf('C')] }];
    feed.more = true;
    useHomeShelves.setState({ order: ['t:a', 't:b', 't:c'] });
    render();
    expect(titles()).toEqual(['A']);
    feed.pages = [...feed.pages, { data: [shelf('D')] }];
    render();
    expect(titles()).toEqual(['A', 'C', 'D']);
    expect(feed.fetchNextPage).toHaveBeenCalledTimes(1);
  });

  it('waits for the history before drawing shelves placed below Recently Played', () => {
    feed.pages = [{ data: [shelf('A'), shelf('B')] }];
    feed.historyLoading = true;
    useHomeShelves.setState({ order: ['t:a', 't:recently played', 't:b'] });
    render();
    expect(titles()).toEqual(['A']);
    feed.recent = [{ videoId: 'v1' }];
    feed.historyLoading = false;
    render();
    expect(titles()).toEqual(['A', 'Recently Played', 'B']);
  });

  it("doesn't fetch ahead when nothing is placed", () => {
    feed.pages = [{ data: [shelf('A')] }];
    feed.more = true;
    render();
    expect(titles()).toEqual(['A']);
    expect(feed.fetchNextPage).not.toHaveBeenCalled();
  });
});
