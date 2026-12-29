import { useEffect, useMemo, useRef } from 'react';
import { PageHeader } from '@/components/PageHeader';
import { ShelfView, TrackShelf } from '@/components/music/ShelfView';
import { LoadError, LoadMoreError, NeedsExtension } from '@/components/music/States';
import { useHome, useLibrary, useYouTubeReady } from '@/data/music/queries';
import { HomeSkeleton } from '@/skeletons/PageSkeletons';
import { ShelfSkeleton } from '@/skeletons/ShelfSkeleton';
import { useHomeLayout } from '@/data/homeLayout';
import { arrange, keyForShelf, HomeLayout } from '@/data/homeLayout';
import { homeNaturalSections, RECENT_TITLE, RECENT_LIMIT } from '@/data/homeSections';
import { usePlayer } from '@/state/player';
import type { Shelf, Track } from '@/data/music/types';

const RECENT_SOURCE = { title: RECENT_TITLE, type: 'home' as const };

/** The account's listening history, newest first, one row per song. */
function useRecentlyPlayed(): Track[] {
  const history = useLibrary('recent');
  const first = history.data?.pages[0]?.data.tracks ?? [];
  const seen = new Set<string>();
  return first.filter((t) => !seen.has(t.videoId) && seen.add(t.videoId)).slice(0, RECENT_LIMIT);
}

/** YouTube Music's home feed, as Apple's Home: shelf after shelf, more as you scroll. */
export default function HomePage() {
  const { missing } = useYouTubeReady();
  const home = useHome();
  const recent = useRecentlyPlayed();
  const hideRecents = usePlayer((s) => s.hideRecents);
  const layout = useHomeLayout((s) => s.layout);
  const sentinel = useRef<HTMLDivElement>(null);

  const feedShelves = useMemo(() => home.data?.pages.flatMap((page) => page.data) ?? [], [home.data]);

  const shelves = useMemo(() => {
    // A dedicated Recents row (drawn from history) replaces YouTube's stale one.
    const withoutStaleRecents = feedShelves.filter(
      (s) => recent.length === 0 || hideRecents || s.title.trim().toLowerCase() !== RECENT_TITLE.toLowerCase(),
    );
    return !hideRecents && recent.length > 0
      ? [{ title: RECENT_TITLE }, ...withoutStaleRecents]
      : withoutStaleRecents;
  }, [feedShelves, recent, hideRecents]);

  const natural = useMemo(
    () => homeNaturalSections(shelves, { includeRecents: !hideRecents }),
    [shelves, hideRecents],
  );
  const arranged = useMemo(() => arrange(layout, natural), [layout, natural]);

  // Loads the next shelves before the bottom comes into view.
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
  if (home.isError && !home.data) {
    return (
      <>
        <PageHeader title="Home" />
        <LoadError error={home.error} onRetry={() => void home.refetch()} />
      </>
    );
  }
  if (!home.data) return <HomeSkeleton />;

  const showRecents = !hideRecents && layout.isVisible(HomeLayout.RECENTS);
  const shelfByKey = new Map<string, Shelf>(
    feedShelves
      .filter((s) => !(!hideRecents && recent.length > 0 && s.title.trim().toLowerCase() === RECENT_TITLE.toLowerCase()))
      .map((s) => [keyForShelf(s.title, RECENT_TITLE), s]),
  );

  return (
    <>
      <PageHeader title="Home" />
      {arranged.map((section) => {
        if (section.key === HomeLayout.RECENTS) {
          if (!showRecents) return null;
          if (recent.length > 0) {
            return <TrackShelf key="recents" title={RECENT_TITLE} to="/library/recent" tracks={recent} source={RECENT_SOURCE} />;
          }
          const feedRecents = shelfByKey.get(HomeLayout.RECENTS);
          return feedRecents ? <ShelfView key="recents" shelf={feedRecents} /> : null;
        }
        const shelf = shelfByKey.get(section.key);
        return shelf ? <ShelfView key={section.key} shelf={shelf} /> : null;
      })}
      <div ref={sentinel} />
      {home.isFetchingNextPage && <ShelfSkeleton kind="square" />}
      {home.isFetchNextPageError && <LoadMoreError onRetry={() => void home.fetchNextPage()} />}
    </>
  );
}
