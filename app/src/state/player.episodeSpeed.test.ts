// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest';
import type { Track } from '@/data/music/types';
import { extensionQueryKey } from '@/extension/useExtension';
import { queryClient } from '@/lib/queryClient';
import { getAudio, setPartyHooks, syncPartyMixing, usePlayer } from './player';

vi.mock('@/playback/youtube/videoDeck', () => ({ followVideo: () => {} }));
vi.mock('@/playback/youtube/engine', () => ({
  YouTubeEngine: class {
    load = async (videoId: string) => ({ videoId, title: '', author: '', durationSec: 60, thumbnails: [], client: '', format: '', stream: {}, loudnessDb: null });
    stop = async () => {};
    warm = async () => {};
    isExclusiveActive = () => false;
  },
}));

it('plays an episode at its show’s speed, and back at 1x once in a party', async () => {
  queryClient.setQueryData(extensionQueryKey, { info: { capabilities: ['yt'] } });
  localStorage.setItem('bitchord:showSpeed', '{"the daily":1.5}');
  usePlayer.setState({ autoplay: false });
  const episode = { videoId: 'ep1', title: 'Episode', artists: [{ name: 'The Daily', id: null }], isPodcast: true } as unknown as Track;
  usePlayer.getState().playTrack(episode, { title: 'Episode', type: 'other' });
  await vi.waitFor(() => expect(usePlayer.getState().episodeSpeed).toBe(1.5));
  expect(getAudio()?.playbackRate).toBe(1.5);

  setPartyHooks({ onIntent: () => {}, shouldDeferPlay: () => false, onLockedTransport: () => false, inParty: () => true });
  syncPartyMixing();
  expect(getAudio()?.playbackRate).toBe(1);
  expect(usePlayer.getState().episodeSpeed).toBeNull();
});
