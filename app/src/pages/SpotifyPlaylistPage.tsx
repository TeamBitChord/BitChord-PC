import { tr } from '@/i18n';
import { useMutation } from '@tanstack/react-query';
import { ListPlus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { AlbumActions, spotifyPlaylistShareUrl, useTrackListControls } from '@/components/music/AlbumActions';
import { DetailHeader, detailButton } from '@/components/music/DetailHeader';
import { playList, shuffleList } from '@/components/music/play';
import { EmptyState, LoadError, NeedsExtension } from '@/components/music/States';
import { TrackList } from '@/components/music/TrackList';
import { createPlaylist } from '@/data/music/api';
import { useSignedIn } from '@/data/music/queries';
import type { HeaderInfo } from '@/data/music/types';
import { useSpotifyPlaylistInfo, useSpotifyRows } from '@/data/spotify/queries';
import { useExtension } from '@/extension/useExtension';
import { useSpotifySignedIn } from '@/extension/useSpotifyAuth';
import { useArtworkColor } from '@/lib/artworkColor';
import { usePageTint } from '@/lib/usePageTint';
import { PlaylistSkeleton } from '@/skeletons/PageSkeletons';
import { detailFooter } from './pageStyles';

/**
 * A Spotify playlist as an ordinary playlist page (MainViewModel.openSpotifyPage):
 * Spotify's rows go up at once, each swapped for its YouTube Music song as the
 * match arrives. Import keeps the result as a YouTube Music playlist
 * (SpotifyImportAlert), with the songs that found nothing left out and named.
 */
export default function SpotifyPlaylistPage() {
  const id = decodeURIComponent(useParams().id ?? '');
  const extension = useExtension();
  const signedIn = useSpotifySignedIn();
  const info = useSpotifyPlaylistInfo(id);
  const rows = useSpotifyRows(id);
  usePageTint(useArtworkColor(info.data?.imageUrl));
  const controls = useTrackListControls(rows.rows);

  if (extension.state === 'missing') return <NeedsExtension what={tr("your Spotify playlists")} />;
  if (!signedIn) return <EmptyState title={tr("Sign in to Spotify")} detail={tr("Open Spotify in the sidebar to connect your account.")} />;
  if (rows.status === 'error' && !rows.rows.length) return <LoadError error={rows.error} onRetry={rows.retry} />;
  if (!info.data || (rows.status === 'loading' && !rows.rows.length)) return <PlaylistSkeleton />;

  const playable = controls.playableTracks;
  const missing = rows.rows.filter((t) => t.unavailable === 'missing');
  const total = Math.max(rows.total, info.data.total);
  const meta = [
    `${total} ${total === 1 ? tr('song') : tr('songs')}`,
    rows.matching > 0 ? tr("finding on YouTube Music, {0} of {1}", rows.rows.length - rows.matching, rows.rows.length) : null,
    rows.matching === 0 && missing.length > 0 ? tr("{0} not on YouTube Music", missing.length) : null,
  ]
    .filter(Boolean)
    .join(' • ');
  const headerInfo: HeaderInfo = {
    title: info.data.name,
    subtitle: tr("Spotify Playlist"),
    meta,
    description: null,
    thumbnail: info.data.imageUrl,
    artists: info.data.owner ? [{ name: info.data.owner, id: null }] : [],
    explicit: false,
    library: null,
  };
  const context = { source: { title: info.data.name, type: 'playlist' as const, id: `spotify:${id}` } };

  return (
    <>
      <DetailHeader
        info={headerInfo}
        source={context.source}
        canPlay={playable.length > 0}
        onPlay={() => playList(playable, 0, context)}
        onShuffle={() => shuffleList(playable, context)}
        extra={<ImportButton title={info.data.name} videoIds={playable.map((t) => t.videoId)} ready={rows.matching === 0} />}
        rightActions={
          <AlbumActions
            albumId={`spotify:${id}`}
            albumTitle={info.data.name}
            tracks={controls.sortedTracks}
            context={context}
            sort={controls.sortOrder}
            onChangeSort={controls.setSortOrder}
            searchOpen={controls.searchOpen}
            searchQuery={controls.searchQuery}
            matchCount={controls.visibleTracks.length}
            totalCount={controls.sortedTracks.length}
            onOpenSearch={controls.openSearch}
            onSearchChange={controls.setSearchQuery}
            onCloseSearch={controls.closeSearch}
            kind="playlist"
            shareUrl={spotifyPlaylistShareUrl(id)}
          />
        }
      />
      {controls.visibleTracks.length > 0 || !controls.normalizedQuery ? (
        <TrackList
          tracks={controls.visibleTracks}
          variant="playlist"
          source={context.source}
          onPlayTrack={
            controls.normalizedQuery
              ? (track) => {
                  const index = playable.findIndex((candidate) => candidate.videoId === track.videoId);
                  playList(playable, Math.max(0, index), context);
                }
              : undefined
          }
        />
      ) : (
        <div className="mx-(--body-gutter) py-10 text-center type-body text-secondary">
         {tr("No songs matching “")}{controls.searchQuery.trim()}”
        </div>
      )}
      <footer className={detailFooter}>
        <p>{tr("From Spotify. Songs are matched to YouTube Music by title, artist and length.")}</p>
      </footer>
    </>
  );
}

/** Keeps the matched songs as a private YouTube Music playlist; asks once before writing to the account. */
function ImportButton({ title, videoIds, ready }: { title: string; videoIds: string[]; ready: boolean }) {
  const ytSignedIn = useSignedIn();
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const create = useMutation({
    mutationFn: () => createPlaylist(title, videoIds, tr("Imported from Spotify with BitChord")),
    onSuccess: (playlistId) => navigate(`/playlist/${encodeURIComponent(`VL${playlistId}`)}`),
  });
  if (!ytSignedIn) return null;
  const label = !ready
    ? tr("Import to YouTube Music (matching…)")
    : create.isPending
      ? tr("Importing…")
      : create.isError
        ? tr("Import failed. Try again")
        : confirming
          ? tr("Make a private playlist of {0} songs?", videoIds.length)
          : tr("Import to YouTube Music");
  return (
    <button
      className={confirming ? detailButton.pill : detailButton.circle}
      aria-label={label}
      title={label}
      disabled={!ready || !videoIds.length || create.isPending}
      onClick={() => (confirming ? (setConfirming(false), create.mutate()) : setConfirming(true))}
      onBlur={() => setConfirming(false)}
    >
      <ListPlus size={18} strokeWidth={2.2} />
      {confirming && <span>{tr("Make Playlist")}</span>}
    </button>
  );
}
