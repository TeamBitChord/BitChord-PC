import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { PageHeader } from '@/components/PageHeader';
import { ShelfView, Shelves, TrackShelf } from '@/components/music/ShelfView';
import { LoadError, LoadMoreError, NeedsExtension } from '@/components/music/States';
import { useHome, useLibrary, useYouTubeReady } from '@/data/music/queries';
import { fetchArtist } from '@/data/music/api';
import type { Track } from '@/data/music/types';
import { HomeSkeleton } from '@/skeletons/PageSkeletons';
import { ShelfSkeleton } from '@/skeletons/ShelfSkeleton';
import { useHomeLayout } from '@/data/homeLayout';
import type { HomeSectionPref } from '@/data/homeLayout';
import { arrange, keyForShelf, HomeLayout } from '@/data/homeLayout';
import { buildTopPicks, type TopPick, type TopPicksDeps } from '@/data/topPicks';
import { useLocalTaste } from '@/state/localTaste';
import { TopPicksShelf } from '@/components/music/TopPicksShelf';
import { HomeLayoutDialog } from '@/components/HomeLayoutDialog';
import { MoodGridPage, MoodTile } from '@/components/music/FindYourMoodShelf';
import { usePlayer } from '@/state/player';
import { playList } from '@/components/music/play';
import { browseHref } from '@/components/music/links';
import { startTasteReporting } from '@/state/localTaste';
import type { Mood } from '@/lib/moods';
import { coreMoods } from '@/lib/moods';

const RECENT_TITLE = 'Recently Played';
const RECENT_LIMIT = 20;
const RECENT_SOURCE = { title: RECENT_TITLE, type: 'home' as const };

/** The account's listening history, newest first, one row per song. */
function useRecentlyPlayed(): Track[] {
  const history = useLibrary('recent');
  const first = history.data?.pages[0]?.data.tracks ?? [];
  const seen = new Set<string>();
  return first.filter((t) => !seen.has(t.videoId) && seen.add(t.videoId)).slice(0, RECENT_LIMIT);
}

function historyRows(tracks: Track[]): { videoId: string; title: string; artist: string; artists: { name: string; id: string | null }[] }[] {
  return tracks.map((t) => ({
    videoId: t.videoId,
    title: t.title,
    artist: t.artists.map((a) => a.name).join(', '),
    artists: t.artists,
  }));
}

/** Home's natural section order: Top Picks, feed shelves with Find Your Mood after the first, then Recents handled separately. */
function naturalSections(
  shelves: { title: string; items: { title: string; browseId?: string | null }[] }[],
  hasTopPicks: boolean,
): HomeSectionPref[] {
  const sections: HomeSectionPref[] = [];
  if (hasTopPicks) sections.push({ key: HomeLayout.TOP_PICKS, title: 'Top Picks for You', visible: true });
  shelves.forEach((shelf, index) => {
    sections.push({ key: keyForShelf(shelf.title), title: shelf.title, visible: true });
    if (index === 0) sections.push({ key: HomeLayout.FIND_YOUR_MOOD, title: 'Find Your Mood', visible: true });
  });
  if (shelves.length === 0) sections.push({ key: HomeLayout.FIND_YOUR_MOOD, title: 'Find Your Mood', visible: true });
  return sections;
}

