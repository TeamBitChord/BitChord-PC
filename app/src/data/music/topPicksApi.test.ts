import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { YTMusic } from 'youtubei.js';

const executeMock = vi.fn();
vi.mock('@/playback/youtube/innertube', () => ({
  getInnertube: vi.fn(),
  getMusicClient: vi.fn(async () => ({ actions: { execute: executeMock } })),
  getSignedInnertube: vi.fn(),
}));

import { mapArtist, mapArtistRaw } from './mappers';
import { fetchWatchQueue } from './api';

const fixture = (name: string) =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../../../../fixtures/innertube/${name}.json`, import.meta.url)), 'utf8'));
const response = (name: string) => ({ success: true, status_code: 200, data: fixture(name) }) as never;
const actions = { session: { context: { client: {} } } } as never;

beforeEach(() => {
  executeMock.mockReset();
});

describe('artist landing header for Top Picks', () => {
  it('maps Mix and Shuffle queues, monthly listeners and subscriber count from raw browse', () => {
    const page = mapArtistRaw('UCq19-LqvG35A-30oyAiPiqA', fixture('browse-artist'));
    expect(page.radio).toEqual({
      playlistId: 'RDEMk8jEIzOyB2trfXZrSEVz_Q',
      videoId: 'r7mN9BLr4jU',
      params: 'wAEB',
    });
    expect(page.shuffle).toEqual({
      playlistId: 'RDAOk8jEIzOyB2trfXZrSEVz_Q',
      videoId: 'nbCOAPR33ME',
      params: 'wAEB8gECGAE=',
    });
    expect(page.monthlyListenerCount).toBe('206M monthly audience');
    expect(page.subscriberCountText).toBe('5.43M');
    expect(page.shelves.length).toBeGreaterThan(0);
  });

  it('also maps header queues from the parsed youtubei.js artist', () => {
    const page = mapArtist('UCq19-LqvG35A-30oyAiPiqA', new YTMusic.Artist(response('browse-artist'), actions));
    expect(page.radio?.playlistId).toBe('RDEMk8jEIzOyB2trfXZrSEVz_Q');
    expect(page.shuffle?.params).toBe('wAEB8gECGAE=');
  });
});

const atv = (videoId: string, title: string, artist: string) => ({
  videoId,
  title: { runs: [{ text: title }] },
  longBylineText: {
    runs: [
      { text: artist, endpoint: { browseEndpoint: { browseId: 'UC_artist' } } },
      { text: ' • ' },
      { text: 'Album Name', endpoint: { browseEndpoint: { browseId: 'MPREalbum' } } },
    ],
  },
  thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/small.jpg', width: 100 }, { url: 'https://i.ytimg.com/big.jpg', width: 500 }] },
  lengthText: { runs: [{ text: '3:21' }] },
  navigationEndpoint: {
    watchEndpoint: {
      watchEndpointMusicSupportedConfigs: { watchEndpointMusicConfig: { musicVideoType: 'MUSIC_VIDEO_TYPE_ATV' } },
    },
  },
});

const omv = (videoId: string) => ({
  ...atv(videoId, 'Official Video', 'Artist'),
  longBylineText: { runs: [{ text: 'Artist' }, { text: ' • 417M views' }] },
  navigationEndpoint: {
    watchEndpoint: {
      watchEndpointMusicSupportedConfigs: { watchEndpointMusicConfig: { musicVideoType: 'MUSIC_VIDEO_TYPE_OMV' } },
    },
  },
});

describe('fetchWatchQueue', () => {
  it('drops music videos for stations and picks the audio half of a paired row for mood playlists', async () => {
    executeMock.mockResolvedValueOnce({
      data: {
        contents: { sectionListRenderer: { contents: [] } },
        frameworkUpdates: { entityBatchUpdate: { mutations: [] } },
        onResponseReceivedActions: [{
          appendContinuationItemsAction: {
            continuationItems: [
              { playlistPanelVideoRenderer: atv('song1', 'Song One', 'Artist') },
              { playlistPanelVideoRenderer: omv('video1') },
              {
                playlistPanelVideoWrapperRenderer: {
                  primaryRenderer: { playlistPanelVideoRenderer: omv('video2') },
                  counterpart: [{ counterpartRenderer: { playlistPanelVideoRenderer: atv('song2', 'Song Two', 'Artist') } }],
                },
              },
            ],
          },
        }],
      },
    });
    const station = await fetchWatchQueue({ playlistId: 'RDTMAKsupermix', params: 'wAEB' });
    expect(station.map((t) => t.videoId)).toEqual(['song1', 'song2']);
    expect(station[0]?.artists).toEqual([{ name: 'Artist', id: 'UC_artist' }]);
    expect(station[0]?.album).toEqual({ name: 'Album Name', id: 'MPREalbum' });
    expect(station[0]?.durationSec).toBe(201);
    expect(station[0]?.thumbnail).toBe('https://i.ytimg.com/big.jpg');
    expect(executeMock).toHaveBeenCalledWith('/next', {
      playlistId: 'RDTMAKsupermix',
      params: 'wAEB',
      isAudioOnly: true,
      client: 'YTMUSIC',
      parse: false,
    });

    executeMock.mockResolvedValueOnce({
      data: {
        onResponseReceivedActions: [{
          appendContinuationItemsAction: {
            continuationItems: [
              { playlistPanelVideoRenderer: omv('video3') },
              {
                playlistPanelVideoWrapperRenderer: {
                  primaryRenderer: { playlistPanelVideoRenderer: omv('video2') },
                  counterpart: [{ counterpartRenderer: { playlistPanelVideoRenderer: atv('song2', 'Song Two', 'Artist') } }],
                },
              },
            ],
          },
        }],
      },
    });
    const audio = await fetchWatchQueue({ playlistId: 'PLmood' }, true);
    expect(audio.map((t) => t.videoId)).toEqual(['video3', 'song2']);
  });
});
