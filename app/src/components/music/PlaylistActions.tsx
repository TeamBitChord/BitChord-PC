import { useQuery } from '@tanstack/react-query';
import { ArrowUpDown, Pencil, Pin, PinOff, Trash2 } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Dialog, DialogButton, dialogField } from '@/components/Dialog';
import { MenuItem, MenuSeparator } from '@/components/Menu';
import { ReorderGrip, ReorderList, reorderRow } from '@/components/ReorderList';
import { isPinned, MAX_PINNED_PLAYLISTS, usePinnedPlaylists } from '@/data/music/pinnedPlaylists';
import { fetchPlaylistEntries, useDeletePlaylist, useRenamePlaylist, useReorderPlaylist, type PlaylistEntry } from '@/data/music/playlistEdit';
import { useLibraryPlaylists } from '@/data/music/queries';
import type { Track } from '@/data/music/types';
import { desktop } from '@/desktop';
import type { QueueSource } from '@/playback/queue/timeline';
import { TrackRow } from './TrackList';

/** Marks a pinned playlist at the end of its sidebar row; its artwork keeps the icon's place. */
export const PinnedIcon = () => <Pin size={17} strokeWidth={1.8} aria-label="Pinned" />;

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Renaming: the name, and nothing sent until Save (MainViewModel.renamePlaylist). */
function RenameDialog({ id, title, onClose }: { id: string; title: string; onClose: () => void }) {
  const [name, setName] = useState(title);
  const rename = useRenamePlaylist(id);
  const trimmed = name.trim();
  const unchanged = !trimmed || trimmed === title;
  return (
    <Dialog
      title="Rename Playlist"
      onClose={onClose}
      onSubmit={() => !unchanged && rename.mutate(trimmed, { onSuccess: onClose })}
      actions={
        <>
          <DialogButton onClick={onClose}>Cancel</DialogButton>
          <DialogButton type="submit" tone="primary" disabled={unchanged || rename.isPending}>
            {rename.isPending ? 'Saving…' : 'Save'}
          </DialogButton>
        </>
      }
    >
      <input
        className={dialogField}
        aria-label="Playlist name"
        value={name}
        maxLength={150}
        autoFocus
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => setName(event.target.value)}
      />
      {rename.isError && (
        <p className="type-callout text-red" role="alert">
          Couldn’t rename it: {errorText(rename.error)}
        </p>
      )}
    </Dialog>
  );
}

/** The phone's alert before a playlist goes: what will go, Cancel, and a red Delete. */
function DeleteDialog({ id, title, onClose }: { id: string; title: string; onClose: () => void }) {
  const remove = useDeletePlaylist(id);
  const navigate = useNavigate();
  return (
    <Dialog
      title="Delete Playlist?"
      role="alertdialog"
      description={`“${title}” will be deleted from your YouTube Music library. This can’t be undone.`}
      onClose={() => !remove.isPending && onClose()}
      actions={
        <>
          {/* Focused, so an Enter still held from the menu doesn't delete for good. */}
          <DialogButton onClick={onClose} disabled={remove.isPending} autoFocus>
            Cancel
          </DialogButton>
          <DialogButton
            tone="destructive"
            disabled={remove.isPending}
            onClick={() => remove.mutate(undefined, { onSuccess: () => navigate('/library/playlists', { replace: true }) })}
          >
            {remove.isPending ? 'Deleting…' : 'Delete'}
          </DialogButton>
        </>
      }
    >
      {remove.isError && (
        <p className="type-callout text-red" role="alert">
          Couldn’t delete it: {errorText(remove.error)}
        </p>
      )}
    </Dialog>
  );
}

/**
 * The phone's playlist actions for the playlist header's ⋯ (BrowseActionsMenu.kt,
 * DetailScreen.kt): Pin for any playlist the sidebar lists; then Reorder, Rename and
 * Delete on the account's own. The dialogs outlive the menu that opens them, so
 * they are handed back to be drawn beside it.
 */