/** YouTube Music's home feed, as Apple's Home: shelf after shelf, more as you scroll. */
export default function HomePage() {
  const { missing } = useYouTubeReady();
  const navigate = useNavigate();
  const home = useHome();
  const recent = useRecentlyPlayed();
  const localTaste = useLocalTaste((s) => s.taste);
  const layoutStore = useHomeLayout();
  const layout = layoutStore.layout;
  const setLayout = layoutStore.setLayout;
  const [topPicks, setTopPicks] = useState<TopPick[] | null>(null);
  const [topPicksLoading, setTopPicksLoading] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [moodsOpen, setMoodsOpen] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);

  // Record plays for local taste.
  useEffect(() => {
    const off = startTasteReporting();
    return off;
  }, []);

  // Build Top Picks whenever the feed, history and local taste are ready.
  useEffect(() => {
    if (missing || !home.data) return;
    if (!layout.isVisible(HomeLayout.TOP_PICKS) && !layout.isDefault) return;
    const shelves = home.data.pages.flatMap((page) => page.data);
    const deps: TopPicksDeps = {
      history: () => Promise.resolve(historyRows(recent)),
      homeShelves: () =>
        Promise.resolve(
          shelves.map((s) => ({ title: s.title, items: s.items.map((i) => ({ title: i.title, browseId: i.id })) })),
        ),
      artistPage: async (browseId) => {
        try {
          const page = await fetchArtist(browseId);
          return {
            name: page.name,
            heroImage: page.heroImage,
            topSongs: page.topSongs,
            shelves: page.shelves.map((s) => ({ title: s.title, items: s.items.map((i) => ({ title: i.title, browseId: i.id })) })),
          };
        } catch {
          return null;
        }
      },
    };
    setTopPicksLoading(true);
    buildTopPicks(deps, localTaste, new Date(), {}, [], Math.random, null)
      .then((built) => {
        setTopPicks(built.picks);
        setTopPicksLoading(false);
      })
      .catch(() => {
        setTopPicks([]);
        setTopPicksLoading(false);
      });
  }, [home.data, recent, localTaste, missing, layout.isDefault, layout.isVisible(HomeLayout.TOP_PICKS)]);

  const shelves = useMemo(() => {
    if (!home.data) return [];
    return home.data.pages
      .flatMap((page) => page.data)
      .filter((shelf) => !(recent.length > 0 && shelf.title.trim().toLowerCase() === RECENT_TITLE.toLowerCase()));
  }, [home.data, recent]);

  const hasTopPicks = topPicks != null && topPicks.length > 0;
  const natural = naturalSections(shelves, hasTopPicks);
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

  const onCustomize = () => setCustomizeOpen(true);
  const onMoodsShowAll = () => setMoodsOpen(true);

  const onTopPickPlay = useCallback((pick: TopPick) => {
    if (pick.kind === 'MOOD' && pick.mood) {
      navigate(browseHref({ browseId: 'FEmusic_moods_and_genres_category', params: pick.mood.params }));
      return;
    }
    if (pick.watch) {
      navigate(browseHref({ browseId: pick.watch.playlistId, params: pick.watch.params ?? null }));
      return;
    }
    if (pick.browseId) {
      navigate(browseHref({ browseId: pick.browseId, params: null }));
    }
  }, [navigate]);

  const onTopPickOpen = useCallback((pick: TopPick) => {
    if (pick.browseId) {
      navigate(browseHref({ browseId: pick.browseId, params: null }));
    }
  }, [navigate]);

  const onMoodPlay = useCallback((mood: Mood) => {
    navigate(browseHref({ browseId: 'FEmusic_moods_and_genres_category', params: mood.params }));
  }, [navigate]);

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

  const showTopPicks = layout.isVisible(HomeLayout.TOP_PICKS);
  const showMoods = layout.isVisible(HomeLayout.FIND_YOUR_MOOD);

  return (
    <>
      <PageHeader
        title="Home"
        actions={
          <button type="button" onClick={onCustomize} className="text-key hover:underline">
            Customize Home
          </button>
        }
      />
      {recent.length > 0 && <TrackShelf title={RECENT_TITLE} to="/library/recent" tracks={recent} source={RECENT_SOURCE} />}
      {arranged.map((section) => {
        if (section.key === HomeLayout.TOP_PICKS) {
          if (!showTopPicks) return null;
          if (topPicksLoading) {
            return (
              <section key="top-picks-loading" className="pt-9 mx-(--body-gutter) mb-3.5 flex min-h-[22px] items-center type-title-2-emphasized">
                <h2 className="type-title-2-emphasized">Top Picks for You</h2>
              </section>
            );
          }
          return <TopPicksShelf key="top-picks" picks={topPicks ?? []} onPlay={onTopPickPlay} onOpen={onTopPickOpen} />;
        }
        if (section.key === HomeLayout.FIND_YOUR_MOOD) {
          if (!showMoods) return null;
          return (
            <section key="find-your-mood" className="pt-9 mx-(--body-gutter) mb-3.5 flex min-h-[22px] items-center type-title-2-emphasized">
              <h2 className="type-title-2-emphasized">Find Your Mood</h2>
              <button type="button" onClick={onMoodsShowAll} className="ml-2 type-callout text-secondary hover:text-primary">
                Show all
              </button>
              {coreMoods().map((mood) => (
                <MoodTile key={mood.id} mood={mood} onPlay={onMoodPlay} />
              ))}
            </section>
          );
        }
        // A feed shelf.
        const shelf = shelves.find((s) => keyForShelf(s.title) === section.key);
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
