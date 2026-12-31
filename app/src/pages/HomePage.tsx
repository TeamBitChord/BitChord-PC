import { useEffect, useMemo, useRef } from 'react';
import { PageHeader } from '@/components/PageHeader';
import { ShelfView, TrackShelf } from '@/components/music/ShelfView';
import { LoadError, LoadMoreError, NeedsExtension } from '@/components/music/States';
import { useHome, useLibrary, useYouTubeReady } from '@/data/music/queries';
import type { Shelf, Track } from '@/data/music/types';
import { matchShelves, orderShelves, useHomeShelves } from '@/home/layout';
import { HomeSkeleton } from '@/skeletons/PageSkeletons';
import { ShelfSkeleton } from '@/skeletons/ShelfSkeleton';

const RECENT_TITLE = 'Recently Played';
const RECENT_LIMIT = 20;
const RECENT_SOURCE = { title: RECENT_TITLE, type: 'home' as const };
/** Stands for our own Recently Played among YouTube's shelves, so it can be moved and switched off too. */
const RECENT = { title: RECENT_TITLE, strapline: null, seeAll: null };
type HomeShelf = Shelf | typeof RECENT;

/**
 * The account's listening history, newest first, one row per song
 * (YtMusicRepository.recentlyPlayed): the first 20, signed in only. The same
 * query as Library's Recently Played, so either page warms the other.
 */
function useRecentlyPlayed(): { tracks: Track[]; loading: boolean } {
  const history = useLibrary('recent');
  const first = history.data?.pages[0]?.data.tracks ?? [];
  const seen = new Set<string>();
  return { tracks: first.filter((t) => !seen.has(t.videoId) && seen.add(t.videoId)).slice(0, RECENT_LIMIT), loading: history.isLoading };
}

/** YouTube Music's home feed, as Apple's Home: shelf after shelf, more as you scroll. */
export default function HomePage() {
  const { missing } = useYouTubeReady();
  const home = useHome();
  const { tracks: recent, loading: historyLoading } = useRecentlyPlayed();
  const sentinel = useRef<HTMLDivElement>(null);
  const hasRecent = recent.length > 0;
  const pages = home.data?.pages;
  const items = useMemo<HomeShelf[]>(() => {
    // YouTube's feed can carry its own, older Recently Played; the history wins, as on the phone.
    const feed = (pages ?? [])
      .flatMap((page) => page.data)
      .filter((shelf) => !(hasRecent && shelf.title.trim().toLowerCase() === RECENT_TITLE.toLowerCase()));
    return hasRecent ? [RECENT, ...feed] : feed;
  }, [pages, hasRecent]);
  const { seen, order, disabled, noteShelves } = useHomeShelves();
  useEffect(() => {
    if (items.length) noteShelves(items);
  }, [items, noteShelves]);
  // Placed shelves wait for the ones placed above them (a later page, or the
  // history) rather than drawing early and being pushed down. Not past the third
  // page: one missing from today's feed would hold back all the others to its end.
  const moreComing = (home.hasNextPage && !home.isFetchNextPageError && (pages?.length ?? 0) < 3) || historyLoading;
  const { shelves: list, waiting } = orderShelves(items, matchShelves(items, seen).ids, { order, disabled }, !moreComing);
  const fetchAhead = waiting && pages && home.hasNextPage && !home.isFetchingNextPage && !home.isFetchNextPageError;
  useEffect(() => {
    if (fetchAhead) void home.fetchNextPage();
  }, [fetchAhead, home.fetchNextPage]);

  // Loads the next shelves before the bottom comes into view; after a failed
  // page it waits for Try Again rather than retrying on every scroll.
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !home.hasNextPage || home.isFetchNextPageError) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting && !home.isFetchingNextPage) void home.fetchNextPage();
      },
      { root: document.getElementById('scrollable-page'), rootMargin: '600px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [home.hasNextPage, home.isFetchingNextPage, home.isFetchNextPageError, home.fetchNextPage]);

  if (missing) {
    return (
      <>
        <PageHeader title="Home" />
        <NeedsExtension />
      </>
    );
  }
  // Only a failed first page replaces the feed; a later one is shown under it.
  if (home.isError && !home.data) {
    return (
      <>
        <PageHeader title="Home" />
        <LoadError error={home.error} onRetry={() => void home.refetch()} />
      </>
    );
  }
  if (!home.data) return <HomeSkeleton />;

  return (
    <>
      <PageHeader title="Home" />
      {list.map((item) =>
        item === RECENT ? (
          <TrackShelf key="recent" title={RECENT_TITLE} to="/library/recent" tracks={recent} source={RECENT_SOURCE} />
        ) : (
          // Its place in the feed, so the history arriving ahead of it doesn't remount every shelf.
          <ShelfView key={`${item.title}-${items.indexOf(item) - Number(hasRecent)}`} shelf={item as Shelf} />
        ),
      )}
      <div ref={sentinel} />
      {(home.isFetchingNextPage || waiting) && <ShelfSkeleton kind="square" />}
      {home.isFetchNextPageError && <LoadMoreError onRetry={() => void home.fetchNextPage()} />}
    </>
  );
}
