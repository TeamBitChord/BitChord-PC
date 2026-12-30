// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '@/data/music/types';
import type { LoadedTrack } from '@/playback/youtube/engine';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

class FakeAudio {
  currentTime = 0;
  duration = 200;
  paused = true;
  muted = false;
  volume = 1;
  playbackRate = 1;
  readyState = 4;
  buffered = { length: 0 };
  src = '';
  private listeners = new Map<string, Set<(event: unknown) => void>>();

  play = vi.fn(async () => {
    this.paused = false;
    this.emit('playing');
  });

  pause = vi.fn(() => {
    const wasPaused = this.paused;
    this.paused = true;
    if (!wasPaused) this.emit('pause');
  });

  load = vi.fn();
  removeAttribute = vi.fn();
  addEventListener = (event: string, listener: (payload: unknown) => void) => {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event)!.add(listener);
  };
  removeEventListener = (event: string, listener: (payload: unknown) => void) => {
    this.listeners.get(event)?.delete(listener);
  };
  dispatchEvent = (event: Event) => {
    this.emit(event.type, event);
    return true;
  };
  emit(event: string, payload?: unknown) {
    for (const listener of this.listeners.get(event) ?? []) listener(payload ?? { type: event });
  }
}

const h = vi.hoisted(() => {
  const engines: FakeEngine[] = [];
  let loadImpl: (engine: FakeEngine, videoId: string, options: Record<string, unknown>) => Promise<LoadedTrack>;

  class FakeEngine {
    audio: FakeAudio;
    loading = false;
    generation = 0;
    loadCalls: string[] = [];
    interrupt = vi.fn(() => {
      this.generation++;
      this.loading = false;
      this.audio.pause();
      this.audio.muted = true;
    });
    stop = vi.fn(() => {
      this.generation++;
      this.loading = false;
      this.audio.pause();
      return Promise.resolve();
    });
    constructor(audio: FakeAudio) {
      this.audio = audio;
      engines.push(this);
    }
    warm = vi.fn(async () => {});
    isLoading() {
      return this.loading;
    }
    isExclusiveActive() {
      return false;
    }
    isPaused() {
      return this.audio.paused;
    }
    currentTimeSec() {
      return this.audio.currentTime;
    }
    durationSec() {
      return this.audio.duration;
    }
    async load(videoId: string, options: Record<string, unknown>) {
      this.loadCalls.push(videoId);
      this.loading = true;
      const track = await loadImpl(this, videoId, options);
      this.loading = false;
      if (options.autoplay !== false) {
        this.audio.muted = false;
        await this.audio.play();
      }
      return track;
    }
    promotePrefetched() {}
    playControl() {
      return this.audio.play();
    }
    pauseControl() {
      this.audio.pause();
    }
    seekControl(seconds: number) {
      this.audio.currentTime = seconds;
    }
    async upgradeNow() {
      return null;
    }
    revertToOriginal() {
      return false;
    }
    syncExclusiveSnapshot() {}
    clearExclusiveSession() {}
  }

  return {
    engines,
    FakeEngine,
    setLoadImpl: (fn: typeof loadImpl) => {
      loadImpl = fn;
    },
  };
});

vi.mock('@/playback/youtube/engine', () => ({
  YouTubeEngine: h.FakeEngine,
}));

vi.mock('@/playback/youtube/videoDeck', () => ({
  followVideo: vi.fn(async () => {}),
}));

vi.mock('@/addons/resolve', () => ({
  warmAddonSearch: vi.fn(),
  addonStreamFor: vi.fn(async () => null),
  clearAddonLookups: vi.fn(),
  isAddonKey: (key: string) => key.startsWith('src:'),
  streamForKey: vi.fn(async () => null),
}));

vi.mock('@/desktop', () => ({
  desktop: {},
  exclusiveDevicesKey: ['exclusive', 'devices'],
  getCachedDesktopSettings: () => null,
  isBitPerfectEligibleDevice: () => false,
}));

vi.mock('@/config', () => ({
  config: { desktop: false, chromiumExtensionId: 'ext' },
}));

vi.mock('@/extension/useExtension', () => ({
  extensionQueryKey: ['extension', 'detect'],
  useExtension: () => ({ state: 'present', extension: { info: { capabilities: ['yt'] } } }),
}));

vi.stubGlobal('Audio', class extends FakeAudio {});

const { queryClient } = await import('@/lib/queryClient');
const { extensionQueryKey } = await import('@/extension/useExtension');
const { usePlayer, getAudio } = await import('./player');

function makeTrack(videoId: string): Track {
  return {
    videoId,
    title: `Song ${videoId}`,
    artists: [{ id: 'artist-1', name: 'Artist' }],
    album: null,
    durationSec: 200,
    explicit: false,
    thumbnail: null,
    index: null,
    plays: null,
  };
}

