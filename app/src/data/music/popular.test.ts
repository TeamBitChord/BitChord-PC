import { describe, expect, it } from 'vitest';
import { popularTrackIds } from './popular';
import type { Track } from './types';

/** An album whose tracks are named a, b, c… and have these counts. */
const album = (...plays: (string | null)[]) =>
  plays.map((count, i) => ({ videoId: String.fromCharCode(97 + i), plays: count }) as Track);
const popular = (...plays: (string | null)[]) => [...popularTrackIds(album(...plays))];

describe('popularTrackIds', () => {
  it('ranks by the number, not the text', () => {
    expect(popular('9.4M plays', '1.2B plays', '625M plays', '1,234 plays', '900K plays', '87 plays')).toEqual(['b', 'c']);
  });

  it('marks a third of the album, five at most', () => {
    expect(popular(...Array.from({ length: 4 }, (_, i) => `${i + 1}M plays`))).toEqual(['d']);
    expect(popular(...Array.from({ length: 24 }, (_, i) => `${i + 1}M plays`))).toHaveLength(5);
  });

  it('marks nothing on a short release', () => {
    expect(popular('3M plays', '2M plays', '1M plays')).toEqual([]);
  });

  it('marks nothing when fewer than half the tracks have a count', () => {
    expect(popular('3M plays', '2M plays', null, null)).toEqual(['a']);
    expect(popular('3M plays', null, null, null)).toEqual([]);
  });
});
