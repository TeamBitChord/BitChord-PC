// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import type { Track } from '@/data/music/types';
import { startTasteReporting, useLocalTaste } from './localTaste';
import { usePlayer } from './player';

const track: Track = {
  videoId: 'v1',
  title: 'Song One',
  artists: [{ name: 'Alpha', id: 'UC_alpha' }],
  album: { name: 'Album One', id: 'MPRE_album' },
  durationSec: 210,
  explicit: true,
  thumbnail: 'https://i.ytimg.com/v1.jpg',
  index: 1,
  plays: null,
};

beforeEach(() => {
  localStorage.clear();
  useLocalTaste.getState().hydrate({ artists: [], songs: [], genres: [] });
});

describe('localTaste', () => {
  it('persists full artist IDs and song metadata, and forgets a removed play', () => {
    useLocalTaste.getState().recordPlay(track);
    const taste = useLocalTaste.getState().taste;
    expect(taste.artists).toEqual([{ name: 'Alpha', id: 'UC_alpha', plays: 1 }]);
    expect(taste.songs[0]).toMatchObject({
      videoId: 'v1',
      title: 'Song One',
      artists: [{ name: 'Alpha', id: 'UC_alpha' }],
      album: { name: 'Album One', id: 'MPRE_album' },
    });
    const saved = JSON.parse(localStorage.getItem('bitchord:local-taste') ?? '{}');
    expect(saved.artists[0].id).toBe('UC_alpha');
    expect(saved.songs[0].videoId).toBe('v1');

    useLocalTaste.getState().forget('v1');
    expect(useLocalTaste.getState().taste.songs).toEqual([]);
    expect(useLocalTaste.getState().taste.artists).toEqual([]);
  });

  it('records plays with full queue metadata through startTasteReporting', () => {
    const off = startTasteReporting();
    usePlayer.setState({
      nowPlaying: {
        videoId: 'v2',
        title: 'Song Two',
        artist: 'Beta',
        artworkUrl: null,
        durationSec: 180,
        streamInfo: null,
        stream: null,
      },
      queue: [{
        entryId: 'e1',
        track: {
          ...track,
          videoId: 'v2',
          title: 'Song Two',
          artists: [{ name: 'Beta', id: 'UC_beta' }],
        },
        tier: 'context',
        source: null,
      }],
      index: 0,
    });
    expect(useLocalTaste.getState().taste.artists).toEqual([{ name: 'Beta', id: 'UC_beta', plays: 1 }]);
    off();
  });
});
