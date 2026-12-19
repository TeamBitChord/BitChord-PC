import { create } from 'zustand';
import { desktop } from '@/desktop';

export interface ScrobblingSettings {
  // Last.fm
  lastfmEnabled: boolean;
  lastfmUsername: string;
  lastfmSessionKey: string;
  lastfmApiKey: string;
  lastfmSecret: string;
  lastfmEndpoint: string; // empty = default https://ws.audioscrobbler.com/2.0/
  lastfmScrobbleEnabled: boolean;
  lastfmNowPlayingEnabled: boolean;
  lastfmPrimaryArtistOnly: boolean;

  // ListenBrainz
  listenBrainzEnabled: boolean;
  listenBrainzToken: string;
  listenBrainzPrimaryArtistOnly: boolean;

  // Resonance (self-hosted; the API key is kept by the OS keychain, not here)
  resonanceEnabled: boolean;
  resonanceServer: string;
  resonanceUsername: string;
  resonanceApiKey: string;
  resonancePrimaryArtistOnly: boolean;

  // Thresholds (shared, like mobile)
  scrobbleMinDuration: number; // seconds, default 30
  scrobbleDelayPercent: number; // 0..1, default 0.5
  scrobbleDelaySeconds: number; // default 180
}

const STORAGE_KEY = 'bitchord:scrobbling';

const DEFAULTS: ScrobblingSettings = {
  lastfmEnabled: false,
  lastfmUsername: '',
  lastfmSessionKey: '',
  lastfmApiKey: '',
  lastfmSecret: '',
  lastfmEndpoint: '',
  lastfmScrobbleEnabled: false,
  lastfmNowPlayingEnabled: false,
  lastfmPrimaryArtistOnly: false,
  listenBrainzEnabled: false,
  listenBrainzToken: '',
  listenBrainzPrimaryArtistOnly: false,
  resonanceEnabled: false,
  resonanceServer: '',
  resonanceUsername: '',
  resonanceApiKey: '',
  resonancePrimaryArtistOnly: false,
  scrobbleMinDuration: 30,
  scrobbleDelayPercent: 0.5,
  scrobbleDelaySeconds: 180,
};

function load(): ScrobblingSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<ScrobblingSettings>;
    // The Resonance key lives in the OS keychain (hydrateResonanceSecret), never
    // in localStorage; a key an older build left there is not read back.
    return { ...DEFAULTS, ...parsed, resonanceApiKey: '' };
  } catch {
    return { ...DEFAULTS };
  }
}

function persist(s: ScrobblingSettings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...s, resonanceApiKey: '' }));
  } catch {
    // ignore
  }
}

/** Where the Resonance API key is sealed by the desktop app (desktop/src/secrets.ts). */
const RESONANCE_SECRET = 'scrobbling.resonance.apiKey';

async function saveSecret(value: string) {
  try {
    await desktop?.secrets?.set(RESONANCE_SECRET, value);
  } catch (error) {
    console.warn('[scrobbling] could not save the Resonance key', error);
  }
}

/**
 * Reads the Resonance API key back from the OS keychain. Called once at start
 * (AppShell) before the scrobble manager begins; without a desktop secrets
 * bridge the key stays in memory for this session only.
 */
export async function hydrateResonanceSecret(): Promise<void> {
  try {
    const key = await desktop?.secrets?.get(RESONANCE_SECRET);
    if (typeof key === 'string' && key) useScrobblingSettings.setState({ resonanceApiKey: key });
  } catch (error) {
    console.warn('[scrobbling] could not read the Resonance key', error);
  }
}

interface ScrobblingState extends ScrobblingSettings {
  hydrate: (partial: Partial<ScrobblingSettings>) => void;
  setLastfmEnabled: (v: boolean) => void;
  setLastfmUsername: (v: string) => void;
  setLastfmSessionKey: (v: string) => void;
  setLastfmApiKey: (v: string) => void;
  setLastfmSecret: (v: string) => void;
  setLastfmEndpoint: (v: string) => void;
  setLastfmScrobbleEnabled: (v: boolean) => void;
  setLastfmNowPlayingEnabled: (v: boolean) => void;
  setLastfmPrimaryArtistOnly: (v: boolean) => void;
  setListenBrainzEnabled: (v: boolean) => void;
  setListenBrainzToken: (v: string) => void;
  setListenBrainzPrimaryArtistOnly: (v: boolean) => void;
  setResonanceEnabled: (v: boolean) => void;
  setResonanceServer: (v: string) => void;
  setResonanceUsername: (v: string) => void;
  setResonanceApiKey: (v: string) => void;
  setResonancePrimaryArtistOnly: (v: boolean) => void;
  resetResonance: () => void;
  setScrobbleMinDuration: (v: number) => void;
  setScrobbleDelayPercent: (v: number) => void;
  setScrobbleDelaySeconds: (v: number) => void;
  resetLastfm: () => void;
  resetListenBrainz: () => void;
}

