// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sends = vi.hoisted(() => ({ listen: vi.fn(), now: vi.fn() }));

vi.mock('./resonance', () => ({
  isResonanceConfigured: () => true,
  resonanceDelivery: () => 'delivered',
  resonanceSubmitListen: sends.listen,
  resonanceSubmitPlayingNow: sends.now,
}));

vi.mock('./settings', () => ({
  getScrobblingSettings: () => ({
    lastfmEnabled: false,
    listenBrainzEnabled: false,
    resonanceEnabled: true,
    resonanceServer: 'https://resonance.example',
    resonanceUsername: 'listener',
    resonanceApiKey: 'key',
    resonancePrimaryArtistOnly: false,
    scrobbleMinDuration: 30,
    scrobbleDelayPercent: 0.5,
    scrobbleDelaySeconds: 180,
  }),
}));

import { usePlayer } from '@/state/player';
import { initScrobbleManager } from './manager';

beforeEach(() => {
  vi.useFakeTimers();
  sends.listen.mockReset().mockResolvedValue(201);
  sends.now.mockReset().mockResolvedValue(200);
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe('scrobble manager', () => {
  it('submits a Resonance listen once, even if the manager is started twice', async () => {
    initScrobbleManager();
    initScrobbleManager();
    usePlayer.setState({
      nowPlaying: {
        videoId: 'video-1',
        title: 'A song',
        artist: 'An artist',
        artworkUrl: null,
        durationSec: 100,
        streamInfo: null,
        stream: null,
      },
      status: 'playing',
    });

    await vi.advanceTimersByTimeAsync(49_000);
    expect(sends.listen).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(sends.listen).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(sends.listen).toHaveBeenCalledOnce();
  });
});
