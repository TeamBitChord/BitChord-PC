import { desktop } from './desktop';
import { usePlayer } from './state/player';
import { useHistorySettings } from './playback/historyReporting';
import { useSpotifySettings } from './data/spotify/canvas';
import { isMotionQuality, useAppleSettings } from './data/apple/motionArt';
import { useArtistSignatureSettings } from './data/artistSignature';
import { orderedSources, type LyricsSourceId } from './lyrics/sources';
import { useLyricsSettings } from './lyrics/settings';
import { useScrobblingSettings } from './scrobbling/settings';

/**
 * Mirrors the web app's settings into the desktop app's config/settings.json
 * (inside the user's Music folder). Runs only in the desktop app.
 */
export function startConfigSync(): (() => void) | undefined {
  if (!desktop?.config) return;

  const cfg = desktop.config;

  const pushPlayer = () => {
    const s = usePlayer.getState();
    void cfg.set({
      player: {
        shuffle: s.shuffle,
        repeat: s.repeat,
        autoplay: s.autoplay,
        volume: s.volume,
        muted: s.muted,
        crossfadeSec: s.crossfadeSec,
        automix: s.automix,
        automixBars: s.automixBars,
        showNerdStats: s.showNerdStats,
        preferMusicOnly: s.preferMusicOnly,
        syncSong: s.syncSong,
      },
    });
  };
  pushPlayer();
  const unsubPlayer = usePlayer.subscribe(pushPlayer);

  const pushHistory = () => void cfg.set({ history: { share: useHistorySettings.getState().share } });
  pushHistory();
  const unsubHistory = useHistorySettings.subscribe(pushHistory);

  const pushSpotify = () => void cfg.set({ spotify: { canvas: useSpotifySettings.getState().canvas } });
  pushSpotify();
  const unsubSpotify = useSpotifySettings.subscribe(pushSpotify);

  const pushApple = () => {
    const s = useAppleSettings.getState();
    void cfg.set({ apple: { artistArt: s.artistArt, motion: s.motion, motionQuality: s.motionQuality } });
  };
  const unsubApple = useAppleSettings.subscribe(pushApple);

  const pushSignature = () => {
    const s = useArtistSignatureSettings.getState();
    void cfg.set({ signature: { enabled: s.enabled, apiUrl: s.apiUrl } });
  };
  const pushLyrics = () => {
    const s = useLyricsSettings.getState();
    void cfg.set({
      lyrics: {
        order: s.order,
        disabled: s.disabled,
        preferSyllables: s.preferSyllables,
        offsetMs: s.offsetMs,
      },
    });
  };
  const pushScrobbling = () => {
    const s = useScrobblingSettings.getState();
    void cfg.set({
      scrobbling: {
        lastfmEnabled: s.lastfmEnabled,
        lastfmUsername: s.lastfmUsername,
        lastfmSessionKey: s.lastfmSessionKey,
        lastfmApiKey: s.lastfmApiKey,
        lastfmSecret: s.lastfmSecret,
        lastfmEndpoint: s.lastfmEndpoint,
        lastfmScrobbleEnabled: s.lastfmScrobbleEnabled,
        lastfmNowPlayingEnabled: s.lastfmNowPlayingEnabled,
        lastfmPrimaryArtistOnly: s.lastfmPrimaryArtistOnly,
        listenBrainzEnabled: s.listenBrainzEnabled,
        listenBrainzToken: s.listenBrainzToken,
        listenBrainzPrimaryArtistOnly: s.listenBrainzPrimaryArtistOnly,
        resonanceEnabled: s.resonanceEnabled,
        resonanceServer: s.resonanceServer,
        resonanceUsername: s.resonanceUsername,
        resonancePrimaryArtistOnly: s.resonancePrimaryArtistOnly,
        scrobbleMinDuration: s.scrobbleMinDuration,
        scrobbleDelayPercent: s.scrobbleDelayPercent,
        scrobbleDelaySeconds: s.scrobbleDelaySeconds,
      },
    });
  };
  let cancelled = false;
  void cfg
    .get()
    .then((saved) => {
      if (cancelled) return;
      const apple = saved?.apple;
      if (apple && typeof apple === 'object') {
        const entry = apple as { artistArt?: unknown; motion?: unknown; motionQuality?: unknown };
        useAppleSettings.getState().hydrate({
          ...(typeof entry.artistArt === 'boolean' && { artistArt: entry.artistArt }),
          ...(typeof entry.motion === 'boolean' && { motion: entry.motion }),
          ...(isMotionQuality(entry.motionQuality) && { motionQuality: entry.motionQuality }),
        });
      } else {
        pushApple();
      }
      const sig = saved?.signature;
      if (sig && typeof sig === 'object') {
        const entry = sig as { enabled?: unknown; apiUrl?: unknown };
        useArtistSignatureSettings.getState().hydrate({
          ...(typeof entry.enabled === 'boolean' && { enabled: entry.enabled }),
          ...(typeof entry.apiUrl === 'string' && { apiUrl: entry.apiUrl }),
        });
      } else {
        pushSignature();
      }
      const lyrics = saved?.lyrics;
      if (lyrics && typeof lyrics === 'object') {
        const entry = lyrics as { order?: unknown; disabled?: unknown; preferSyllables?: unknown; offsetMs?: unknown };
        useLyricsSettings.getState().hydrate({
          ...(Array.isArray(entry.order) && {
            order: orderedSources(entry.order.filter((id): id is LyricsSourceId => typeof id === 'string')),
          }),
          ...(Array.isArray(entry.disabled) && {
            disabled: entry.disabled.filter((id): id is LyricsSourceId => typeof id === 'string'),
          }),
          ...(typeof entry.preferSyllables === 'boolean' && { preferSyllables: entry.preferSyllables }),
          ...(typeof entry.offsetMs === 'number' && Number.isFinite(entry.offsetMs) && { offsetMs: entry.offsetMs }),
        });
      } else {
        pushLyrics();
      }
      const scrob = saved?.scrobbling;
      if (scrob && typeof scrob === 'object') {
        const e = scrob as Record<string, unknown>;
        useScrobblingSettings.getState().hydrate({
          ...(typeof e.lastfmEnabled === 'boolean' && { lastfmEnabled: e.lastfmEnabled }),
          ...(typeof e.lastfmUsername === 'string' && { lastfmUsername: e.lastfmUsername }),
          ...(typeof e.lastfmSessionKey === 'string' && { lastfmSessionKey: e.lastfmSessionKey }),
          ...(typeof e.lastfmApiKey === 'string' && { lastfmApiKey: e.lastfmApiKey }),
          ...(typeof e.lastfmSecret === 'string' && { lastfmSecret: e.lastfmSecret }),
          ...(typeof e.lastfmEndpoint === 'string' && { lastfmEndpoint: e.lastfmEndpoint }),
          ...(typeof e.lastfmScrobbleEnabled === 'boolean' && { lastfmScrobbleEnabled: e.lastfmScrobbleEnabled }),
          ...(typeof e.lastfmNowPlayingEnabled === 'boolean' && { lastfmNowPlayingEnabled: e.lastfmNowPlayingEnabled }),
          ...(typeof e.lastfmPrimaryArtistOnly === 'boolean' && { lastfmPrimaryArtistOnly: e.lastfmPrimaryArtistOnly }),
          ...(typeof e.listenBrainzEnabled === 'boolean' && { listenBrainzEnabled: e.listenBrainzEnabled }),
          ...(typeof e.listenBrainzToken === 'string' && { listenBrainzToken: e.listenBrainzToken }),
          ...(typeof e.listenBrainzPrimaryArtistOnly === 'boolean' && { listenBrainzPrimaryArtistOnly: e.listenBrainzPrimaryArtistOnly }),
          ...(typeof e.resonanceEnabled === 'boolean' && { resonanceEnabled: e.resonanceEnabled }),
          ...(typeof e.resonanceServer === 'string' && { resonanceServer: e.resonanceServer }),
          ...(typeof e.resonanceUsername === 'string' && { resonanceUsername: e.resonanceUsername }),
          ...(typeof e.resonancePrimaryArtistOnly === 'boolean' && { resonancePrimaryArtistOnly: e.resonancePrimaryArtistOnly }),
          ...(typeof e.scrobbleMinDuration === 'number' && { scrobbleMinDuration: e.scrobbleMinDuration }),
          ...(typeof e.scrobbleDelayPercent === 'number' && { scrobbleDelayPercent: e.scrobbleDelayPercent }),
          ...(typeof e.scrobbleDelaySeconds === 'number' && { scrobbleDelaySeconds: e.scrobbleDelaySeconds }),
        });
      } else {
        pushScrobbling();
      }
    })
    .catch(() => {
      pushApple();
      pushSignature();
      pushLyrics();
      pushScrobbling();
    });
  const unsubSignature = useArtistSignatureSettings.subscribe(pushSignature);
  const unsubLyrics = useLyricsSettings.subscribe(pushLyrics);
  const unsubScrobbling = useScrobblingSettings.subscribe(pushScrobbling);

  return () => {
    cancelled = true;
    unsubPlayer();
    unsubHistory();
    unsubSpotify();
    unsubApple();
    unsubSignature();
    unsubLyrics();
    unsubScrobbling();
  };
}