import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { PageHeader } from '@/components/PageHeader';
import { ShelfView, TrackShelf } from '@/components/music/ShelfView';
import { LoadError, LoadMoreError, NeedsExtension } from '@/components/music/States';
import { useHome, useLibrary, useYouTubeReady } from '@/data/music/queries';
import { useYtAuth } from '@/extension/useYtAuth';
import { HomeSkeleton } from '@/skeletons/PageSkeletons';
import { ShelfSkeleton } from '@/skeletons/ShelfSkeleton';
import { useHomeLayout } from '@/data/homeLayout';
import { arrange, keyForShelf, HomeLayout } from '@/data/homeLayout';
import { homeNaturalSections, RECENT_TITLE, RECENT_LIMIT } from '@/data/homeSections';
import {
  cardText,
  loadTopPicks,
  moodStation,
  topPicksSlot,
  type TopPick,
} from '@/data/topPicks';
import { playTopPick, topPicksDeps } from '@/data/topPicksRuntime';
import { useLocalTaste } from '@/state/localTaste';
import { usePlayer } from '@/state/player';
import { TopPicksShelf } from '@/components/music/TopPicksShelf';
import { HomeLayoutDialog } from '@/components/HomeLayoutDialog';
import { MoodGridPage, MoodTile } from '@/components/music/FindYourMoodShelf';
import { browseHref } from '@/components/music/links';
import { coreMoods, regionHints, type Mood } from '@/lib/moods';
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
  const navigate = useNavigate();
  const home = useHome();
  const recent = useRecentlyPlayed();
  const localTaste = useLocalTaste((s) => s.taste);
  const yt = useYtAuth();
  const listenerName = yt.state === 'ready' ? (yt.auth.active?.name ?? null) : null;
  const hideRecents = usePlayer((s) => s.hideRecents);
  const hideTopPicks = usePlayer((s) => s.hideTopPicks);
  const hideHomeMoods = usePlayer((s) => s.hideHomeMoods);
  const layout = useHomeLayout((s) => s.layout);
  const [topPicks, setTopPicks] = useState<TopPick[] | null>(null);
  const [topPicksLoading, setTopPicksLoading] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [moodsOpen, setMoodsOpen] = useState(false);
  const slotShown = useRef<string | null>(null);
  const sentinel = useRef<HTMLDivElement>(null);

  const shelves = useMemo(() => {
    const feed = home.data?.pages.flatMap((page) => page.data) ?? [];
    // A dedicated Recents row (drawn from history) replaces YouTube's stale one.
    const withoutStaleRecents = feed.filter(
      (s) => recent.length === 0 || hideRecents || s.title.trim().toLowerCase() !== RECENT_TITLE.toLowerCase(),
    );
    return !hideRecents && recent.length > 0
      ? [{ title: RECENT_TITLE, strapline: null, layout: 'tracks' as const, items: [], seeAll: null }, ...withoutStaleRecents]
      : withoutStaleRecents;
  }, [home.data, recent, hideRecents]);

  const natural = useMemo(
    () =>
      homeNaturalSections(shelves, {
        includeTopPicks: !hideTopPicks,
        includeMoods: !hideHomeMoods,
        includeRecents: !hideRecents,
      }),
    [shelves, hideTopPicks, hideHomeMoods, hideRecents],
  );
  const arranged = useMemo(() => arrange(layout, natural), [layout, natural]);

  // Build Top Picks from disk immediately, then refresh when the clock crosses an hour.
  useEffect(() => {
    if (missing || !home.data || hideTopPicks) return;
    let cancelled = false;
    const listener = listenerName ?? 'anonymous';
    const feedShelves = home.data.pages.flatMap((page) => page.data);
    setTopPicksLoading(true);
    loadTopPicks({
      deps: topPicksDeps(feedShelves),
      local: localTaste,
      listener,
      onShow: (picks, slot) => {
        if (cancelled) return;
        setTopPicks(picks);
        slotShown.current = slot;
      },
    })
      .catch(() => {
        if (!cancelled) setTopPicks((prev) => prev ?? []);
      })
      .finally(() => {
        if (!cancelled) setTopPicksLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [home.data, localTaste, listenerName, missing, hideTopPicks]);

  // Coming back to Home after the clock crossed into a new hour builds the next row.
  useEffect(() => {
    if (hideTopPicks || missing || !home.data) return;
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      if (!slotShown.current || slotShown.current === topPicksSlot()) return;
      const listener = listenerName ?? 'anonymous';
      const feedShelves = home.data.pages.flatMap((page) => page.data);
      void loadTopPicks({
        deps: topPicksDeps(feedShelves),
        local: localTaste,
        listener,
        onShow: (picks, slot) => {
          setTopPicks(picks);
          slotShown.current = slot;
        },
      }).catch(() => {});
    };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [home.data, localTaste, listenerName, hideTopPicks, missing]);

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

  const onCustomize = () => setCustomizeOpen(true);
  const onMoodsShowAll = () => setMoodsOpen(true);
  const feedShelves = useMemo(() => home.data?.pages.flatMap((page) => page.data) ?? [], [home.data]);

  const onTopPickPlay = useCallback((pick: TopPick) => {
    if (pick.kind === 'LATEST_RELEASE' && pick.browseId) {
      navigate(browseHref({ browseId: pick.browseId, params: null }));
      return;
    }
    const label = cardText(pick, listenerName).title || 'Top Picks for You';
    void playTopPick(pick, label, feedShelves);
  }, [feedShelves, listenerName, navigate]);

  const onMoodPlay = useCallback((mood: Mood) => {
    const hints = topPicks?.find((p) => p.kind === 'MOOD')?.hints ?? regionHints();
    void playTopPick(moodStation(mood, hints), mood.label, feedShelves);
  }, [feedShelves, topPicks]);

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

  const showMoods = !hideHomeMoods && layout.isVisible(HomeLayout.FIND_YOUR_MOOD);
  const showTopPicks = !hideTopPicks && layout.isVisible(HomeLayout.TOP_PICKS);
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
        if (section.key === HomeLayout.TOP_PICKS) {
          if (!showTopPicks) return null;
          if (topPicksLoading && topPicks === null) {
            return (
              <section key="top-picks-loading" className="pt-9 mx-(--body-gutter) mb-3.5 flex min-h-[22px] items-center type-title-2-emphasized">
                <h2 className="type-title-2-emphasized">Top Picks for You</h2>
              </section>
            );
          }
          return <TopPicksShelf key="top-picks" picks={topPicks ?? []} listenerName={listenerName} onPlay={onTopPickPlay} />;
        }
        if (section.key === HomeLayout.FIND_YOUR_MOOD) {
          if (!showMoods) return null;
          return (
            <section key="find-your-mood" className="pt-9 mx-(--body-gutter) mb-3.5">
              <div className="flex min-h-[22px] items-center type-title-2-emphasized">
                <h2 className="type-title-2-emphasized">Find Your Mood</h2>
                <button type="button" onClick={onMoodsShowAll} className="ml-2 type-callout text-secondary hover:text-primary">
                  Show all
                </button>
              </div>
              <div className="mt-3 flex gap-3 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {coreMoods().map((mood) => (
                  <MoodTile key={mood.id} mood={mood} onPlay={onMoodPlay} />
                ))}
              </div>
            </section>
          );
        }
        if (section.key === HomeLayout.RECENTS) {
          if (!showRecents) return null;
          if (recent.length > 0) {
            return <TrackShelf key="recents" title={RECENT_TITLE} to="/library/recent" tracks={recent} source={RECENT_SOURCE} />;
          }
          const feedRecents = shelfByKey.get(HomeLayout.RECENTS);
          return feedRecents ? <ShelfView key="recents" shelf={feedRecents} /> : null;
        }
        const shelf = shelfByKey.get(section.key);
        if (!shelf) return null;
        return <ShelfView key={section.key} shelf={shelf} />;
      })}
      <div ref={sentinel} />
      {home.isFetchingNextPage && <ShelfSkeleton kind="square" />}
      {home.isFetchNextPageError && <LoadMoreError onRetry={() => void home.fetchNextPage()} />}
      {customizeOpen && (
        <HomeLayoutDialog natural={natural} onClose={() => setCustomizeOpen(false)} />
      )}
      {moodsOpen && <MoodGridPage onClose={() => setMoodsOpen(false)} onPlay={onMoodPlay} />}
    </>
  );
}