export function usePlaylistActions({ id, title, owned, signedIn, onReorder }: { id: string; title: string; owned: boolean; signedIn: boolean; onReorder: () => void }) {
  // With its playlist: Back to another one's page mustn't carry the question over to it.
  const [dialog, setDialog] = useState<{ kind: 'rename' | 'delete'; id: string } | null>(null);
  const closeDialog = useCallback(() => setDialog(null), []);
  const pins = usePinnedPlaylists((s) => s.ids);
  const pinned = isPinned(pins, id);
  // Only what the sidebar lists can show a pin; any other would use up a slot unseen.
  const listed = useLibraryPlaylists().data ?? [];
  const pinnable = pinned || listed.some((item) => item.id.replace(/^VL/, '') === id.replace(/^VL/, ''));
  const unseen = pins.filter((pin) => !listed.some((item) => isPinned([pin], item.id)));
  const full = !pinned && pins.length - unseen.length >= MAX_PINNED_PLAYLISTS;
  const togglePin = () => {
    const { toggle, unpin } = usePinnedPlaylists.getState();
    // Pins the sidebar can't show (deleted on the phone, another account's) give way once the slots run out.
    if (!pinned && pins.length >= MAX_PINNED_PLAYLISTS) unseen.forEach(unpin);
    toggle(id);
  };
  const menuItems = signedIn
    ? (close: () => void) => (
        <>
          {pinnable && (
            <>
              <MenuSeparator />
              <MenuItem
                icon={pinned ? <PinOff size={17} /> : <Pin size={17} />}
                disabled={full}
                onSelect={() => (close(), togglePin())}
              >
                {pinned ? 'Unpin from sidebar' : full ? `Only ${MAX_PINNED_PLAYLISTS} playlists can be pinned` : 'Pin to sidebar'}
              </MenuItem>
            </>
          )}
          {owned && (
            <>
              <MenuSeparator />
              <MenuItem icon={<ArrowUpDown size={17} />} onSelect={() => (close(), onReorder())}>
                Reorder songs
              </MenuItem>
              <MenuItem icon={<Pencil size={17} />} onSelect={() => (close(), setDialog({ kind: 'rename', id }))}>
                Rename playlist
              </MenuItem>
              <MenuItem icon={<Trash2 size={17} className="text-destructive" />} destructive onSelect={() => (close(), setDialog({ kind: 'delete', id }))}>
                Delete playlist
              </MenuItem>
            </>
          )}
        </>
      )
    : undefined;
  const dialogs = (
    <>
      {dialog?.id === id && dialog.kind === 'rename' && <RenameDialog id={id} title={title} onClose={closeDialog} />}
      {dialog?.id === id && dialog.kind === 'delete' && <DeleteDialog id={id} title={title} onClose={closeDialog} />}
    </>
  );
  return { menuItems, dialogs };
}

/** One song being rearranged: its row in the track list as it was, with a grip where the time was. */
const SongRow = memo(function SongRow({ track, place, source, disabled }: { track: Track; place: string; source: QueueSource; disabled: boolean }) {
  return (
    <li className={`${reorderRow} scroll-mt-28 scroll-mb-32 rounded-[12px] hover:bg-tracklist-hover ${disabled ? '' : 'cursor-grab'}`}>
      {/* The row only shows: nothing in it plays, opens or is selected. Its time gives way to the grip. */}
      <div inert className="[&_[data-variant]>:last-child]:invisible">
        <TrackRow track={track} variant="playlist" position={0} fallbackArtwork={null} source={source} onPlayRow={() => {}} />
      </div>
      <span className="absolute inset-y-0 end-2.5 grid animate-fade place-items-center">
        {/* All a screen reader has of the row. */}
        <ReorderGrip name={`${track.title}, ${track.artists.map((a) => a.name).join(', ')}, ${place}`} disabled={disabled} />
      </span>
    </li>
  );
});

const hasWindowControls = Boolean(desktop?.windowControls && desktop.platform !== 'darwin');

/**
 * Rearranging the account's playlist (ReorderPlaylistPage), in place: the
 * page's own rows stay where they are, and can be moved once every entry has
 * been fetched as YouTube has it now. Nothing is sent until Save. Held here and
 * saved as one edit, because arranging a list takes many moves and each would
 * otherwise be a request.
 */
