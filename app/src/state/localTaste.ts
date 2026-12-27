/**
 * This app's own listening taste: what the listener plays here, tallied by
 * artist and remembered as songs. Top Picks uses it as a second opinion beside
 * YouTube Music history, as the seed for a personal station when there is no
 * Supermix, and as the only signal when signed out.
 *
 * Plays are recorded from [usePlayer] so every track that starts counts, and
 * the tallies persist in localStorage under [bitchord:local-taste].
 */

import { create } from 'zustand';
import { usePlayer } from '@/state/player';
import type { ArtistRef, Track } from '@/data/music/types';
import { normalizedArtistName } from '@/lib/artistCredits';

/** One artist the listener has played, with how many times and a channel id. */
export interface TasteArtist {
  name: string;
  /** Channel id (UC…), when YouTube links the name — what a card needs to open a page. */
  id: string | null;
  plays: number;
}

/** A track the listener has played here, kept for station seeds and affinity. */
export interface TasteSong {
  videoId: string;
  title: string;
  artist: string;
  artists: ArtistRef[];
  thumbnail?: string | null;
  durationSec?: number | null;
  album?: { name: string; id: string | null } | null;
  explicit?: boolean;
  video?: boolean;
}

/** The listener's taste, tallied from plays. */
export interface LocalTaste {
  artists: TasteArtist[];
  /** The most recent songs played here, newest first. */
  songs: TasteSong[];
  /** Genres the listener's plays suggest — empty unless a source supplies them. */
  genres: string[];
  /** Play counts by artist channel, capped so one binge can't take over. */
  artistPlays: Record<string, number>;
}

const PLAYS_CAP = 50;
const SONGS_CAP = 20;
const KEY = 'bitchord:local-taste';

type Saved = {
  artists?: { name: string; id: string | null; plays: number }[];
  songs?: TasteSong[];
  genres?: string[];
};

function artistKey(artist: ArtistRef): string {
  return (artist.id ?? normalizedArtistName(artist.name)).toLowerCase();
}

function tally(
  plays: Record<string, { name: string; id: string | null; count: number }>,
  songs: TasteSong[],
  genres: string[],
): LocalTaste {
  const artists = Object.values(plays)
    .map((a) => ({ name: a.name, id: a.id, plays: Math.min(a.count, PLAYS_CAP) }))
    .sort((a, b) => b.plays - a.plays || a.name.localeCompare(b.name));
  return {
    artists,
    songs: songs.slice(0, SONGS_CAP),
    genres: [...new Set(genres)].slice(0, 10),
    artistPlays: Object.fromEntries(artists.map((a) => [a.id ?? a.name, a.plays])),
  };
}

interface LocalTasteStore {
  taste: LocalTaste;
  /** Record that [track] started playing. */
  recordPlay: (track: Track) => void;
  /** Drop [videoId] from the taste (e.g. removed from history). */
  forget: (videoId: string) => void;
  /** Rebuild [taste] from a saved payload. */
  hydrate: (saved: unknown) => void;
}

let playCounts: Record<string, { name: string; id: string | null; count: number }> = {};
let playedSongs: TasteSong[] = [];
let genres: string[] = [];

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Saved;
    const map: Record<string, { name: string; id: string | null; count: number }> = {};
    for (const a of (raw.artists ?? [])) {
      const key = (a.id ?? normalizedArtistName(a.name)).toLowerCase();
      map[key] = { name: a.name, id: a.id, count: a.plays ?? 0 };
    }
    playCounts = map;
    playedSongs = Array.isArray(raw.songs) ? raw.songs.slice(0, SONGS_CAP) : [];
    genres = Array.isArray(raw.genres) ? raw.genres.filter((g): g is string => typeof g === 'string') : [];
  } catch {
    playCounts = {};
    playedSongs = [];
    genres = [];
  }
}

export const useLocalTaste = create<LocalTasteStore>()((set) => {
  load();
  const save = () => {
    try {
      localStorage.setItem(
        KEY,
        JSON.stringify({
          artists: Object.values(playCounts).map((a) => ({ name: a.name, id: a.id, plays: a.count })),
          songs: playedSongs.slice(0, SONGS_CAP),
          genres,
        }),
      );
    } catch {
      // Private mode or full storage: keep it in memory for the session.
    }
  };
  const recompute = () => set({ taste: tally(playCounts, playedSongs, genres) });

  return {
    taste: tally(playCounts, playedSongs, genres),
    recordPlay: (track) => {
      let changed = false;
      const credited = track.artists;
      for (const artist of credited) {
        if (!artist.name.trim()) continue;
        if (normalizedArtistName(artist.name) === 'various artists') continue;
        const key = artistKey(artist);
        const existing = playCounts[key];
        if (existing) {
          existing.count += 1;
          if (!existing.id && artist.id) existing.id = artist.id;
          changed = true;
        } else {
          playCounts[key] = { name: artist.name, id: artist.id, count: 1 };
          changed = true;
        }
      }
      if (track.videoId) {
        const song: TasteSong = {
          videoId: track.videoId,
          title: track.title,
          artist: credited.map((a) => a.name).join(', '),
          artists: credited.filter((a) => a.name.trim()),
          ...(track.thumbnail && { thumbnail: track.thumbnail }),
          durationSec: track.durationSec,
          album: track.album,
          explicit: track.explicit,
          video: track.video,
        };
        playedSongs = [song, ...playedSongs.filter((s) => s.videoId !== track.videoId)].slice(0, SONGS_CAP);
        changed = true;
      }
      if (changed) {
        save();
        recompute();
      }
    },
    forget: (videoId) => {
      const removed = playedSongs.find((s) => s.videoId === videoId);
      if (!removed) return;
      playedSongs = playedSongs.filter((s) => s.videoId !== videoId);
      for (const artist of removed.artists) {
        const key = artistKey(artist);
        const existing = playCounts[key];
        if (existing) {
          existing.count = Math.max(0, existing.count - 1);
          if (existing.count === 0) delete playCounts[key];
        }
      }
      save();
      recompute();
    },
    hydrate: (saved) => {
      if (!saved || typeof saved !== 'object') return;
      const s = saved as Saved;
      if (!Array.isArray(s.artists) && !Array.isArray(s.songs)) return;
      playCounts = {};
      for (const a of (s.artists ?? [])) {
        const key = (a.id ?? normalizedArtistName(a.name)).toLowerCase();
        playCounts[key] = { name: a.name, id: a.id, count: a.plays ?? 0 };
      }
      playedSongs = Array.isArray(s.songs) ? s.songs.slice(0, SONGS_CAP) : [];
      genres = Array.isArray(s.genres) ? s.genres.filter((g): g is string => typeof g === 'string') : [];
      save();
      recompute();
    },
  };
});

/** Hook: record every track the player starts as a taste signal, with its full artist metadata. */
export function startTasteReporting(): () => void {
  return usePlayer.subscribe((state, before) => {
    const np = state.nowPlaying;
    const bp = before.nowPlaying;
    if (!np || np.videoId === bp?.videoId) return;
    const entry = state.queue[state.index];
    const track: Track =
      entry && (entry.track.videoId === np.videoId || entry.aliasVideoIds?.includes(np.videoId))
        ? entry.track
        : {
            videoId: np.videoId,
            title: np.title,
            artists: [{ name: np.artist, id: null }],
            album: null,
            durationSec: np.durationSec,
            explicit: false,
            thumbnail: np.artworkUrl,
            index: null,
            plays: null,
          };
    useLocalTaste.getState().recordPlay(track);
  });
}
