// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import type { Track } from '@/data/music/types';
import { TrackList } from './TrackList';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const playList = vi.hoisted(() => vi.fn());
vi.mock('@/state/player', () => ({ usePlayer: (pick: (s: object) => unknown) => pick({ nowPlaying: null, queue: [], index: -1, status: 'idle' }) }));
vi.mock('./play', () => ({ playList, playTrack: vi.fn(), prepareTrack: (t: Track) => t, prepareTracks: (t: Track[]) => t }));
vi.mock('./TrackMenu', () => ({ TrackMenu: () => null }));
vi.mock('./TrackContextMenu', () => ({ trackContextMenu: () => undefined }));
vi.mock('./SelectionBar', () => ({
  SelectionBar: ({ tracks }: { tracks: Track[] }) => <p data-bar>{tracks.length}</p>,
  useEscapeClears: () => undefined,
}));

const track = (videoId: string): Track => ({ videoId, title: videoId, artists: [], album: null, durationSec: null, explicit: false, thumbnail: null, index: null, plays: null });

it('a selection stays with its own list, and one a search hides leaves double-click playing', () => {
  const host = document.createElement('div');
  const root = createRoot(host);
  const show = (id: string, ...ids: string[]) =>
    act(() => root.render(<TrackList tracks={ids.map(track)} variant="album" source={{ title: id, type: 'playlist', id }} />));
  const row = () => host.querySelector('[data-variant] [data-variant]')!;

  show('A', 'shared', 'other');
  act(() => void row().dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true })));
  expect(host.querySelector('[data-bar]')?.textContent).toBe('1');

  show('A', 'other');
  act(() => void row().dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
  expect(playList).toHaveBeenCalledOnce();

  show('B', 'shared');
  expect(host.querySelector('[data-bar]')).toBeNull();
  act(() => root.unmount());
});
