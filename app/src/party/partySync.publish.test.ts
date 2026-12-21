// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { create } from 'zustand';
import { EMPTY_PLAYBACK, EMPTY_QUEUE, type PartyTrack } from './models';

/**
 * Issue #71: playback in a party keeps jumping backward.
 *
 * playTrack / playTracks / jumpTo / previous / startRadio call intent() right
 * after `void startAt(...)`, so publish() runs 120 ms later while the deck is
 * still resolving the new track. Until engine.load reaches Shaka's
 * player.load, the deck's <audio> element still holds the previous song:
 * its duration and currentTime are the old track's. publish() reads both and
 * sends setTrack(newTrack, oldPosition, durationMs = oldDuration).
 *
 * partyPositionMs() caps the party playhead at track.durationMs, so when the
 * new song is longer than the old one every device is pulled back to the old
 * song's length whenever it plays past it (and a manual seek past it is
 * yanked back), over and over.
 */

const OLD = { videoId: 'old-song', durationSec: 180 };
const NEW = { videoId: 'new-song', durationSec: 330 };

const trackOf = (t: { videoId: string; durationSec: number }) => ({
  videoId: t.videoId,
  title: t.videoId,
  artists: [{ id: null, name: 'Artist' }],
  album: null,
  durationSec: t.durationSec,
  explicit: false,
  thumbnail: null,
  index: null,
  plays: null,
});

// What the front deck's element holds right now.
const element = { currentTime: 150, duration: OLD.durationSec, seeking: false, paused: false };

const mockPlayerStore = create<{ queue: unknown[]; index: number; status: string }>(() => ({
  queue: [],
  index: 0,
  status: 'playing',
}));

// Cast, not annotated: a plain `= null` narrows to null and `hooks!` would be `never` to tsc.
let hooks = null as { onIntent(): void } | null;

vi.mock('@/state/player', () => ({
  usePlayer: mockPlayerStore,
  getAudio: () => element,
  getPlayhead: () => ({ sec: element.currentTime, paused: element.paused }),
  partyPlayer: { load: vi.fn(async () => {}), play: vi.fn(), pause: vi.fn(), seekTo: vi.fn(), setUpcoming: vi.fn() },
  setPartyHooks: (h: { onIntent(): void } | null) => {
    hooks = h;
  },
  syncPartyMixing: vi.fn(),
}));

const setTrack = vi.fn();
const partyTrack = (t: { videoId: string; durationSec: number }): PartyTrack => ({
  videoId: t.videoId,
  title: t.videoId,
  artist: 'Artist',
  thumbnailUrl: null,
  durationMs: t.durationSec * 1000,
  fromAutoplay: false,
});

const usePartyStore = create(() => ({
  code: 'PARTY1' as string | null,
  you: null,
  members: [],
  maxMembers: 5,
  hostOnlyControl: false,
  playback: { ...EMPTY_PLAYBACK },
  queue: { ...EMPTY_QUEUE },
  connection: 'live' as const,
  clockSynced: true,
  roundTripMs: 20,
  error: null,
  activity: [],
  awaitingStart: false,
}));

vi.mock('./listenTogether', () => ({
  useParty: usePartyStore,
  controlsLocked: () => false,
  msUntilStart: () => 0,
  party: {
    play: vi.fn(),
    pause: vi.fn(),
    seek: vi.fn(),
    setTrack: (...args: unknown[]) => setTrack(...args),
    setQueue: vi.fn(),
    queueMove: vi.fn(),
    queueAdd: vi.fn(),
  },
  partyPositionMs: () => 150_000,
}));

const { startPartySync } = await import('./partySync');

describe('partySync publish while a new track is still loading (#71)', () => {
  let stop: (() => void) | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    setTrack.mockReset();
    Object.assign(element, { currentTime: 150, duration: OLD.durationSec, seeking: false, paused: false });
    usePartyStore.setState({
      code: 'PARTY1',
      playback: { ...EMPTY_PLAYBACK, seq: 1, isPlaying: true, positionMs: 0, anchorMs: 1_000, track: partyTrack(OLD) },
      queue: { seq: 1, index: 0, items: [partyTrack(OLD)] },
    });
    // The listener picked NEW while OLD plays at 2:30: startAt has moved the index and set 'loading'.
    mockPlayerStore.setState({
      queue: [
        { entryId: 'e1', tier: 'user', track: trackOf(OLD) },
        { entryId: 'e2', tier: 'user', track: trackOf(NEW) },
      ],
      index: 1,
      status: 'loading',
    });
  });

  afterEach(() => {
    stop?.();
    stop = null;
    usePartyStore.setState({ code: null, playback: { ...EMPTY_PLAYBACK } });
    vi.useRealTimers();
  });

  it("never announces the new track with the previous track's length or position", async () => {
    stop = startPartySync();
    hooks!.onIntent();

    // The debounced publish fires while the deck still holds the old song.
    await vi.advanceTimersByTimeAsync(150);

    // The load lands: the element now holds NEW from its start.
    Object.assign(element, { currentTime: 0.3, duration: NEW.durationSec });
    mockPlayerStore.setState({ status: 'playing' });
    await vi.advanceTimersByTimeAsync(1_000);

    expect(setTrack).toHaveBeenCalled();
    for (const [track, positionMs] of setTrack.mock.calls as [PartyTrack, number, boolean][]) {
      expect(track.videoId).toBe(NEW.videoId);
      // Shorter than the song: partyPositionMs() would cap there and drag every device back to it.
      expect(track.durationMs).not.toBe(OLD.durationSec * 1000);
      expect(track.durationMs === null || track.durationMs >= NEW.durationSec * 1000 - 1_000).toBe(true);
      // The new song starts at its beginning, not at the old song's 2:30.
      expect(positionMs).toBeLessThan(5_000);
    }
  });

  it("holds the party's old track off while waiting, and gives up on a stuck load with the row's figures", async () => {
    const { partyPlayer } = await import('@/state/player');
    vi.mocked(partyPlayer.load).mockClear();
    stop = startPartySync();
    hooks!.onIntent();

    // Waiting on the load: nothing announced, and reconcile doesn't reload the party's old song.
    await vi.advanceTimersByTimeAsync(5_000);
    expect(setTrack).not.toHaveBeenCalled();
    expect(partyPlayer.load).not.toHaveBeenCalled();

    // The load never lands: the pick still goes out, from its start, with the length its row gave.
    await vi.advanceTimersByTimeAsync(6_000);
    expect(setTrack).toHaveBeenCalledTimes(1);
    const [track, positionMs] = setTrack.mock.calls[0] as [PartyTrack, number, boolean];
    expect(track.videoId).toBe(NEW.videoId);
    expect(track.durationMs).toBe(NEW.durationSec * 1000);
    expect(positionMs).toBe(0);
  });
});
