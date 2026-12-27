import { X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AddToPlaylistIcon, PlayLastIcon, PlayNextIcon } from '@/components/icons/MenuIcons';
import { PlayIcon } from '@/components/icons/Transport';
import { Menu } from '@/components/Menu';
import { useSignedIn } from '@/data/music/queries';
import type { Track } from '@/data/music/types';
import type { QueueSource } from '@/playback/queue/timeline';
import { usePlayer } from '@/state/player';
import { toast } from '@/state/toast';
import { useUi } from '@/state/ui';
import { playSelection } from './play';
import { PlaylistChoices } from './TrackMenu';

/** A YouTube video id: what a YouTube playlist can hold (an addon's src: row or a local file isn't one). */
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

function typing(element: EventTarget | null): boolean {
  return element instanceof HTMLElement && (element.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName));
}

/** Esc leaves selection; an open menu or dialog, or a text field, keeps its own Esc. */
export function useEscapeClears(active: boolean, clear: () => void) {
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || typing(event.target)) return;
      // Asked of the page, not the focus: a menu still loading its rows leaves focus on its button.
      if (document.querySelector('[role="menu"], [role="dialog"], [role="alertdialog"]')) return;
      event.preventDefault();
      clear();
    };
    // Captured ahead of the app's own Esc (closing a panel), so one press does one thing.
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [active, clear]);
}

const action =
  'flex items-center gap-1.5 rounded-pill px-2.5 py-1.5 type-callout-emphasized text-primary hover:bg-quinary focus-visible:bg-quinary disabled:text-tertiary';

/**
 * What a selection of songs can do: Play, Play next, Add to queue and Add to
 * playlist, floating over the list above the player pill for as long as
 * anything is selected.
 */
export function SelectionBar({ tracks, source, onClear }: { tracks: Track[]; source: QueueSource | null; onClear: () => void }) {
  const signedIn = useSignedIn();
  const panelOpen = useUi((st) => st.sidePanel !== null);
  const [picker, setPicker] = useState<HTMLElement | null>(null);
  const closePicker = useCallback(() => setPicker(null), []);
  const done = (run: () => void) => () => {
    run();
    onClear();
  };
  return (
    // Sticks to the window's foot, over the rows, while the list is on screen; at the list's end it takes its own
    // place under the last row rather than covering it.
    <div className="pointer-events-none sticky bottom-[calc(var(--player-bottom-offset)+var(--player-pill-height)+12px)] z-10 pt-3">
      {/* Moves out of a side panel's way exactly as the player pill under it does (PlayerBar). */}
      <div
        className="flex justify-center px-4 duration-(--duration-panel) ease-panel min-[1280px]:transition-transform min-[1280px]:data-[panel-open=true]:-translate-x-[calc(var(--side-panel-width)/2)] max-[1279px]:transition-[padding-inline-end] max-[1279px]:data-[panel-open=true]:pe-[calc(var(--side-panel-width)+20px)]"
        data-panel-open={panelOpen}
      >
        <div
          className="glass-pill pointer-events-auto relative flex min-h-11 max-w-full items-center gap-1 overflow-x-auto rounded-pill px-1.5 [scrollbar-width:none]"
          role="toolbar"
          aria-label="Selected songs"
        >
          <span className="flex-none ps-3 pe-1.5 type-body-emphasized text-primary tabular-nums" aria-live="polite">
            {tracks.length} selected
          </span>
          <button className={action} onClick={done(() => playSelection(tracks, source ?? { title: 'Selection', type: 'other' }))}>
            <PlayIcon size={14} /> Play
          </button>
          <button className={action} onClick={done(() => (usePlayer.getState().playNext(tracks, source), toast('Playing next')))}>
            <PlayNextIcon size={17} /> Play next
          </button>
          <button className={action} onClick={done(() => (usePlayer.getState().addToQueue(tracks, source), toast('Added to queue')))}>
            <PlayLastIcon size={17} /> Add to queue
          </button>
          {signedIn && tracks.every((t) => YOUTUBE_ID.test(t.videoId)) && (
            <button
              className={action}
              aria-haspopup="menu"
              aria-expanded={picker !== null}
              onClick={(e) => setPicker(picker ? null : e.currentTarget)}
            >
              <AddToPlaylistIcon size={17} /> Add to playlist
            </button>
          )}
          <button className="grid size-8 flex-none place-items-center rounded-full text-primary hover:bg-quinary focus-visible:bg-quinary" aria-label="Clear selection" title="Clear selection (Esc)" onClick={onClear}>
            <X size={16} />
          </button>
        </div>
      </div>
      {picker && (
        <Menu anchor={picker} placement="above-end" onClose={closePicker} label="Add to playlist">
          <PlaylistChoices
            videoId={tracks.map((t) => t.videoId)}
            onDone={() => {
              closePicker();
              onClear();
            }}
          />
        </Menu>
      )}
    </div>
  );
}
