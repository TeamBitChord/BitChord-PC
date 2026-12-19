import { getScrobblingSettings } from './settings';
import { isResonanceConfigured, resonanceDelivery, resonanceSubmitListen, resonanceSubmitPlayingNow } from './resonance';
import { lastfmScrobble, lastfmUpdateNowPlaying } from './lastfm';
import { listenbrainzSubmitListen, listenbrainzSubmitPlayingNow } from './listenbrainz';
import { getPlayhead, usePlayer } from '@/state/player';
import type { NowPlaying } from '@/state/player';

interface ScrobbleState {
  videoId: string;
  startedAtSec: number; // wall clock seconds when track started playing (for scrobble timestamp)
  deadlineMs: number | null; // when to scrobble (Date.now() + remaining)
  remainingMs: number; // remaining when paused
  timerId: ReturnType<typeof setTimeout> | null;
  scrobbled: boolean;
}

let state: ScrobbleState | null = null;

function clearTimer() {
  if (state?.timerId != null) {
    clearTimeout(state.timerId);
    state.timerId = null;
  }
  if (state) state.deadlineMs = null;
}

function primaryArtist(artist: string): string {
  const m = artist.split(/[;,]/)[0];
  return (m || artist).trim();
}

function buildArtistTrack(np: NowPlaying) {
  const settings = getScrobblingSettings();
  const artistRaw = np.artist || '';
  const lastfmArtist = settings.lastfmPrimaryArtistOnly ? primaryArtist(artistRaw) : artistRaw;
  const lbArtist = settings.listenBrainzPrimaryArtistOnly ? primaryArtist(artistRaw) : artistRaw;
  const resonanceArtist = settings.resonancePrimaryArtistOnly ? primaryArtist(artistRaw) : artistRaw;
  return { lastfmArtist, lbArtist, resonanceArtist, title: np.title || '', album: np.albumName ?? null, durationSec: np.durationSec > 0 ? np.durationSec : null };
}

const resonanceOn = () => {
  const settings = getScrobblingSettings();
  return settings.resonanceEnabled && isResonanceConfigured(settings);
};

/** One listen's retries, keyed by the track instance, so a duplicate cannot be sent. */
const resonanceRetries = new Map<string, ReturnType<typeof setTimeout>>();

function submitResonanceListen(np: NowPlaying, startedAtSec: number, attempt = 0) {
  const settings = getScrobblingSettings();
  if (!settings.resonanceEnabled || !isResonanceConfigured(settings)) return;
  const key = `${np.videoId}:${startedAtSec}`;
  const { resonanceArtist, title, album, durationSec } = buildArtistTrack(np);
  void resonanceSubmitListen(settings, {
    artist: resonanceArtist,
    track: title,
    album,
    durationSec,
    listenedAtSec: startedAtSec,
  }).then((status) => {
    const outcome = resonanceDelivery(status);
    if (outcome !== 'transient' || attempt >= 2) {
      resonanceRetries.delete(key);
      return;
    }
    // The server dedupes a listen, so re-sending after a lost answer is safe.
    const timer = setTimeout(() => {
      resonanceRetries.delete(key);
      submitResonanceListen(np, startedAtSec, attempt + 1);
    }, 5_000 * (attempt + 1));
    resonanceRetries.set(key, timer);
  });
}

async function sendNowPlaying(np: NowPlaying) {
  const settings = getScrobblingSettings();
  if (settings.lastfmEnabled && settings.lastfmScrobbleEnabled && settings.lastfmNowPlayingEnabled && settings.lastfmSessionKey && settings.lastfmApiKey && settings.lastfmSecret) {
    const { lastfmArtist, title, album, durationSec } = buildArtistTrack(np);
    try {
      await lastfmUpdateNowPlaying(settings, { artist: lastfmArtist, track: title, album, durationSec });
    } catch (e) {
      console.warn('[scrobbling] last.fm now playing failed', e);
    }
  }
  if (settings.listenBrainzEnabled && settings.listenBrainzToken) {
    const { lbArtist, title, album, durationSec } = buildArtistTrack(np);
    try {
      await listenbrainzSubmitPlayingNow(settings.listenBrainzToken, { artist: lbArtist, track: title, album, durationSec, positionSec: 0 });
    } catch (e) {
      console.warn('[scrobbling] listenbrainz playing_now failed', e);
    }
  }
  if (resonanceOn()) {
    const { resonanceArtist, title, album, durationSec } = buildArtistTrack(np);
    try {
      await resonanceSubmitPlayingNow(settings, {
        artist: resonanceArtist,
        track: title,
        album,
        durationSec,
        positionSec: getPlayhead()?.sec ?? 0,
      });
    } catch (e) {
      console.warn('[scrobbling] resonance now playing failed', e);
    }
  }
}

