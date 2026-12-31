// @vitest-environment happy-dom
import { QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const execute = vi.fn();
vi.mock('@/playback/youtube/innertube', () => ({ getSignedInnertube: async () => ({ actions: { execute } }) }));

import type { Track } from '@/data/music/types';
import { queryClient } from '@/lib/queryClient';
import { ReorderSongs } from './PlaylistActions';

const text = (value: string) => ({ musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: value }] } } });
const entry = (id: string) => ({
  musicResponsiveListItemRenderer: {
    playlistItemData: { videoId: id, playlistSetVideoId: `set-${id}` },
    flexColumns: [text(`Song ${id}`), text(`Artist ${id}`)],
  },
});
const playlist = (...ids: string[]) => ({
  data: { contents: { twoColumnBrowseResultsRenderer: { secondaryContents: { musicPlaylistShelfRenderer: { contents: ids.map(entry) } } } } },
});
const track = (id: string): Track => ({
  videoId: id,
  title: `Song ${id}`,
  artists: [{ id: null, name: `Artist ${id}` }],
  album: { id: 'MPREx', name: `Album ${id}` },
  durationSec: 60,
  explicit: false,
  thumbnail: null,
  index: null,
  plays: null,
  removal: { playlistId: 'PLa', setVideoId: `set-${id}` },
});

let host: HTMLDivElement;
let root: Root;
const onClose = vi.fn();
const show = (tracks: Track[]) =>
  act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <ReorderSongs id="PLa" tracks={tracks} source={{ title: 'Mine', type: 'playlist', id: 'PLa' }} onClose={onClose} />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
const rows = () => [...host.querySelectorAll('li')];
const grip = (i: number) => rows()[i]!.querySelector<HTMLButtonElement>('[data-grip]')!;
const button = (label: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === label)!;
const key = (target: Element, name: string) =>
  act(() => void target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })));

beforeEach(() => {
  execute.mockReset();
  onClose.mockReset();
  vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  queryClient.clear();
  vi.restoreAllMocks();
});

describe('ReorderSongs', () => {
  it("keeps the page's own rows while the entries load, then lets them move", async () => {
    let answer!: (value: unknown) => void;
    execute.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await show([track('a'), track('b')]);
    const before = rows();
    expect(before.map((li) => li.textContent)).toEqual(['Song aArtist aAlbum a1:00', 'Song bArtist bAlbum b1:00']);
    expect(grip(0).disabled).toBe(true);
    expect(grip(1).getAttribute('aria-label')).toBe('Reorder Song b, Artist b, position 2 of 2');
    await act(async () => answer(playlist('a', 'b', 'c')));
    await vi.waitFor(() => expect(rows()).toHaveLength(3));
    // The same elements, not a new list in their place; one the page hasn't loaded is drawn from its entry.
    expect(rows().slice(0, 2)).toEqual(before);
    expect(rows()[2]!.textContent).toBe('Song cArtist c');
    expect(grip(0).disabled).toBe(false);
  });

  it('sends one edit on Save, and nothing before', async () => {
    execute.mockResolvedValue(playlist('a', 'b', 'c'));
    await show([track('a'), track('b'), track('c')]);
    await vi.waitFor(() => expect(grip(0).disabled).toBe(false));
    expect(button('Save').disabled).toBe(true);
    key(grip(0), 'ArrowDown');
    key(grip(1), 'ArrowDown');
    expect(execute).toHaveBeenCalledTimes(1);
    execute.mockResolvedValue({ data: { status: 'STATUS_SUCCEEDED' } });
    await act(async () => button('Save').click());
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(execute.mock.calls.slice(1)).toEqual([
      ['/browse/edit_playlist', { playlistId: 'PLa', actions: [{ action: 'ACTION_MOVE_VIDEO_BEFORE', setVideoId: 'set-a' }], client: 'YTMUSIC' }],
    ]);
  });

  it('takes the focus, so Escape leaves', async () => {
    execute.mockResolvedValue(playlist('a'));
    await show([track('a')]);
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => void document.activeElement!.dispatchEvent(escape));
    expect(onClose).toHaveBeenCalled();
    expect(escape.defaultPrevented).toBe(true);
  });
});
