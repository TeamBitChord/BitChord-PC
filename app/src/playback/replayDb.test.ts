import { describe, expect, it } from 'vitest';
import { aggregateReplay, type PlayRecord } from './replayDb';

const play = (videoId: string, artist: string, listenedSec: number, playedAt = 0): PlayRecord => ({
  videoId,
  title: `Song ${videoId}`,
  artist,
  artworkUrl: null,
  playedAt,
  durationSec: 200,
  listenedSec,
});

describe('aggregateReplay', () => {
  it('is empty for no plays', () => {
    const s = aggregateReplay([]);
    expect(s).toMatchObject({ totalPlays: 0, totalListenedSec: 0, uniqueTracks: 0, topTracks: [], topArtists: [] });
  });

  it('counts plays and listening time, and ranks tracks by plays then time', () => {
    const s = aggregateReplay([play('a', 'X', 30), play('b', 'X', 100), play('a', 'X', 20), play('c', 'Y', 10)]);
    expect(s.totalPlays).toBe(4);
    expect(s.totalListenedSec).toBe(160);
    expect(s.uniqueTracks).toBe(3);
    expect(s.topTracks.map((t) => [t.videoId, t.plays, t.listenedSec])).toEqual([
      ['a', 2, 50],
      ['b', 1, 100],
      ['c', 1, 10],
    ]);
  });

  it('credits every artist of a collaboration, ignoring case', () => {
    const s = aggregateReplay([play('a', 'Adele, Drake', 10), play('b', 'adele', 10)]);
    expect(s.topArtists.map((a) => [a.artist, a.plays])).toEqual([
      ['Adele', 2],
      ['Drake', 1],
    ]);
  });

  it('files a blank artist under Unknown Artist, caps lists, and keeps the newest 25 plays', () => {
    const plays = Array.from({ length: 30 }, (_, i) => play(`v${i}`, i === 0 ? '' : `Artist ${i}`, 5));
    const s = aggregateReplay(plays);
    expect(s.topArtists).toHaveLength(10);
    expect(aggregateReplay([plays[0]!]).topArtists[0]!.artist).toBe('Unknown Artist');
    expect(s.topTracks).toHaveLength(10);
    expect(s.recentPlays).toHaveLength(25);
    expect(s.recentPlays[0]!.videoId).toBe('v0');
  });
});
