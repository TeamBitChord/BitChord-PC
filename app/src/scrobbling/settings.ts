import { create } from 'zustand';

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
  scrobbleMinDuration: 30,
  scrobbleDelayPercent: 0.5,
  scrobbleDelaySeconds: 180,
};

function load(): ScrobblingSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<ScrobblingSettings>;
    return { ...DEFAULTS, ...parsed };
  } catch {
    return { ...DEFAULTS };
  }
}

function persist(s: ScrobblingSettings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    // ignore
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
    scrobbleMinDuration: s.scrobbleMinDuration,
    scrobbleDelayPercent: s.scrobbleDelayPercent,
    scrobbleDelaySeconds: s.scrobbleDelaySeconds,
  };
}
