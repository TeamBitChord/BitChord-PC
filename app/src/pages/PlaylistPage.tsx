import { useCallback, useEffect, useRef, useState } from 'react';
import { usePlayer } from '@/state/player';
import { PillLoader } from '@/components/PillLoader';
import { collectPlaylist } from '@/data/music/collectPlaylist';
import { useParams } from 'react-router';
import { DetailHeader } from '@/components/music/DetailHeader';
import { playList, shuffleList } from '@/components/music/play';
import { LoadError, LoadMoreError, NeedsExtension } from '@/components/music/States';
import { TrackList } from '@/components/music/TrackList';
import { usePlaylist, useYouTubeReady } from '@/data/music/queries';
import { useArtworkColor } from '@/lib/artworkColor';
import { usePageTint } from '@/lib/usePageTint';
import { PlaylistSkeleton } from '@/skeletons/PageSkeletons';
import { detailFooter } from './pageStyles';

/** A playlist (report §14): header, then the artwork track list, loading on as you scroll. */
export default function PlaylistPage() {
  const id = decodeURIComponent(useParams().id ?? '');
  const { missing } = useYouTubeReady();
  const playlist = usePlaylist(id);
  const header = playlist.data?.pages[0]?.header ?? null;
  usePageTint(useArtworkColor(header?.thumbnail));

  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = playlist;
  const pending = useRef<AbortController | null>(null);
  const [shuffling, setShuffling] = useState(false);
  const [shuffleFailed, setShuffleFailed] = useState(false);
  useEffect(() => {
    setShuffleFailed(false);
    setShuffling(false);
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, [id]);

  const onNearEnd = useCallback(() => {
    if (!pending.current && hasNextPage && !isFetchingNextPage && !isFetchNextPageError) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);

  if (missing) return <NeedsExtension />;
  if (playlist.isError && !playlist.data) return <LoadError error={playlist.error} onRetry={() => void playlist.refetch()} />;
  if (!playlist.data || !header) return <PlaylistSkeleton />;

  const tracks = playlist.data.pages.flatMap((page) => page.tracks);
  const context = { source: { title: header.title, type: 'playlist' as const, id } };
  async function shuffleAll() {
    if (pending.current || !playlist.data) return;
    const job = new AbortController();
    pending.current = job;
    const initial = usePlayer.getState();
    const currentEntry = initial.queue[initial.index]?.entryId;
    setShuffleFailed(false);
    setShuffling(true);
    try {
      const all = await collectPlaylist(playlist.data.pages, async () => {
        const result = await fetchNextPage({ cancelRefetch: false, throwOnError: true });
        return result.data?.pages;
      }, job.signal);
      const player = usePlayer.getState();
      if (!job.signal.aborted && currentEntry === player.queue[player.index]?.entryId) shuffleList(all, context);
    } catch {
      if (!job.signal.aborted) setShuffleFailed(true);
    } finally {
      if (pending.current === job) {
        pending.current = null;
        setShuffling(false);
      }
    }
  }

  return (
    <>
      <DetailHeader
        info={header}
        source={context.source}
        canPlay={!shuffling && tracks.length > 0}
        onPlay={() => playList(tracks, 0, context)}
        extra={shuffling ? <PillLoader /> : shuffleFailed ? <LoadMoreError onRetry={shuffleAll} /> : null}
        onShuffle={shuffleAll}
      />
      <TrackList tracks={tracks} variant="playlist" onNearEnd={onNearEnd} source={context.source} />
      {isFetchingNextPage && <div className="flex justify-center py-5 type-callout text-secondary">Loading more songs…</div>}
      {playlist.isFetchNextPageError && <LoadMoreError onRetry={() => void fetchNextPage()} />}
      <footer className={detailFooter}>
        <p>{header.meta}</p>
      </footer>
    </>
  );
}
