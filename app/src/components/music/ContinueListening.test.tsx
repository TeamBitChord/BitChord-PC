// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Track } from '@/data/music/types';
import { markEpisodePlayed, recordEpisode } from '@/playback/podcast/progress';
import { ContinueShelf } from './ContinueListening';
import { trackItem } from './ShelfView';

let shelfProps: { tracks: Track[] } | null = null;
vi.mock('./ShelfView', async (real) => ({
  ...(await real<typeof import('./ShelfView')>()),
  TrackShelf: (props: { tracks: Track[] }) => {
    shelfProps = props;
    return <p>{props.tracks.map((t) => `${t.title}/${t.artists[0]?.name}`).join(' ')}</p>;
  },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  localStorage.clear();
  host = document.createElement('div');
  root = createRoot(host);
});
afterEach(() => act(() => root.unmount()));

it('draws nothing until an episode is waiting, then follows saves and marks, newest first, as single plays', () => {
  act(() => root.render(<ContinueShelf />));
  expect(host.innerHTML).toBe('');
  act(() => recordEpisode('a', 900_000, 3_600_000, 1, localStorage, { title: 'A', show: 'S' }));
  act(() => recordEpisode('b', 60_000, 3_600_000, 2, localStorage, { title: 'B', show: 'S' }));
  expect(host.textContent).toBe('B/S A/S');
  act(() => markEpisodePlayed('b', 3));
  expect(host.textContent).toBe('A/S');
  expect(shelfProps).toMatchObject({ title: 'Continue Listening', playOne: true, tracks: [{ videoId: 'a', isPodcast: true }] });
});

it('keeps an episode an episode on a track shelf, so it gets its bar and menu', () => {
  const base = { videoId: 'a', title: 'A', artists: [], album: null, durationSec: 1, explicit: false, thumbnail: null, index: null, plays: null };
  expect(trackItem({ ...base, isPodcast: true }).kind).toBe('episode');
  expect(trackItem(base).kind).toBe('song');
  expect(trackItem({ ...base, artists: [{ name: 'The Daily', id: null }], isPodcast: true }).subtitle).toBe('The Daily');
});
