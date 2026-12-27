import { useQuery } from '@tanstack/react-query';
import { ArrowUpDown, GripVertical, Pencil, Pin, PinOff, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Dialog, DialogButton, dialogField } from '@/components/Dialog';
import { MenuItem, MenuSeparator } from '@/components/Menu';
import { isPinned, MAX_PINNED_PLAYLISTS, usePinnedPlaylists } from '@/data/music/pinnedPlaylists';
import { fetchPlaylistEntries, useDeletePlaylist, useRenamePlaylist, useReorderPlaylist, type PlaylistEntry } from '@/data/music/playlistEdit';
import { useLibraryPlaylists } from '@/data/music/queries';
import { Artwork } from './Artwork';
import { detailButton } from './DetailHeader';
import { LoadError } from './States';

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

const reorderRow =
  'group/entry grid h-[55px] cursor-grab grid-cols-[24px_40px_minmax(0,1fr)] items-center gap-3 rounded-row px-2 outline-none hover:bg-tracklist-hover focus-visible:bg-quinary active:cursor-grabbing data-dragging:opacity-40';

/**
 * Rearranging the account's playlist (ReorderPlaylistPage), drawn in place of
 * its track list: every entry as YouTube has it now, moved by dragging or by
 * Alt+Up and Alt+Down, and nothing sent until Save. Held here and saved as one
 * edit, because a drag passes through many positions on the way to the one
 * it was meant for, and each would otherwise be a request.
 */
export function ReorderSongs({ id, onClose }: { id: string; onClose: () => void }) {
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
  const [dragging, setDragging] = useState<string | null>(null);
  const keyboardMoved = useRef<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const list = useRef<HTMLOListElement>(null);
  const original = entries.data ?? [];
  const order = moved ?? original;
  const changed = moved !== null && moved.some((entry, i) => entry.setVideoId !== original[i]?.setVideoId);

  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= order.length) return;
    const next = [...order];
    next.splice(to, 0, ...next.splice(from, 1));
    setMoved(next);
    setAnnouncement(`${next[to]!.title}, position ${to + 1} of ${next.length}`);
  };

  // A moved row is put back in the DOM, which can take the focus with it; the keyboard keeps its place.
  useEffect(() => {
    const id = keyboardMoved.current;
    keyboardMoved.current = null;
    if (id) list.current?.querySelector<HTMLElement>(`[data-entry="${CSS.escape(id)}"]`)?.focus();
  }, [order]);

  return (
    <section className="mx-(--body-gutter)" aria-label="Reorder songs" onKeyDown={(event) => event.key === 'Escape' && !reorder.isPending && onClose()}>
      <div className="flex flex-wrap items-center gap-3.5 border-b-[0.5px] border-b-divider pb-3">
        <button className={detailButton.circle} aria-label="Cancel" title="Cancel" onClick={onClose} disabled={reorder.isPending}>
          <X size={18} strokeWidth={2.2} />
        </button>
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="type-title-2-emphasized">Reorder Songs</h2>
          <p className="type-callout text-secondary">Drag a song, or press Alt+Up or Alt+Down, to move it.</p>
        </div>
        {reorder.isError && (
          <p className="type-callout text-red" role="alert">
            Couldn’t save the new order: {errorText(reorder.error)}
          </p>
        )}
        <button
          className={detailButton.pill}
          disabled={!changed || reorder.isPending}
          onClick={() => reorder.mutate({ original, reordered: order }, { onSuccess: onClose })}
        >
          {reorder.isPending ? 'Saving…' : 'Save'}
        </button>
      </div>
      {entries.isPending && <div className="flex justify-center py-10 type-callout text-secondary">Loading songs…</div>}
      {entries.isError && <LoadError error={entries.error} onRetry={() => void entries.refetch()} />}
      <ol ref={list} className="mt-2 flex flex-col" aria-label="Songs">
        {order.map((entry, i) => (
          <li
            key={entry.setVideoId}
            className={reorderRow}
            data-entry={entry.setVideoId}
            data-dragging={dragging === entry.setVideoId || undefined}
            tabIndex={0}
            aria-label={`${entry.title}, ${entry.byline}, position ${i + 1} of ${order.length}`}
            draggable={!reorder.isPending}
            onKeyDown={(event) => {
              if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') || reorder.isPending) return;
              event.preventDefault();
              const to = event.key === 'ArrowUp' ? i - 1 : i + 1;
              if (to < 0 || to >= order.length) return;
              keyboardMoved.current = entry.setVideoId;
              move(i, to);
            }}
            onDragStart={(event) => {
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData('text/plain', entry.title);
              setDragging(entry.setVideoId);
            }}
            // The held row trades places with each row it passes over, so the list shows where it will land.
            onDragOver={(event) => {
              if (!dragging) return;
              event.preventDefault();
              move(
                order.findIndex((e) => e.setVideoId === dragging),
                i,
              );
            }}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(null);
            }}
            onDragEnd={() => setDragging(null)}
          >
            <GripVertical size={16} className="text-tertiary group-hover/entry:text-secondary" aria-hidden="true" />
            <Artwork src={entry.thumbnail} displayWidth={40} radius="var(--radius-artwork-small)" />
            <span className="flex min-w-0 flex-col">
              <span className="truncate type-body text-primary">{entry.title}</span>
              <span className="truncate type-body text-secondary">{entry.byline}</span>
            </span>
          </li>
        ))}
      </ol>
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </section>
  );
}
