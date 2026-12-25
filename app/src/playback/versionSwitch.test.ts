import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '@/data/music/types';

const apiMocks = vi.hoisted(() => ({
  fetchWatchNext: vi.fn(),
  searchSongs: vi.fn(),
  searchVideos: vi.fn(),
}));

vi.mock('@/data/music/api', () => apiMocks);

import { audioVersionOf, parseVersions, VersionTimeMap } from './versionSwitch';

const row = (videoId: string, type: string, byline: string[]) => ({
  videoId,
  title: { runs: [{ text: `Title ${videoId}` }] },
  longBylineText: { runs: byline.map((text) => ({ text })) },
  lengthText: { runs: [{ text: '4:10' }] },
  navigationEndpoint: { watchEndpoint: { watchEndpointMusicSupportedConfigs: { watchEndpointMusicConfig: { musicVideoType: type } } } },
});

const SONG = row('song1', 'MUSIC_VIDEO_TYPE_ATV', ['Artist', ' • ', 'Album', ' • ', '2020']);
const VIDEO = row('video1', 'MUSIC_VIDEO_TYPE_OMV', ['Artist', ' • ', '417M views']);

/** A watch queue pairing the video (primary) with the song (counterpart): the video opens with a 12 s intro. */
const response = {
  contents: [
    {
      playlistPanelVideoWrapperRenderer: {
        primaryRenderer: { playlistPanelVideoRenderer: VIDEO },
        counterpart: [
          {
            counterpartRenderer: { playlistPanelVideoRenderer: SONG },
            segmentMap: {
              segment: [{ primaryVideoStartTimeMilliseconds: '12000', counterpartVideoStartTimeMilliseconds: '0', durationMilliseconds: '200000' }],
            },
          },
        ],
      },
    },
  ],
};

describe('VersionTimeMap', () => {
  const map = new VersionTimeMap([{ fromStartMs: 12_000, toStartMs: 0, durationMs: 200_000 }]);
  it('is exact inside a shared stretch', () => expect(map.map(72_000)).toBe(60_000));
  it('lands where the music starts during an intro', () => expect(map.map(5_000)).toBe(0));
  it('lands at the end past the last stretch', () => expect(map.map(230_000)).toBe(200_000));
  it('reads backwards', () => expect(map.inverted().map(60_000)).toBe(72_000));
});

describe('parseVersions', () => {
  it('reads the pair from the primary side', () => {
    const info = parseVersions(response, 'video1')!;
    expect(info.isVideo).toBe(true);
    expect(info.official?.track.videoId).toBe('song1');
    expect(info.official?.track.album?.name ?? null).toBe(null);
    expect(info.official?.map?.map(72_000)).toBe(60_000);
  });
  it('reads it from the counterpart side, with the map inverted', () => {
    const info = parseVersions(response, 'song1')!;
    expect(info.isVideo).toBe(false);
    expect(info.official?.track.videoId).toBe('video1');
    expect(info.official?.map?.map(60_000)).toBe(72_000);
  });
  it('says what an unpaired row is', () => {
    const lone = { contents: [{ playlistPanelVideoRenderer: SONG }] };
    const info = parseVersions(lone, 'song1')!;
    expect(info.isVideo).toBe(false);
    expect(info.official).toBe(null);
    expect(info.self?.artists.map((a) => a.name)).toEqual(['Artist']);
  });
});

const track = (videoId: string, title = 'Track', album: Track['album'] = null): Track => ({
  videoId,
  title,
  artists: [{ name: 'Artist', id: null }],
  album,
  durationSec: 300,
  explicit: false,
  thumbnail: null,
  index: null,
  plays: null,
});

describe('audioVersionOf', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns null when the track is already a catalogue song', async () => {
    apiMocks.fetchWatchNext.mockResolvedValue({ contents: [{ playlistPanelVideoRenderer: SONG }] });
    await expect(audioVersionOf(track('song1', 'Song', { name: 'Album', id: 'MPRE1' }))).resolves.toBeNull();
    expect(apiMocks.searchSongs).not.toHaveBeenCalled();
  });

  it('returns the paired catalogue song for a music video', async () => {
    apiMocks.fetchWatchNext.mockResolvedValue(response);
    const cut = await audioVersionOf(track('video1', 'Title video1'));
    expect(cut?.videoId).toBe('song1');
    expect(cut?.video).toBe(false);
    expect(apiMocks.searchSongs).not.toHaveBeenCalled();
  });

  it('falls back to searchSongs without penalizing video duration drift', async () => {
    apiMocks.fetchWatchNext.mockResolvedValue({
      contents: [{ playlistPanelVideoRenderer: row('video2', 'MUSIC_VIDEO_TYPE_OMV', ['Artist', ' • ', '1M views']) }],
    });
    apiMocks.searchSongs.mockResolvedValue([
      { ...track('song2', 'Unpaired Track', { name: 'Album', id: 'MPRE2' }), durationSec: 180 },
    ]);
    const cut = await audioVersionOf(track('video2', 'Unpaired Track'));
    expect(cut?.videoId).toBe('song2');
    expect(cut?.video).toBe(false);
  });
});
