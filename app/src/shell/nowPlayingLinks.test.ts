import { beforeEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '@/lib/queryClient';

const api = vi.hoisted(() => ({
  fetchTrackLinks: vi.fn(),
  findArtistPageId: vi.fn(),
}));

vi.mock('@/data/music/api', () => ({
  fetchTrackLinks: api.fetchTrackLinks,
  findArtistPageId: api.findArtistPageId,
}));

import { artistPageFor, sourceHref } from './nowPlayingLinks';

beforeEach(() => {
  queryClient.clear();
  api.fetchTrackLinks.mockReset();
  api.findArtistPageId.mockReset();
});

describe('artistPageFor', () => {
  it('opens a linked channel directly, without a lookup', async () => {
    await expect(artistPageFor('video-direct', { name: 'Linked', id: 'UC_LINKED' })).resolves.toBe(
      '/artist/UC_LINKED',
    );
    expect(api.fetchTrackLinks).not.toHaveBeenCalled();
    expect(api.findArtistPageId).not.toHaveBeenCalled();
  });

  it('uses the watch entry channel that answers to the exact name', async () => {
    api.fetchTrackLinks.mockResolvedValue({
      artists: [
        { name: 'Near Match', id: 'UC_NEAR' },
        { name: 'Exact Name', id: 'UC_EXACT' },
      ],
    });
    await expect(artistPageFor('video-linked', { name: 'Exact Name', id: null })).resolves.toBe(
      '/artist/UC_EXACT',
    );
    expect(api.findArtistPageId).not.toHaveBeenCalled();
  });

  it('falls back to an exact artist search', async () => {
    api.fetchTrackLinks.mockResolvedValue({ artists: [] });
    api.findArtistPageId.mockResolvedValue('UC_FOUND');
    await expect(artistPageFor('video-search', { name: 'Some Artist', id: null })).resolves.toBe(
      '/artist/UC_FOUND',
    );
    expect(api.findArtistPageId).toHaveBeenCalledWith('Some Artist');
  });

  it('opens the name search when nothing answers to it', async () => {
    api.fetchTrackLinks.mockResolvedValue({ artists: [] });
    api.findArtistPageId.mockResolvedValue(null);
    await expect(artistPageFor('video-none', { name: 'Nobody Known', id: null })).resolves.toBe(
      '/search?q=Nobody%20Known',
    );
  });

  it('survives a failed watch-entry lookup', async () => {
    api.fetchTrackLinks.mockRejectedValue(new Error('offline'));
    api.findArtistPageId.mockResolvedValue(null);
    await expect(artistPageFor('video-offline', { name: 'Offline Artist', id: null })).resolves.toBe(
      '/search?q=Offline%20Artist',
    );
  });
});

describe('sourceHref', () => {
  it('links YouTube Music and shared playlists to /playlist/:id', () => {
    expect(sourceHref({ title: 'Road Trip', type: 'playlist', id: 'VLPL_123' })).toBe('/playlist/VLPL_123');
    expect(sourceHref({ title: 'Liked Music', type: 'playlist', id: 'VLLM' })).toBe('/playlist/VLLM');
    expect(sourceHref({ title: 'No ID', type: 'playlist' })).toBeNull();
  });

  it('links Spotify playlists to /spotify/playlist/:id', () => {
    expect(sourceHref({ title: 'Discover Weekly', type: 'playlist', id: 'spotify:37i9dQZEVXc' })).toBe(
      '/spotify/playlist/37i9dQZEVXc',
    );
    expect(sourceHref({ title: 'Empty Spotify', type: 'playlist', id: 'spotify:' })).toBeNull();
  });

  it('links albums, artists, library sections, browse lists, and downloads', () => {
    expect(sourceHref({ title: 'Random Access Memories', type: 'album', id: 'MPREb_123' })).toBe('/album/MPREb_123');
    expect(sourceHref({ title: 'Daft Punk: Top Songs', type: 'artist', id: 'UC_123' })).toBe('/artist/UC_123');
    expect(sourceHref({ title: 'Songs', type: 'library', id: 'songs' })).toBe('/library/songs');
    expect(sourceHref({ title: 'Downloads', type: 'other' })).toBe('/downloads');
    expect(sourceHref({ title: 'Chill', type: 'other', id: 'FEmusic_moods_and_genres' })).toBe(
      '/browse/FEmusic_moods_and_genres',
    );
  });

  it('returns null for non-navigable sources', () => {
    expect(sourceHref(null)).toBeNull();
    expect(sourceHref({ title: 'Track Radio', type: 'radio', id: 'RDAMVM123' })).toBeNull();
    expect(sourceHref({ title: 'Addons: test', type: 'search' })).toBeNull();
    expect(sourceHref({ title: 'Listen Together', type: 'queue' })).toBeNull();
    expect(sourceHref({ title: 'From Phone', type: 'other' })).toBeNull();
  });
});
