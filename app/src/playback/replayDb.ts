import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { queryClient } from '@/lib/queryClient';

export interface PlayRecord {
  id?: number;
  videoId: string;
  title: string;
  artist: string;
  artworkUrl: string | null;
  playedAt: number;
  durationSec: number;
  listenedSec: number;
}

interface ReplaySchema extends DBSchema {
  plays: {
    key: number;
    value: PlayRecord;
    indexes: {
      'by-playedAt': number;
      'by-videoId': string;
    };
  };
}

const DB_NAME = 'bitchord-replay';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<ReplaySchema>> | null = null;

function getDb(): Promise<IDBPDatabase<ReplaySchema>> {
  dbPromise ??= openDB<ReplaySchema>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      const store = db.createObjectStore('plays', { keyPath: 'id', autoIncrement: true });
      store.createIndex('by-playedAt', 'playedAt');
      store.createIndex('by-videoId', 'videoId');
    },
  });
  return dbPromise;
}

export async function recordPlay(
  track: Omit<PlayRecord, 'id' | 'playedAt'>,
  playedAt = Date.now(),
): Promise<number> {
  const db = await getDb();
  const id = await db.add('plays', { ...track, playedAt });
  void queryClient.invalidateQueries({ queryKey: ['replay'] });
  return id;
}

export async function updatePlayDuration(id: number, listenedSec: number): Promise<void> {
  const db = await getDb();
  const existing = await db.get('plays', id);
  if (!existing || listenedSec <= existing.listenedSec) return;
  existing.listenedSec = listenedSec;
  await db.put('plays', existing);
  void queryClient.invalidateQueries({ queryKey: ['replay'] });
}

export async function getPlays(sinceMs?: number): Promise<PlayRecord[]> {
  const db = await getDb();
  const range = sinceMs !== undefined ? IDBKeyRange.lowerBound(sinceMs) : undefined;
  const rows = await db.getAllFromIndex('plays', 'by-playedAt', range);
  return rows.reverse();
}

export async function clearPlays(): Promise<void> {
  const db = await getDb();
  await db.clear('plays');
  void queryClient.invalidateQueries({ queryKey: ['replay'] });
}

export interface TopTrackStat {
  videoId: string;
  title: string;
  artist: string;
  artworkUrl: string | null;
  plays: number;
  listenedSec: number;
  durationSec: number;
}

export interface TopArtistStat {
  artist: string;
  artworkUrl: string | null;
  plays: number;
  listenedSec: number;
}

export interface ReplaySummary {
  totalPlays: number;
  totalListenedSec: number;
  uniqueTracks: number;
  topTracks: TopTrackStat[];
  topArtists: TopArtistStat[];
  recentPlays: PlayRecord[];
}

export function aggregateReplay(plays: PlayRecord[]): ReplaySummary {
  let totalListenedSec = 0;
  const trackMap = new Map<string, TopTrackStat>();
  const artistMap = new Map<string, TopArtistStat>();

  for (const p of plays) {
    totalListenedSec += p.listenedSec;
    const trackKey = p.videoId || `${p.title}\u0000${p.artist}`;
    const existingTrack = trackMap.get(trackKey);
    if (existingTrack) {
      existingTrack.plays += 1;
      existingTrack.listenedSec += p.listenedSec;
      if (!existingTrack.artworkUrl && p.artworkUrl) existingTrack.artworkUrl = p.artworkUrl;
    } else {
      trackMap.set(trackKey, {
        videoId: p.videoId,
        title: p.title,
        artist: p.artist,
        artworkUrl: p.artworkUrl,
        plays: 1,
        listenedSec: p.listenedSec,
        durationSec: p.durationSec,
      });
    }

    const artists = p.artist
      .split(',')
      .map((a) => a.trim())
      .filter(Boolean);
    for (const artistName of artists.length ? artists : ['Unknown Artist']) {
      const key = artistName.toLowerCase();
      const existingArtist = artistMap.get(key);
      if (existingArtist) {
        existingArtist.plays += 1;
        existingArtist.listenedSec += p.listenedSec;
        if (!existingArtist.artworkUrl && p.artworkUrl) existingArtist.artworkUrl = p.artworkUrl;
      } else {
        artistMap.set(key, {
          artist: artistName,
          artworkUrl: p.artworkUrl,
          plays: 1,
          listenedSec: p.listenedSec,
        });
      }
    }
  }

  const byCountThenTime = <T extends { plays: number; listenedSec: number }>(a: T, b: T) =>
    b.plays - a.plays || b.listenedSec - a.listenedSec;

  const topTracks = [...trackMap.values()].sort(byCountThenTime).slice(0, 10);
  const topArtists = [...artistMap.values()].sort(byCountThenTime).slice(0, 10);

  return {
    totalPlays: plays.length,
    totalListenedSec,
    uniqueTracks: trackMap.size,
    topTracks,
    topArtists,
    recentPlays: plays.slice(0, 25),
  };
}
