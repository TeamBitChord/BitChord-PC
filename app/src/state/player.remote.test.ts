// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '@/data/music/types';
import { setRemoteHooks, usePlayer, type RemoteHooks } from './player';

const track = (videoId: string) => ({ videoId, title: videoId, artists: [], album: null, durationSec: 200, thumbnail: null }) as unknown as Track;

function mirror(): RemoteHooks {
  const hooks: RemoteHooks = {
    active: () => true,
    playTracks: () => true,
    togglePlay: vi.fn(),
    next: vi.fn(),
    previous: vi.fn(),
    seek: vi.fn(),
    jumpTo: vi.fn(),
    setVolume: vi.fn((volume: number) => usePlayer.setState({ volume })),
    toggleMute: vi.fn(),
    cycleRepeat: vi.fn(),
    toggleShuffle: vi.fn(),
    playhead: () => ({ sec: 10, paused: false }),
    shuffleForPhone: () => false,
  };
  setRemoteHooks(hooks);
  return hooks;
}

afterEach(() => setRemoteHooks(null));

describe('player while mirroring a phone', () => {
  it('leaves the mirrored queue alone: the phone owns it', () => {
    const queue = ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc'].map((id) => ({ track: track(id), tier: 'user' as const, source: null }));
    usePlayer.setState({ queue: queue as never, index: 0 });
    mirror();
    const { playNext, addToQueue, removeAt, move, clearUpNext } = usePlayer.getState();
    expect(playNext([track('ddddddddddd')])).toBe(false);
    expect(addToQueue([track('eeeeeeeeeee')])).toBe(false);
    removeAt(2);
    move(1, 2);
    clearUpNext();
    expect(usePlayer.getState().queue).toBe(queue);
  });
});
