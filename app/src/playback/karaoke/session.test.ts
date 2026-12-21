// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { startKaraoke } from './session';
import { useKaraoke } from './store';
import { STRIDE } from './stems';

const mock = vi.hoisted(() => ({
  separate: vi.fn(), dispose: vi.fn(async () => {}), cpu: vi.fn(), post: vi.fn(),
  audio: { currentTime: 0, addEventListener: vi.fn() },
}));
vi.mock('@/desktop', () => ({ desktop: { karaoke: mock } }));
vi.mock('@/playback/automix/fetchAudio', () => ({ fetchTrackAudio: async () => ({ bytes: new ArrayBuffer(0) }) }));
vi.mock('@/state/player', () => ({
  karaokeRoute: async () => ({
    ctx: { sampleRate: 48000, audioWorklet: { addModule: async () => {} } },
    deck: { setInsert() {} }, audio: mock.audio,
  }),
  usePlayer: { getState: () => ({ deck: 0, nowPlaying: { videoId: 'song' }, queue: [], index: 0 }) },
}));

let stop: () => void;
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  mock.audio.currentTime = 0;
  useKaraoke.setState({ mode: 'enhanced', singable: 'song' });
  vi.stubGlobal('Worker', class { postMessage = mock.cpu; terminate() {} });
  vi.stubGlobal('AudioWorkletNode', class { port = { postMessage: mock.post }; disconnect() {} });
  vi.stubGlobal('OfflineAudioContext', class {
    async decodeAudioData() {
      return { numberOfChannels: 2, getChannelData: () => new Float32Array(4 * STRIDE) };
    }
  });
});
afterEach(() => {
  stop();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('falls back to the CPU worker when DirectML fails', async () => {
  mock.separate.mockRejectedValueOnce(new Error('device lost'));
  stop = startKaraoke();
  await vi.advanceTimersByTimeAsync(300);
  expect(useKaraoke.getState().fallback).toBe(true);
  expect(mock.dispose).toHaveBeenCalledOnce();
  expect(mock.cpu).toHaveBeenCalled();
});

it('ignores late results after seeking or stopping and processes one chunk at a time', async () => {
  const first = Promise.withResolvers<Float32Array>();
  const next = Promise.withResolvers<Float32Array>();
  mock.separate.mockReturnValueOnce(first.promise).mockReturnValueOnce(next.promise);
  stop = startKaraoke();
  await vi.advanceTimersByTimeAsync(600);
  expect(mock.separate).toHaveBeenCalledOnce();
  mock.audio.currentTime = 14;
  first.resolve(new Float32Array(2 * STRIDE));
  await vi.advanceTimersByTimeAsync(300);
  expect(mock.separate).toHaveBeenCalledTimes(2);
  stop();
  stop = () => {};
  next.resolve(new Float32Array(2 * STRIDE));
  await vi.advanceTimersByTimeAsync(300);
  expect(mock.post.mock.calls.some(([m]) => m.type === 'stem')).toBe(false);
  expect(mock.dispose).toHaveBeenCalledOnce();
});