export const useScrobblingSettings = create<ScrobblingState>((set, get) => ({
  ...load(),
  hydrate: (partial) => {
    set((s) => {
      const next = { ...s, ...partial };
      persist(next);
      return next;
    });
  },
  setLastfmEnabled: (v) => {
    set((s) => {
      const next = { ...s, lastfmEnabled: v };
      if (!v) {
        next.lastfmScrobbleEnabled = false;
        next.lastfmNowPlayingEnabled = false;
      }
      persist(next);
      return next;
    });
  },
  setLastfmUsername: (v) => {
    set((s) => {
      const next = { ...s, lastfmUsername: v };
      persist(next);
      return next;
    });
  },
  setLastfmSessionKey: (v) => {
    set((s) => {
      const next = { ...s, lastfmSessionKey: v };
      persist(next);
      return next;
    });
  },
  setLastfmApiKey: (v) => {
    set((s) => {
      const next = { ...s, lastfmApiKey: v };
      persist(next);
      return next;
    });
  },
  setLastfmSecret: (v) => {
    set((s) => {
      const next = { ...s, lastfmSecret: v };
      persist(next);
      return next;
    });
  },
  setLastfmEndpoint: (v) => {
    set((s) => {
      const next = { ...s, lastfmEndpoint: v };
      persist(next);
      return next;
    });
  },
  setLastfmScrobbleEnabled: (v) => {
    set((s) => {
      const next = { ...s, lastfmScrobbleEnabled: v };
      if (!v) next.lastfmNowPlayingEnabled = false;
      persist(next);
      return next;
    });
  },
  setLastfmNowPlayingEnabled: (v) => {
    set((s) => {
      const next = { ...s, lastfmNowPlayingEnabled: s.lastfmScrobbleEnabled ? v : false };
      persist(next);
      return next;
    });
  },
  setLastfmPrimaryArtistOnly: (v) => {
    set((s) => {
      const next = { ...s, lastfmPrimaryArtistOnly: v };
      persist(next);
      return next;
    });
  },
  setListenBrainzEnabled: (v) => {
    set((s) => {
      const next = { ...s, listenBrainzEnabled: v };
      persist(next);
      return next;
    });
  },
  setListenBrainzToken: (v) => {
    set((s) => {
      const next = { ...s, listenBrainzToken: v };
      persist(next);
      return next;
    });
  },
  setListenBrainzPrimaryArtistOnly: (v) => {
    set((s) => {
      const next = { ...s, listenBrainzPrimaryArtistOnly: v };
      persist(next);
      return next;
    });
  },
  setResonanceEnabled: (v) => {
    set((s) => {
      const next = { ...s, resonanceEnabled: v };
      persist(next);
      return next;
    });
  },
  setResonanceServer: (v) => {
    set((s) => {
      const next = { ...s, resonanceServer: v };
      persist(next);
      return next;
    });
  },
  setResonanceUsername: (v) => {
    set((s) => {
      const next = { ...s, resonanceUsername: v };
      persist(next);
      return next;
    });
  },
  setResonanceApiKey: (v) => {
    set((s) => {
      const next = { ...s, resonanceApiKey: v };
      persist(next);
      return next;
    });
    void saveSecret(v);
  },
  setResonancePrimaryArtistOnly: (v) => {
    set((s) => {
      const next = { ...s, resonancePrimaryArtistOnly: v };
      persist(next);
      return next;
    });
  },
  resetResonance: () => {
    set((s) => {
      const next = {
        ...s,
        resonanceEnabled: false,
        resonanceServer: '',
        resonanceUsername: '',
        resonanceApiKey: '',
        resonancePrimaryArtistOnly: false,
      };
      persist(next);
      return next;
    });
    void saveSecret('');
  },
  setScrobbleMinDuration: (v) => {
    set((s) => {
      const next = { ...s, scrobbleMinDuration: Math.max(0, Math.floor(v)) };
      persist(next);
      return next;
    });
  },
  setScrobbleDelayPercent: (v) => {
    set((s) => {
      const next = { ...s, scrobbleDelayPercent: Math.max(0.01, Math.min(1, v)) };
      persist(next);
      return next;
    });
  },
  setScrobbleDelaySeconds: (v) => {
    set((s) => {
      const next = { ...s, scrobbleDelaySeconds: Math.max(1, Math.floor(v)) };
      persist(next);
      return next;
    });
  },
  resetLastfm: () => {
    set((s) => {
      const next: ScrobblingState = {
        ...s,
        lastfmEnabled: false,
        lastfmUsername: '',
        lastfmSessionKey: '',
        lastfmScrobbleEnabled: false,
        lastfmNowPlayingEnabled: false,
      };
      persist(next);
      return next;
    });
  },
  resetListenBrainz: () => {
    set((s) => {
      const next = { ...s, listenBrainzEnabled: false, listenBrainzToken: '' };
      persist(next);
      return next;
    });
  },
}));

export function getScrobblingSettings(): ScrobblingSettings {
  const s = useScrobblingSettings.getState();
  return {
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
    resonanceApiKey: s.resonanceApiKey,
    resonancePrimaryArtistOnly: s.resonancePrimaryArtistOnly,
    scrobbleMinDuration: s.scrobbleMinDuration,
    scrobbleDelayPercent: s.scrobbleDelayPercent,
    scrobbleDelaySeconds: s.scrobbleDelaySeconds,
  };
}