export function ReorderSongs({ id, tracks, source, onClose }: { id: string; tracks: Track[]; source: QueueSource; onClose: () => void }) {
  const entries = useQuery({
    queryKey: ['music', 'playlist-entries', id],
    queryFn: () => fetchPlaylistEntries(id),
    staleTime: 0,
    gcTime: 0,
    // Nor when the network returns: the list being rearranged must stay the one it started from.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const reorder = useReorderPlaylist(id);
  const [moved, setMoved] = useState<PlaylistEntry[] | null>(null);
  const section = useRef<HTMLElement>(null);
  const original = entries.data ?? [];
  const order = moved ?? original;
  const changed = moved !== null && moved.some((entry, i) => entry.setVideoId !== original[i]?.setVideoId);
  const locked = !entries.data || reorder.isPending;

  // Each entry's row as the page draws it; its own few details for one the page hasn't loaded.
  const rows = useMemo(() => {
    const onPage = new Map(tracks.map((track) => [track.videoId, track]));
    const own = ({ videoId, title, byline, thumbnail }: PlaylistEntry): Track => ({
      videoId,
      title,
      artists: [{ id: null, name: byline }],
      album: null,
      durationSec: null,
      explicit: false,
      thumbnail,
      index: null,
      plays: null,
    });
    return new Map(entries.data?.map((entry) => [entry.setVideoId, onPage.get(entry.videoId) ?? own(entry)]));
  }, [entries.data, tracks]);
  // Keyed alike before and after the entries arrive, so no row is redrawn.
  const shown: [string, Track][] = entries.data
    ? order.map((entry) => [entry.setVideoId, rows.get(entry.setVideoId)!])
    : tracks.map((track, i) => [track.removal?.setVideoId ?? `row-${i}`, track]);

  // The ⋯ that opened this is out of reach now; from here Escape is heard.
  useEffect(() => section.current?.focus({ preventScroll: true }), []);

  const problem = reorder.isError ? `Couldn’t save the new order: ${errorText(reorder.error)}` : entries.isError ? `Couldn’t load the songs: ${errorText(entries.error)}` : null;
  return (
    <section
      ref={section}
      tabIndex={-1}
      className="mx-(--body-gutter) type-callout text-secondary outline-none"
      aria-label="Reorder songs"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || reorder.isPending) return;
        event.preventDefault(); // Or the same press closes an open Lyrics panel too.
        onClose();
      }}
    >
      {/* As tall as the column titles it stands in for, less the space above them: the rows don't move. */}
      <div
        className={`sticky z-[calc(var(--z-default)+5)] -mt-5 flex h-[52px] animate-fade items-center gap-2 rounded-[18px] bg-thick-material ps-4 pe-2.5 shadow-[0_0_0_0.5px_var(--systemQuaternary),0_6px_20px_rgb(0_0_0/0.16)] [backdrop-filter:saturate(180%)_blur(20px)] max-md:-mt-6 ${hasWindowControls ? 'top-[52px]' : 'top-3'}`}
      >
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="truncate type-body-emphasized text-primary">Reorder Songs</h2>
          {problem ? (
            <p className="truncate text-red" role="alert" title={problem}>
              {problem}
            </p>
          ) : (
            <p className="truncate">{entries.isPending ? 'Loading songs…' : 'Drag a song to where you want it'}</p>
          )}
        </div>
        <DialogButton onClick={onClose} disabled={reorder.isPending}>
          Cancel
        </DialogButton>
        {entries.isError ? (
          <DialogButton tone="primary" onClick={() => void entries.refetch()} disabled={entries.isFetching}>
            Try Again
          </DialogButton>
        ) : (
          <DialogButton
            tone="primary"
            disabled={!changed || reorder.isPending}
            onClick={() => reorder.mutate({ original, reordered: order }, { onSuccess: onClose })}
          >
            {reorder.isPending ? 'Saving…' : 'Save'}
          </DialogButton>
        )}
      </div>
      <ReorderList
        ids={shown.map(([key]) => key)}
        names={shown.map(([, track]) => track.title)}
        label="Songs"
        disabled={locked}
        onMove={(from, to) => {
          const next = [...order];
          next.splice(to, 0, ...next.splice(from, 1));
          setMoved(next);
        }}
      >
        {shown.map(([key, track], i) => (
          <SongRow key={key} track={track} place={`position ${i + 1} of ${shown.length}`} source={source} disabled={locked} />
        ))}
      </ReorderList>
    </section>
  );
}
