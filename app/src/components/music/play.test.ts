import { describe, expect, it, vi } from 'vitest';
import type { MusicItem } from '@/data/music/types';

vi.mock('@/state/player', () => ({ usePlayer: {} }));
const { toTrack } = await import('./play');

const item = (kind: MusicItem['kind']) =>
  ({ kind, id: 'v1', title: 'T', artists: [], album: null, durationSec: 60, explicit: false, thumbnail: null }) as unknown as MusicItem;

describe('toTrack', () => {
  it('marks an episode as a podcast', () => {
    expect(toTrack(item('episode')).isPodcast).toBe(true);
  });

  it('leaves songs and videos alone', () => {
    expect(toTrack(item('song')).isPodcast).toBeUndefined();
    expect(toTrack(item('video')).isPodcast).toBeUndefined();
  });
});
