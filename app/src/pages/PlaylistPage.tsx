import { useCallback, useRef } from 'react';
import { useParams } from 'react-router';
import { DetailHeader } from '@/components/music/DetailHeader';
import { PlaylistActions } from '@/components/music/PlaylistActions';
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
  const loadingAllRef = useRef(false);
  const header = playlist.data?.pages[0]?.header ?? null;
  usePageTint(useArtworkColor(header?.thumbnail));

  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = playlist;
  const onNearEnd = useCallback(() => {
    if (!loadingAllRef.current && hasNextPage && !isFetchingNextPage && !isFetchNextPageError) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);

  const loadAllTracks = useCallback(async () => {
    loadingAllRef.current = true;
    try {
      let data = playlist.data;
      let more = playlist.hasNextPage;
      while (more) {
        const result = await playlist.fetchNextPage();
        if (result.isFetchNextPageError) throw result.error ?? new Error('Couldn’t load the next playlist page');
        if (!result.data) throw new Error('Couldn’t load the next playlist page');
        data = result.data;
        more = result.hasNextPage;
      }
      return data?.pages.flatMap((page) => page.tracks) ?? [];
    } finally {
      loadingAllRef.current = false;
    }
  }, [playlist.data, playlist.fetchNextPage, playlist.hasNextPage]);

  if (missing) return <NeedsExtension />;
  if (playlist.isError && !playlist.data) return <LoadError error={playlist.error} onRetry={() => void playlist.refetch()} />;
  if (!playlist.data || !header) return <PlaylistSkeleton />;

  const tracks = playlist.data.pages.flatMap((page) => page.tracks);
  const context = { source: { title: header.title, type: 'playlist' as const, id } };
  const downloadCollectionId = `playlist:${id}`;
  return (
    <>
      <DetailHeader
        info={header}
        source={context.source}
        canPlay={tracks.length > 0}
        onPlay={() => playList(tracks, 0, context)}
        onShuffle={() => shuffleList(tracks, context)}
        rightActions={
          <PlaylistActions
            collectionId={downloadCollectionId}
            collectionTitle={header.title}
            tracks={tracks}
            context={context}
            tracksComplete={!hasNextPage}
            onLoadTracks={loadAllTracks}
          />
        }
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