function loaded(videoId: string): LoadedTrack {
  return {
    videoId,
    title: `Song ${videoId}`,
    author: 'Artist',
    durationSec: 200,
    thumbnails: [],
    client: 'VISIONOS',
    addon: null,
    format: '251 opus 140kbps',
    stream: { codec: 'Opus', itag: '251', bitrateKbps: 140, sampleRateHz: 48000, channels: 2, mode: 'direct' },
    loudnessDb: null,
  };
}

async function flush() {
  for (let i = 0; i < 12; i++) await Promise.resolve();
}

async function waitForLoad(videoId: string) {
  await vi.waitFor(() => {
    expect(h.engines.some((engine) => engine.loadCalls.includes(videoId))).toBe(true);
  });
}

const source = { title: 'Test', type: 'other' as const };

beforeEach(() => {
  localStorage.clear();
  queryClient.clear();
  for (const engine of h.engines) {
    engine.interrupt.mockClear();
    engine.stop.mockClear();
    engine.loadCalls = [];
    engine.audio.paused = true;
    engine.audio.muted = false;
    engine.audio.currentTime = 0;
    engine.audio.play.mockClear();
    engine.audio.pause.mockClear();
  }
  queryClient.setQueryData(extensionQueryKey, {
    info: { version: '1.0.0', capabilities: ['yt'] },
    transport: 'direct',
  });
  usePlayer.setState({
    queue: [],
    index: -1,
    nowPlaying: null,
    status: 'idle',
    error: null,
    autoplay: false,
    preferMusicOnly: false,
    automix: false,
    crossfadeSec: 0,
    repeat: 'off',
    shuffle: false,
    instantSongSwitch: true,
  });
});

