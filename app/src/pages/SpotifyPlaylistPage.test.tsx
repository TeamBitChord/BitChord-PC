// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import SpotifyPlaylistPage from './SpotifyPlaylistPage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockCreatePlaylist = vi.fn().mockResolvedValue('PLnew');
const song = (videoId: string, title: string) => ({ videoId, title, artists: [], album: null, durationSec: 200, thumbnail: null });

vi.mock('@/data/music/api', () => ({ createPlaylist: (...args: unknown[]) => mockCreatePlaylist(...args) }));
vi.mock('@/data/music/queries', () => ({ useSignedIn: () => true }));
vi.mock('@/extension/useExtension', () => ({ useExtension: () => ({ state: 'ready' }) }));
vi.mock('@/extension/useSpotifyAuth', () => ({ useSpotifySignedIn: () => true }));
vi.mock('@/data/spotify/queries', () => ({
  useSpotifyPlaylistInfo: () => ({ data: { name: 'Mix', imageUrl: null, owner: null, total: 3 } }),
  // Two Spotify tracks that matched the same YouTube Music video.
  useSpotifyRows: () => ({
    status: 'done',
    rows: [song('aaaaaaaaaaa', 'One'), song('bbbbbbbbbbb', 'Two'), song('aaaaaaaaaaa', 'One (Remastered)')],
    matching: 0,
    total: 3,
    retry: vi.fn(),
  }),
}));
vi.mock('@/components/music/DetailHeader', () => ({
  DetailHeader: ({ extra }: { extra: ReactNode }) => <div>{extra}</div>,
  detailButton: { pill: '', circle: '' },
}));
vi.mock('@/components/music/TrackList', () => ({ TrackList: () => null }));
vi.mock('@/lib/artworkColor', () => ({ useArtworkColor: () => null }));
vi.mock('@/lib/usePageTint', () => ({ usePageTint: () => {} }));

describe('SpotifyPlaylistPage import', () => {
  it('sends each matched video once', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    await act(async () =>
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter initialEntries={['/spotify/playlist/x']}>
            <Routes>
              <Route path="/spotify/playlist/:id" element={<SpotifyPlaylistPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      ),
    );
    const button = () => host.querySelector('button')!;
    await act(async () => button().click());
    expect(button().getAttribute('aria-label')).toBe('Make a private playlist of 2 songs?');
    await act(async () => button().click());
    expect(mockCreatePlaylist).toHaveBeenCalledWith('Mix', ['aaaaaaaaaaa', 'bbbbbbbbbbb'], 'Imported from Spotify with BitChord');
    act(() => root.unmount());
  });
});
