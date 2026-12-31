// @vitest-environment happy-dom
import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/playback/youtube/innertube', () => ({ getSignedInnertube: async () => ({ actions: { execute: async () => ({ data: {} }) } }) }));
vi.mock('@/data/music/queries', () => ({ useLibraryPlaylists: () => ({ data: [{ kind: 'playlist', id: 'VLPLa' }] }) }));

import { usePinnedPlaylists } from '@/data/music/pinnedPlaylists';
import { queryClient } from '@/lib/queryClient';
import { usePlaylistActions } from './PlaylistActions';

/** The playlist page's own shape: nothing but a skeleton without its data. */
function Page({ id }: { id: string }) {
  const page = useQuery({ queryKey: ['music', 'playlist', id], queryFn: () => new Promise<string>(() => {}), staleTime: Infinity });
  const { menuItems, dialogs } = usePlaylistActions({ id, title: id, owned: true, signedIn: true, onReorder: () => {} });
  if (!page.data) return <p>Skeleton</p>;
  return (
    <>
      {menuItems?.(() => {})}
      {dialogs}
    </>
  );
}

let host: HTMLDivElement;
let root: Root;
const show = (id: string) =>
  act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/playlist']}>
          <Routes>
            <Route path="/playlist" element={<Page id={id} />} />
            <Route path="/library/playlists" element={<p>Library</p>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
const button = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === label);
const click = (label: string) => act(async () => button(label)!.click());

beforeEach(() => {
  for (const id of ['PLa', 'PLb']) queryClient.setQueryData(['music', 'playlist', id], id);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  queryClient.clear();
});

describe('usePlaylistActions', () => {
  it('goes to the library once the playlist is deleted', async () => {
    await show('PLa');
    await click('Delete playlist');
    expect(document.activeElement).toBe(button('Cancel'));
    await click('Delete');
    await vi.waitFor(() => expect(host.textContent).toBe('Library'));
  });

  it("doesn't carry an open question over to another playlist", async () => {
    await show('PLa');
    await click('Rename playlist');
    expect(document.querySelector('[role=dialog]')).not.toBeNull();
    await show('PLb');
    expect(document.querySelector('[role=dialog]')).toBeNull();
  });

  it('offers a pin only for a playlist the sidebar lists', async () => {
    await show('PLa');
    expect(button('Pin to sidebar')).toBeDefined();
    await show('PLb');
    expect(button('Pin to sidebar')).toBeUndefined();
  });

  it('gives a slot held by a playlist that is gone to the next pin', async () => {
    usePinnedPlaylists.setState({ ids: ['PLgone1', 'PLgone2', 'PLgone3', 'PLgone4', 'PLgone5'] });
    await show('PLa');
    await click('Pin to sidebar');
    expect(usePinnedPlaylists.getState().ids).toEqual(['PLa']);
  });
});
