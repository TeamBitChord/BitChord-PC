import { MoreHorizontal } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { Menu, MenuHeader, MenuItem, MenuSeparator } from '@/components/Menu';
import { DownloadProgressRing, PlayLastIcon, PlayNextIcon, ShareIcon } from '@/components/icons/MenuIcons';
import { CollectionDownloadRow } from '@/components/music/CollectionDownloadRow';
import { detailButton } from '@/components/music/DetailHeader';
import { prepareTracks, type ListContext } from '@/components/music/play';
import type { Track } from '@/data/music/types';
import { cancelCollectionDownload, collectionDownloadProgress, useDownloads } from '@/playback/download';
import { usePlayer } from '@/state/player';
import { copyText, toast } from '@/state/toast';

export interface PlaylistActionsProps {
  collectionId: string;
  collectionTitle: string;
  tracks: Track[];
  context: ListContext;
  tracksComplete?: boolean;
  canDownload?: boolean;
  disabledDescription?: string;
  onLoadTracks?: () => Promise<Track[]>;
}

function playlistShareUrl(id: string): string {
  if (id.startsWith('spotify:')) return `https://open.spotify.com/playlist/${id.slice('spotify:'.length)}`;
  return `https://music.youtube.com/playlist?list=${encodeURIComponent(id)}`;
}

/** Playlist overflow actions and batch download progress, aligned with AlbumActions. */
export function PlaylistActions({
  collectionId,
  collectionTitle,
  tracks,
  context,
  tracksComplete = true,
  canDownload = true,
  disabledDescription,
  onLoadTracks,
}: PlaylistActionsProps) {
  const [moreAnchor, setMoreAnchor] = useState<HTMLElement | null>(null);
  const closeMore = useCallback(() => setMoreAnchor(null), []);
  const batch = useDownloads((s) => s.collections[collectionId]);
  const active = useDownloads((s) => s.active);
  const playableTracks = useMemo(
    () => prepareTracks(tracks.filter((track) => !track.unavailable), context),
    [
      tracks,
      context.source.id,
      context.source.title,
      context.source.type,
      context.fallbackArtwork,
      context.fallbackArtists,
    ],
  );
  const fraction = collectionDownloadProgress(batch, active);
  const pct = Math.round(fraction * 100);

  const { playNext, addToQueue } = usePlayer.getState();

  return (
    <>
      {batch && (
        <button
          type="button"
          className={`${detailButton.circle} animate-fade`}
          aria-label={`Cancel download for ${collectionTitle}`}
          title={pct > 0 ? `Cancel download (${pct}%)` : 'Cancel download'}
          onClick={(event) => {
            event.stopPropagation();
            cancelCollectionDownload(collectionId);
          }}
        >
          <DownloadProgressRing fraction={fraction} size={20} stopSquare />
        </button>
      )}
      <button
        type="button"
        className={detailButton.circle}
        aria-label={`More options for ${collectionTitle}`}
        aria-haspopup="menu"
        aria-expanded={moreAnchor !== null}
        data-open={moreAnchor !== null || undefined}
        title="More"
        onClick={(event) => {
          event.stopPropagation();
          setMoreAnchor(moreAnchor ? null : event.currentTarget);
        }}
      >
        <MoreHorizontal size={18} strokeWidth={2} />
      </button>
      {moreAnchor && (
        <Menu
          anchor={moreAnchor}
          placement="below-start"
          onClose={closeMore}
          label={collectionTitle}
          panelClassName="w-[240px]"
        >
          <MenuHeader>{collectionTitle}</MenuHeader>
          <MenuItem
            icon={<PlayNextIcon size={17} />}
            disabled={playableTracks.length === 0}
            onSelect={() => {
              closeMore();
              playNext(playableTracks, context.source);
              toast('Playing next');
            }}
          >
            Play next
          </MenuItem>
          <MenuItem
            icon={<PlayLastIcon size={17} />}
            disabled={playableTracks.length === 0}
            onSelect={() => {
              closeMore();
              addToQueue(playableTracks, context.source);
              toast('Added to queue');
            }}
          >
            Add to queue
          </MenuItem>
          <MenuSeparator />
          <CollectionDownloadRow
            collectionId={collectionId}
            collectionType="playlist"
            collectionTitle={collectionTitle}
            tracks={playableTracks}
            tracksComplete={tracksComplete}
            canDownload={canDownload}
            disabledDescription={disabledDescription}
            onLoadTracks={
              onLoadTracks
                ? async () => prepareTracks((await onLoadTracks()).filter((track) => !track.unavailable), context)
                : undefined
            }
            onClose={closeMore}
          />
          <MenuSeparator />
          <MenuItem
            icon={<ShareIcon size={17} />}
            onSelect={() => {
              closeMore();
              void copyText(playlistShareUrl(context.source.id ?? ''), 'Link copied');
            }}
          >
            Share
          </MenuItem>
        </Menu>
      )}
    </>
  );
}
