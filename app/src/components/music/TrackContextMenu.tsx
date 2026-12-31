import type { MouseEvent } from 'react';
import { create } from 'zustand';
import { Menu } from '@/components/Menu';
import type { Track } from '@/data/music/types';
import type { QueueSource } from '@/playback/queue/timeline';
import { TrackMenuItems, type TrackMenuVariant } from './TrackMenu';

interface ContextMenu {
  track: Track;
  variant: TrackMenuVariant;
  source?: QueueSource | null;
  anchor: HTMLElement;
  point: { x: number; y: number };
  /** Tells each opening apart: a right-click on another row opens a fresh menu. */
  key: number;
}

let opened = 0;

/** The song menu a right-click opened: one at a time, drawn by TrackContextMenuHost. */
const useContextMenu = create<{ menu: ContextMenu | null }>(() => ({ menu: null }));
const closeContextMenu = () => useContextMenu.setState({ menu: null });

/**
 * A right-click handler that opens [track]'s menu (the ⋯ button's, so given
 * the same variant and source) at the pointer. Shift keeps the browser's own
 * menu; null leaves the click alone.
 *
 *   <div onContextMenu={trackContextMenu(track)}>
 */
export function trackContextMenu(
  track: Track | null,
  { variant = 'outside', source }: { variant?: TrackMenuVariant; source?: QueueSource | null } = {},
) {
  return (event: MouseEvent<HTMLElement>) => {
    if (!track || event.shiftKey) return;
    event.preventDefault();
    event.stopPropagation();
    useContextMenu.setState({
      menu: { track, variant, source, anchor: event.currentTarget, point: { x: event.clientX, y: event.clientY }, key: ++opened },
    });
  };
}

/** Mounted once in the shell: draws the song menu a right-click asked for. */
export function TrackContextMenuHost() {
  const menu = useContextMenu((s) => s.menu);
  if (!menu) return null;
  return (
    <Menu
      key={menu.key}
      anchor={menu.anchor}
      point={menu.point}
      onClose={closeContextMenu}
      label={menu.track.title}
      panelClassName="w-[252px]"
    >
      <TrackMenuItems track={menu.track} variant={menu.variant} source={menu.source} onClose={closeContextMenu} />
    </Menu>
  );
}
