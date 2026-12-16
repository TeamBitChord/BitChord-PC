import { expect, it, vi } from 'vitest';
import { buildContextQueue, shuffledStartingOrder } from '@/playback/queue/timeline';
import { collectPlaylist } from './collectPlaylist';
import type { Track } from './types';

const song = (videoId: string): Track => ({
  videoId, title: 'Same title', artists: [], album: null, thumbnail: null,
  durationSec: 123, explicit: false, index: null, plays: null,
});

it('shuffles every distinct video once across overlapping pages from every starting position', async () => {
  const songs = Array.from({ length: 205 }, (_, i) => song(String(i)));
  const pages = [
    { tracks: songs.slice(0, 100), next: vi.fn() },
    { tracks: songs.slice(99, 200), next: vi.fn() },
    { tracks: [...songs.slice(200), songs[0]!], next: null },
  ];
  const fetchMore = vi.fn().mockResolvedValueOnce(pages.slice(0, 2)).mockResolvedValueOnce(pages);
  const all = await collectPlaylist(pages.slice(0, 1), fetchMore, new AbortController().signal);
  expect(fetchMore).toHaveBeenCalledTimes(2);
  expect(all).toEqual(songs);
  const expected = new Set(songs.map((t) => t.videoId));
  for (let start = 0; start < all.length; start++) {
    const built = buildContextQueue([], -1, all, start, { type: 'playlist', title: 'Test' });
    const queue = shuffledStartingOrder(built.timeline, built.startIndex);
    expect(queue[0]?.track).toBe(all[start]);
    expect(queue).toHaveLength(expected.size);
    expect(new Set(queue.map((entry) => entry.track.videoId))).toEqual(expected);
  }
});

it('never returns a partial queue after a stalled request or cancellation', async () => {
  const initial = [{ tracks: [song('a')], next: vi.fn() }];
  const job = new AbortController();
  await expect(collectPlaylist(initial, async () => initial, job.signal)).rejects.toThrow('stalled');
  await expect(collectPlaylist(initial, async () => {
    job.abort();
    return [...initial, { tracks: [song('b')], next: null }];
  }, job.signal)).rejects.toThrow();
});