describe('Instant Song Switch', () => {
  it('stops the current song immediately and switches state before the new stream resolves', async () => {
    const loadA = deferred<LoadedTrack>();
    const loadB = deferred<LoadedTrack>();
    h.setLoadImpl((engine, videoId) => {
      if (videoId === 'track-a') return loadA.promise;
      if (videoId === 'track-b') return loadB.promise;
      throw new Error(`unexpected track ${videoId}`);
    });

    usePlayer.getState().playTrack(makeTrack('track-a'), source);
    await waitForLoad('track-a');
    expect(usePlayer.getState().nowPlaying?.videoId).toBe('track-a');
    expect(usePlayer.getState().status).toBe('loading');

    const engineA = h.engines[0]!;
    loadA.resolve(loaded('track-a'));
    await flush();
    expect(usePlayer.getState().status).toBe('playing');
    const audioA = getAudio()!;
    expect(audioA.paused).toBe(false);
    engineA.interrupt.mockClear();

    usePlayer.getState().playTrack(makeTrack('track-b'), source);

    // Switched immediately, before the new stream resolved.
    expect(usePlayer.getState().nowPlaying?.videoId).toBe('track-b');
    expect(usePlayer.getState().status).toBe('loading');
    expect(engineA.interrupt).toHaveBeenCalledTimes(1);
    expect(audioA.paused).toBe(true);
    expect(audioA.muted).toBe(true);
    // Stale events from the old audio must not change the new track's state or queue.
    audioA.dispatchEvent(new Event('ended'));
    expect(usePlayer.getState().status).toBe('loading');
    expect(usePlayer.getState().nowPlaying?.videoId).toBe('track-b');

    await waitForLoad('track-b');
    loadB.resolve(loaded('track-b'));
    await flush();
    expect(usePlayer.getState().nowPlaying?.videoId).toBe('track-b');
    expect(usePlayer.getState().status).toBe('playing');
    expect(usePlayer.getState().error).toBeNull();
  });

  it('handles resolution failure gracefully after switching and recovers on the next pick', async () => {
    const loadA = deferred<LoadedTrack>();
    const loadB = deferred<LoadedTrack>();
    const loadC = deferred<LoadedTrack>();
    h.setLoadImpl((_engine, videoId) => {
      if (videoId === 'track-a') return loadA.promise;
      if (videoId === 'track-b') return loadB.promise;
      if (videoId === 'track-c') return loadC.promise;
      throw new Error(`unexpected track ${videoId}`);
    });

    usePlayer.getState().playTrack(makeTrack('track-a'), source);
    await waitForLoad('track-a');
    loadA.resolve(loaded('track-a'));
    await flush();
    const audioA = getAudio()!;
    expect(usePlayer.getState().status).toBe('playing');

    usePlayer.getState().playTrack(makeTrack('track-b'), source);
    expect(usePlayer.getState().status).toBe('loading');
    expect(audioA.paused).toBe(true);

    await waitForLoad('track-b');
    loadB.reject(new Error('stream unavailable'));
    await flush();

    expect(usePlayer.getState().status).toBe('error');
    expect(usePlayer.getState().error).toContain('stream unavailable');
    expect(usePlayer.getState().nowPlaying?.videoId).toBe('track-b');
    expect(usePlayer.getState().queue[0]?.track.videoId).toBe('track-b');
    expect(audioA.paused).toBe(true);

    usePlayer.getState().playTrack(makeTrack('track-c'), source);
    expect(usePlayer.getState().status).toBe('loading');
    expect(usePlayer.getState().error).toBeNull();
    await waitForLoad('track-c');
    loadC.resolve(loaded('track-c'));
    await flush();
    expect(usePlayer.getState().status).toBe('playing');
    expect(usePlayer.getState().nowPlaying?.videoId).toBe('track-c');
  });

  it('applies to album/list track clicks too', async () => {
    const loadA = deferred<LoadedTrack>();
    const loadB = deferred<LoadedTrack>();
    h.setLoadImpl((_engine, videoId) => {
      if (videoId === 'track-a') return loadA.promise;
      if (videoId === 'track-b') return loadB.promise;
      throw new Error(`unexpected track ${videoId}`);
    });

    usePlayer.getState().playTrack(makeTrack('track-a'), source);
    await waitForLoad('track-a');
    loadA.resolve(loaded('track-a'));
    await flush();
    const engineA = h.engines[0]!;
    const audioA = getAudio()!;
    engineA.interrupt.mockClear();

    usePlayer.getState().playTracks([makeTrack('track-b'), makeTrack('track-c')], 0, { title: 'Album', type: 'album' });
    expect(usePlayer.getState().queue.map((entry) => entry.track.videoId)).toEqual(['track-b', 'track-c']);
    expect(usePlayer.getState().nowPlaying?.videoId).toBe('track-b');
    expect(engineA.interrupt).toHaveBeenCalledTimes(1);
    expect(audioA.paused).toBe(true);

    await waitForLoad('track-b');
    loadB.resolve(loaded('track-b'));
    await flush();
    expect(usePlayer.getState().status).toBe('playing');
  });

  it('does not leave the deck suppressed if another pick starts or the setting is turned off mid-load', async () => {
    const loadA = deferred<LoadedTrack>();
    const loadB = deferred<LoadedTrack>();
    const loadC = deferred<LoadedTrack>();
    h.setLoadImpl((_engine, videoId) => {
      if (videoId === 'track-a') return loadA.promise;
      if (videoId === 'track-b') return loadB.promise;
      if (videoId === 'track-c') return loadC.promise;
      throw new Error(`unexpected track ${videoId}`);
    });

    usePlayer.getState().playTrack(makeTrack('track-a'), source);
    await waitForLoad('track-a');
    loadA.resolve(loaded('track-a'));
    await flush();
    const audioA = getAudio()!;

    usePlayer.getState().playTrack(makeTrack('track-b'), source);
    expect(usePlayer.getState().status).toBe('loading');
    await waitForLoad('track-b');
    // User turns the setting off and picks another song while track-b is still resolving.
    usePlayer.setState({ instantSongSwitch: false });
    usePlayer.getState().playTrack(makeTrack('track-c'), source);
    await waitForLoad('track-c');
    loadC.resolve(loaded('track-c'));
    await flush();

    expect(usePlayer.getState().status).toBe('playing');
    expect(usePlayer.getState().nowPlaying?.videoId).toBe('track-c');
    expect(audioA.paused).toBe(false);

    // Stale resolve/reject from the superseded switch must be ignored.
    loadB.reject(new Error('late failure'));
    await flush();
    expect(usePlayer.getState().status).toBe('playing');
    expect(usePlayer.getState().error).toBeNull();
  });

  it('keeps the previous song playing while loading when Instant Song Switch is off', async () => {
    usePlayer.setState({ instantSongSwitch: false });
    const loadA = deferred<LoadedTrack>();
    const loadB = deferred<LoadedTrack>();
    h.setLoadImpl((_engine, videoId) => {
      if (videoId === 'track-a') return loadA.promise;
      if (videoId === 'track-b') return loadB.promise;
      throw new Error(`unexpected track ${videoId}`);
    });

    usePlayer.getState().playTrack(makeTrack('track-a'), source);
    await waitForLoad('track-a');
    loadA.resolve(loaded('track-a'));
    await flush();
    const engineA = h.engines[0]!;
    const audioA = getAudio()!;
    expect(audioA.paused).toBe(false);
    engineA.interrupt.mockClear();

    usePlayer.getState().playTrack(makeTrack('track-b'), source);
    expect(usePlayer.getState().nowPlaying?.videoId).toBe('track-b');
    expect(usePlayer.getState().status).toBe('loading');
    expect(engineA.interrupt).not.toHaveBeenCalled();
    expect(audioA.paused).toBe(false);

    await waitForLoad('track-b');
    loadB.resolve(loaded('track-b'));
    await flush();
    expect(usePlayer.getState().status).toBe('playing');
    expect(usePlayer.getState().nowPlaying?.videoId).toBe('track-b');
  });
});
