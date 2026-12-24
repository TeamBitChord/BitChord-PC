/**
 * This app's own listening taste: what the listener plays here, tallied by
 * artist. Top Picks uses it as a second opinion beside YouTube Music history,
 * and as the only signal when signed out.
 *
 * Plays are recorded from [usePlayer] so every track that starts counts, and
 * the tallies persist in localStorage under [bitchord:local-taste].
 */

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { usePlayer } from '@/state/player';
import type { ArtistRef } from '@/data/music/types';
import { normalizedArtistName } from '@/lib/artistCredits';

/** One artist the listener has played, with how many times and a channel id. */
export interface TasteArtist {
  name: string;
  /** Channel id (UC…), when YouTube links the name — what a card needs to open a page. */
  id: string | null;
  plays: number;
}

/** The listener's taste, tallied from plays. */
export interface LocalTaste {
  artists: TasteArtist[];
  /** Play counts by artist channel, capped so one binge can't take over. */
  artistPlays: Record<string, number>;
  /** Genres the listener's plays suggest — empty unless a source supplies them. */
  genres: string[];
}

const PLAYS_CAP = 50;
const KEY = 'bitchord:local-taste';

type Saved = {
  artists?: { name: string; id: string | null; plays: number }[];
  genres?: string[];
};

function artistKey(artist: ArtistRef): string {
  return (artist.id ?? normalizedArtistName(artist.name)).toLowerCase();
}

function tally(plays: Record<string, { name: string; id: string | null; count: number }>): LocalTaste {
  const artists = Object.values(plays)
    .map((a) => ({ name: a.name, id: a.id, plays: Math.min(a.count, PLAYS_CAP) }))
    .sort((a, b) => b.plays - a.plays || a.name.localeCompare(b.name));
  return { artists, artistPlays: Object.fromEntries(artists.map((a) => [a.id ?? a.name, a.plays])), genres: [] };
}

interface LocalTasteStore {
  taste: LocalTaste;
  /** Record that [track] started playing. */
  recordPlay: (track: { videoId: string; title: string; artists: ArtistRef[] }) => void;
  /** Drop [videoId] from the taste (e.g. removed from history). */
  forget: (videoId: string) => void;
  /** Rebuild [taste] from a saved payload. */
  hydrate: (saved: unknown) => void;
}

let playCounts: Record<string, { name: string; id: string | null; count: number }> = {};

function load(): Record<string, { name: string; id: string | null; count: number }> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Saved;
    const map: Record<string, { name: string; id: string | null; count: number }> = {};
    for (const a of (raw.artists ?? [])) {
      const key = (a.id ?? normalizedArtistName(a.name)).toLowerCase();
      map[key] = { name: a.name, id: a.id, count: a.plays ?? 0 };
    }
    return map;
  } catch {
    return {};
  }
}

export const useLocalTaste = create<LocalTasteStore>()((set, get) => {
  playCounts = load();
  const save = () => {
    try {
      localStorage.setItem(
        KEY,
        JSON.stringify({
          artists: Object.values(playCounts).map((a) => ({ name: a.name, id: a.id, plays: a.count })),
        }),
      );
    } catch {
      // Private mode or full storage: keep it in memory for the session.
    }
  };
  const recompute = () => set({ taste: tally(playCounts) });

  return {
    taste: tally(playCounts),
    recordPlay: (track) => {
      let changed = false;
      for (const artist of track.artists) {
        if (!artist.name.trim()) continue;
        if (normalizedArtistName(artist.name) === 'various artists') continue;
        const key = artistKey(artist);
        const existing = playCounts[key];
        if (existing) {
          existing.count += 1;
          changed = true;
        } else {
          playCounts[key] = { name: artist.name, id: artist.id, count: 1 };
          changed = true;
        }
      }
      if (changed) {
        save();
        recompute();
      }
    },
    forget: (videoId) => {
      // Tastes are keyed by artist, not track: nothing to forget per video yet.
      // Kept so a future "remove from history" can prune plays.
    },
    hydrate: (saved) => {
      if (saved && typeof saved === 'object') {
        const s = saved as Saved;
        if (Array.isArray(s.artists)) {
          playCounts = {};
          for (const a of s.artists) {
            const key = (a.id ?? normalizedArtistName(a.name)).toLowerCase();
            playCounts[key] = { name: a.name, id: a.id, count: a.plays ?? 0 };
          }
          save();
          recompute();
        }
      }
    },
  };
});

/** Hook: record every track the player starts as a taste signal. */
export function startTasteReporting(): () => void {
  return usePlayer.subscribe((state, before) => {
    const np = state.nowPlaying;
    const bp = before.nowPlaying;
    if (!np || np.videoId === bp?.videoId) return;
    useLocalTaste.getState().recordPlay({
      videoId: np.videoId,
      title: np.title,
      artists: [{ name: np.artist, id: null }],
    });
  });
}
