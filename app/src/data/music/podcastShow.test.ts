import { describe, expect, it } from 'vitest';
import { episodeSeconds, mapPodcastShow } from './mappers';

// Trimmed from YouTube Music's /browse response for a show (MPSP…), December 2026.
const header = {
  title: { runs: [{ text: 'The Rest Is Science' }] },
  straplineTextOne: { runs: [{ text: 'The Rest Is Science', navigationEndpoint: { browseEndpoint: { browseId: 'UCThg2IH7bNbIQF0hmXA9ECw' } } }] },
};
const row = (videoId: string, title: string, length: string) => ({
  title: { runs: [{ text: title }] },
  onTap: { watchEndpoint: { videoId, watchEndpointMusicSupportedConfigs: { watchEndpointMusicConfig: { musicVideoType: 'MUSIC_VIDEO_TYPE_PODCAST_EPISODE' } } } },
  thumbnail: { musicThumbnailRenderer: { thumbnail: { thumbnails: [{ url: 'small' }, { url: 'large' }] } } },
  playbackProgress: { musicPlaybackProgressRenderer: { durationText: { runs: [{ text: ' • ' }, { text: length }] } } },
});

describe('podcast show page', () => {
  it('lists every episode, by the show, marked as a podcast', () => {
    const page = mapPodcastShow([row('-LT33kvn0ds', 'Why Are Wine Bottles Green?', '34 min'), row('abcdefghijk', 'Two', '1 hr 5 min')], header);
    expect(page.title).toBe('The Rest Is Science');
    expect(page.tracks.map((t) => [t.videoId, t.title, t.durationSec, t.isPodcast, t.thumbnail])).toEqual([
      ['-LT33kvn0ds', 'Why Are Wine Bottles Green?', 34 * 60, true, 'large'],
      ['abcdefghijk', 'Two', 3900, true, 'large'],
    ]);
    expect(page.tracks[0]?.artists).toEqual([{ name: 'The Rest Is Science', id: 'UCThg2IH7bNbIQF0hmXA9ECw' }]);
  });

  it('skips a row with nothing to play, and tolerates a missing header', () => {
    const page = mapPodcastShow([{ title: { runs: [{ text: 'No id' }] } }], undefined);
    expect(page.tracks).toEqual([]);
    expect(page.title).toBe('');
  });

  it('reads an episode length as YouTube words it', () => {
    expect(episodeSeconds('34 min')).toBe(2040);
    expect(episodeSeconds('2 hr')).toBe(7200);
    expect(episodeSeconds('1 hr 1 min')).toBe(3660);
    expect(episodeSeconds('Played')).toBeNull();
  });
});