async function sendScrobble(np: NowPlaying, startedAtSec: number) {
  const settings = getScrobblingSettings();
  const { lastfmArtist, lbArtist, title, album, durationSec } = buildArtistTrack(np);
  if (settings.lastfmEnabled && settings.lastfmScrobbleEnabled && settings.lastfmSessionKey && settings.lastfmApiKey && settings.lastfmSecret) {
    try {
      await lastfmScrobble(settings, { artist: lastfmArtist, track: title, album, durationSec, timestampSec: startedAtSec });
    } catch (e) {
      console.warn('[scrobbling] last.fm scrobble failed', e);
    }
  }
  if (settings.listenBrainzEnabled && settings.listenBrainzToken) {
    try {
      await listenbrainzSubmitListen(settings.listenBrainzToken, { artist: lbArtist, track: title, album, durationSec, listenedAtSec: startedAtSec });
    } catch (e) {
      console.warn('[scrobbling] listenbrainz scrobble failed', e);
    }
  }
  submitResonanceListen(np, startedAtSec);
}

function startTimer(np: NowPlaying) {
  if (!state || state.scrobbled) return;
  const settings = getScrobblingSettings();
  const durationSec = np.durationSec > 0 ? np.durationSec : 0;
  if (durationSec <= settings.scrobbleMinDuration) return;

  let remaining = state.remainingMs;
  if (remaining <= 0) {
    const thresholdMs = Math.min(durationSec * 1000 * settings.scrobbleDelayPercent, settings.scrobbleDelaySeconds * 1000);
    remaining = thresholdMs;
  }
  if (remaining <= 0) {
    state.scrobbled = true;
    void sendScrobble(np, state.startedAtSec);
    return;
  }
  clearTimer();
  state.remainingMs = remaining;
  state.deadlineMs = Date.now() + remaining;
  state.timerId = setTimeout(() => {
    if (!state || state.scrobbled) return;
    state.scrobbled = true;
    state.timerId = null;
    state.deadlineMs = null;
    void sendScrobble(np, state.startedAtSec);
  }, remaining);
}

function pauseTimer() {
  if (!state || state.scrobbled || state.timerId == null || state.deadlineMs == null) return;
  const remaining = Math.max(0, state.deadlineMs - Date.now());
  clearTimer();
  state.remainingMs = remaining;
}

function onTrackStart(np: NowPlaying) {
  clearTimer();
  state = {
    videoId: np.videoId,
    startedAtSec: Math.floor(Date.now() / 1000),
    deadlineMs: null,
    remainingMs: 0,
    timerId: null,
    scrobbled: false,
  };
  void sendNowPlaying(np);
  startTimer(np);
}

let managerStarted = false;

export function initScrobbleManager() {
  // AppShell's effect can run twice (StrictMode, a remount); two listeners
  // would submit every listen twice.
  if (managerStarted) return;
  managerStarted = true;
  let prevVideoId: string | null = null;
  let prevStatus: string | null = null;

  usePlayer.subscribe((s) => {
    const np = s.nowPlaying;
    const status = s.status;

    if (np?.videoId !== prevVideoId) {
      prevVideoId = np?.videoId ?? null;
      prevStatus = status;
      if (np && status === 'playing') {
        onTrackStart(np);
      } else {
        clearTimer();
        state = null;
      }
      return;
    }

    if (status !== prevStatus) {
      const oldStatus = prevStatus;
      prevStatus = status;
      if (!np) {
        clearTimer();
        state = null;
        return;
      }
      if (status === 'playing') {
        if (!state || state.videoId !== np.videoId) {
          onTrackStart(np);
        } else if (state.scrobbled) {
          // already scrobbled this track instance
        } else {
          // resume
          startTimer(np);
        }
      } else if (status === 'paused' || status === 'buffering') {
        // pause timer on pause; buffering: treat as still playing in terms of time? usually pause timer
        if (status === 'paused') pauseTimer();
      } else if (status === 'idle' || status === 'error') {
        clearTimer();
        state = null;
      }
    }
  });
}
