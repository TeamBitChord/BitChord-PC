/**
 * Home's "Top Picks for You": personalized recommendations built from what
 * the listener already tells YouTube Music, ported from the Android app's
 * `TopPicks` (BitChord #2204).
 *
 * Every card comes from data already to hand:
 *  - the listener's top artists are ranked from their listening history, with
 *    this app's own play counts as a second opinion and a decaying learned
 *    affinity as long memory;
 *  - the three top artists' landing pages supply the latest release, the
 *    Apple Music artist photos, related artists, and the header Mix/Shuffle
 *    queues;
 *  - YouTube's own Supermix, Discover Mix and New Release Mix come off the
 *    home feed, or the Mixed for you page when the feed hasn't carried them;
 *  - a mood is a fixed category id, so it costs nothing until tapped.
 *
 * A card with nothing behind it is left out rather than filled with a
 * placeholder. Station queues are fetched only when a card is played.
 */

import type { Mood } from '@/lib/moods';
import { normalizedArtistName } from '@/lib/artistCredits';
import { coreMoods, moodById, moodForHour, regionHints } from '@/lib/moods';
import { photoFor as defaultApplePhoto, photoSnapshot, seedPhotos, titlesOf } from './appleArtistPhotos';
import type { Track, WatchTarget } from './music/types';

export type { WatchTarget };

/** How many artists get a page fetched — and so a card. */
const ARTISTS = 3;
/** How far down the listener's chart those artists are drawn from. */
const ARTIST_POOL = 10;
/** How much of yesterday's affinity survives each build. */
const AFFINITY_DECAY = 0.6;
/** How heavily learned affinity tips the ranking over today's signals. */
const AFFINITY_WEIGHT = 1.5;
/** Affinity is a taste profile, not a history: keep only the strongest names. */
const AFFINITY_LIMIT = 200;
/** One artist's chart play count stops counting past this. */
const PLAYS_CAP = 50;
/** How many artists and picks are remembered for rotation. */
const RECENT_LIMIT = 60;
/** Below this, a filtered station would be over before it got going. */
const MIN_FILTERED_QUEUE = 12;
/** Station extras: mix queue plus random radios drawn from recent history. */
const SEED_POOL = 40;
const SEED_RADIOS = 3;
const STATION_FROM_MIX = 30;
const STATION_SIZE = 60;
/** Mood queues pull a few playlists from the best-matching shelf. */
const MOOD_PLAYLISTS = 3;
const MOOD_QUEUE = 60;
const RELATED_CANDIDATES = 4;
const PHOTO_LOOKUPS_AT_ONCE = 4;

const ARTIST_PREFIX = 'artist:';
const PICK_PREFIX = 'pick:';
const STORAGE_KEY = 'bitchord:top-picks-v4';

const YEAR = /\b(19|20)\d{2}\b/g;
const SINGLE = /\b(Single|EP)\b/;

/** The cards of Home's "Top Picks for You" row, in the order they're laid out. */
export type TopPickKind =
  | 'LATEST_RELEASE'
  | 'PERSONAL_STATION'
  | 'MOOD'
  | 'ARTIST_AND_SIMILAR'
  | 'FEATURED_ARTIST'
  | 'NEW_RELEASE_MIX'
  | 'DISCOVERY_STATION';

/** One card of the Top Picks row. */
export interface TopPick {
  kind: TopPickKind;
  /** The release, artist or mix name. Empty where the card names itself (stations, moods). */
  title: string;
  /** The line under the title: the release's artist, or the artists a mix is made of. */
  subtitle: string;
  /** The artist a card is billed under — "Featuring …", "… & Similar Artists". */
  artistName?: string;
  /** The artist's YouTube channel, on the artist cards. */
  artistBrowseId?: string;
  /** Pictures for the artwork: the release cover or the artist photo first,
   *  an artist-and-similar card follows it with up to two related artists. */
  images: string[];
  /** The page a tap opens, for a card that is a release rather than a station. */
  browseId?: string;
  /** The queue a tap starts, for a station. */
  watch?: WatchTarget;
  mood?: Mood;
  /** For a Discovery Station: track ids to leave out of the queue. */
  exclude: string[];
  /** Words that steer a mood station toward the listener's own scene. */
  hints: string[];
  /** Seed video id for station cards, resolved to a track at play time. */
  seedVideoId?: string;
}

/** What this app knows about the listener's taste without asking YouTube. */
export interface LocalTaste {
  artists: { name: string; id: string | null; plays: number }[];
  songs?: HistoryRow[];
  genres: string[];
  artistPlays: Record<string, number>;
}

/** What one build leaves behind for the next. */
export interface TopPicksBuild {
  picks: TopPick[];
  /** Artists the listener actually plays, decayed each build. */
  affinity: Record<string, number>;
  /** Artists and picks the last rows carried, so the next one rotates. */
  recent: string[];
}

/** A history row: a played track with its artists. */
export interface HistoryRow {
  videoId: string;
  title: string;
  artist: string;
  artists: { name: string; id: string | null }[];
  /** Artist channel id when the row has no per-artist breakdown. */
  artistId?: string | null;
  thumbnail?: string | null;
  durationSec?: number | null;
  album?: { name: string; id: string | null } | null;
  explicit?: boolean;
  video?: boolean;
}

/** One shelf as the feed hands it over, for mix detection. */
export interface FeedShelfItem {
  title: string;
  subtitle?: string;
  browseId?: string | null;
  thumbnail?: string | null;
}

export interface FeedShelf {
  title: string;
  items: FeedShelfItem[];
}

/** The artist landing page the builder needs. */
export interface ArtistPageLite {
  name: string;
  heroImage: string | null;
  topSongs: Track[];
  shelves: FeedShelf[];
  radio?: WatchTarget | null;
  shuffle?: WatchTarget | null;
  monthlyListenerCount?: string | null;
  subscriberCountText?: string | null;
}

/** What the builder needs from the outside: injectable so it can be tested. */
export interface TopPicksDeps {
  /** The listener's listening history, newest first. */
  history: () => Promise<HistoryRow[]>;
  /** The home feed's shelves, to spot mixes on. */
  homeShelves: () => Promise<FeedShelf[]>;
  /** Fallback "Mixed for you" page when the home feed has no mixes. */
  mixes?: () => Promise<FeedShelfItem[]>;
  /** An artist's landing page. */
  artistPage: (browseId: string) => Promise<ArtistPageLite | null>;
  /** Apple Music face photo for an artist, with their YouTube catalogue for proof. */
  applePhoto?: (name: string, catalogue: () => Iterable<string> | Promise<Iterable<string>>) => Promise<string | null>;
  /** The queue behind a watch target. */
  watchQueue?: (target: WatchTarget) => Promise<Track[]>;
  /** The playlist shelves behind a mood category. */
  moodGenreShelves?: (mood: Mood) => Promise<FeedShelf[]>;
  /** A playlist's tracks as audio, for a mood station. */
  playlistAsAudio?: (playlistId: string) => Promise<Track[]>;
  /** A playlist's tracks from its browse page, fallback for playlistAsAudio. */
  browseSongs?: (browseId: string) => Promise<Track[]>;
}

/** Convert a player/library track into a history row with full credit metadata. */
export function trackToHistoryRow(track: Track): HistoryRow {
  return {
    videoId: track.videoId,
    title: track.title,
    artist: track.artists.map((a) => a.name).join(', '),
    artists: track.artists,
    artistId: track.artists[0]?.id ?? null,
    thumbnail: track.thumbnail,
    durationSec: track.durationSec,
    album: track.album,
    explicit: track.explicit,
    video: track.video,
  };
}

/** Turn a history row back into a playable track (queue seeds). */
export function historyRowToTrack(row: HistoryRow): Track {
  return {
    videoId: row.videoId,
    title: row.title,
    artists: row.artists.length ? row.artists : [{ name: row.artist, id: row.artistId ?? null }],
    album: row.album ?? null,
    durationSec: row.durationSec ?? null,
    explicit: row.explicit ?? false,
    thumbnail: row.thumbnail ?? null,
    index: null,
    plays: null,
    video: row.video,
  };
}

/** One mix YouTube offers: Supermix, Discover Mix, New Release Mix. */
enum Mix {
  SUPERMIX = 'supermix',
  DISCOVER = 'discover',
  NEW_RELEASE = 'new release',
}

interface MixItem {
  title: string;
  subtitle?: string;
  browseId: string;
  thumbnail?: string | null;
}

/** A release shelf item on an artist's page. */
interface ArtistRelease {
  title: string;
  subtitle: string;
  browseId: string;
  thumbnail: string | null;
}

/** A related artist on an artist's page ("Fans might also like"). */
interface RelatedArtist {
  name: string;
  browseId: string;
}

/** A mapped artist page with what the builder needs. */
interface MappedArtist {
  name: string;
  browseId: string;
  heroImage: string | null;
  topSongs: Track[];
  shelves: FeedShelf[];
  releases: ArtistRelease[];
  related: RelatedArtist[];
  radio?: WatchTarget | null;
  shuffle?: WatchTarget | null;
  monthlyListenerCount?: string | null;
  subscriberCountText?: string | null;
}

/** A card's text: eyebrow line, title, subtitle. */
export interface CardText {
  eyebrow: string;
  title: string;
  subtitle: string;
}

/** The text the Top Picks shelf shows on a card, as on the phone. */
export function cardText(pick: TopPick, listenerName: string | null = null): CardText {
  const artist = pick.artistName ?? '';
  switch (pick.kind) {
    case 'LATEST_RELEASE':
      return { eyebrow: `New from ${artist}`, title: pick.title, subtitle: pick.subtitle };
    case 'PERSONAL_STATION':
      return {
        eyebrow: 'Made for You',
        title: listenerName?.split(' ')[0]?.trim()
          ? `${listenerName.split(' ')[0]!.trim()}’s Station`
          : 'Your Station',
        subtitle: '',
      };
    case 'MOOD':
      return { eyebrow: 'Mood for You', title: pick.mood?.label ?? pick.title, subtitle: pick.mood?.line ?? '' };
    case 'ARTIST_AND_SIMILAR':
      return { eyebrow: `Featuring ${artist}`, title: `${artist} & Similar Artists`, subtitle: '' };
    case 'FEATURED_ARTIST':
      return { eyebrow: `Featuring ${artist}`, title: pick.title, subtitle: pick.subtitle };
    case 'NEW_RELEASE_MIX':
      return { eyebrow: 'Made for You', title: pick.title, subtitle: pick.subtitle };
    case 'DISCOVERY_STATION':
      return { eyebrow: 'Made for You', title: 'Discovery Station', subtitle: '' };
  }
}

// ---- Pure ranking, affinity and rotation -------------------------------------

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(random() * (i + 1)));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** [count] of [ranked] at random, the higher an artist sits the likelier. */
export function weightedSample<T>(ranked: T[], count: number, random: () => number = Math.random): T[] {
  const pool = ranked.map((value, index) => ({ value, index }));
  const picked: T[] = [];
  while (picked.length < count && pool.length > 0) {
    const weights = pool.map(({ index }) => ranked.length - index);
    let roll = random() * weights.reduce((a, b) => a + b, 0);
    let at = 0;
    for (let i = 0; i < weights.length; i++) {
      roll -= weights[i]!;
      if (roll <= 0) { at = i; break; }
    }
    picked.push(pool.splice(at, 1)[0]!.value);
  }
  return picked;
}

/** [count] artists from [ranked], preferring names that were not on the previous row. */
export function selectArtists(
  ranked: { name: string; id: string | null }[],
  count: number,
  recent: Set<string>,
  random: () => number = Math.random,
): { name: string; id: string | null }[] {
  if (ranked.length === 0 || count <= 0) return [];
  const fresh = ranked.filter((a) => a.id != null && !recent.has(a.id));
  const stale = ranked.filter((a) => a.id != null && recent.has(a.id));
  const picked = weightedSample(fresh, count, random);
  if (picked.length < count) picked.push(...weightedSample(stale, count - picked.length, random));
  const seen = new Set<string>();
  return picked.filter((a) => a.id != null && !seen.has(a.id) && seen.add(a.id));
}

/** [cards] with one card per artist, first come first served. [preUsed] is the lead's artist. */
export function onePerArtist(cards: (TopPick | null)[], preUsed: Set<string> = new Set<string>()): TopPick[] {
  const used = new Set(preUsed);
  const kept: TopPick[] = [];
  for (const card of cards) {
    if (!card) continue;
    const artist = card.artistName ? normalizedArtistName(card.artistName) : null;
    if (artist == null || !used.has(artist)) {
      if (artist) used.add(artist);
      kept.push(card);
    }
  }
  return kept;
}

export function pickSignature(kind: TopPickKind, artist: string, title: string): string {
  return `${PICK_PREFIX}${kind}:${normalizedArtistName(artist)}:${title.trim().toLowerCase()}`;
}

function recentAfter(
  picks: TopPick[],
  artists: { name: string; id: string | null }[],
  previous: string[],
): string[] {
  const fresh: string[] = [];
  for (const pick of picks) fresh.push(pickSignature(pick.kind, pick.artistName ?? '', pick.title));
  for (const a of artists) {
    if (a.id?.startsWith('UC')) fresh.push(`${ARTIST_PREFIX}${a.id}`);
  }
  return [...new Set([...fresh, ...previous])].slice(0, RECENT_LIMIT);
}

// ---- Artist page mapping -----------------------------------------------------

function yearOf(subtitle: string): number {
  const matches = [...subtitle.matchAll(YEAR)];
  if (!matches.length) return 0;
  return Number(matches[matches.length - 1]![0]) || 0;
}

function isSingle(subtitle: string): boolean {
  return SINGLE.test(subtitle);
}

function mapArtistPage(browseId: string, page: ArtistPageLite): MappedArtist {
  const releases: ArtistRelease[] = [];
  const related: RelatedArtist[] = [];

  for (const shelf of page.shelves) {
    // Release shelves hold MPRE… albums; each is newest first, so only its lead card is a candidate.
    const lead = shelf.items[0];
    if (lead?.browseId?.startsWith('MPRE')) {
      releases.push({
        title: lead.title,
        subtitle: lead.subtitle ?? '',
        browseId: lead.browseId,
        thumbnail: lead.thumbnail ?? null,
      });
    }
    // "Fans might also like": artist channels only, not the artist themselves.
    if (shelf.items.length > 0 && shelf.items.every((i) => i.browseId?.startsWith('UC'))) {
      const own = normalizedArtistName(page.name);
      for (const item of shelf.items) {
        if (!item.browseId || item.browseId === browseId) continue;
        const name = normalizedArtistName(item.title);
        if (!name || name === own) continue;
        if (related.some((r) => normalizedArtistName(r.name) === name)) continue;
        related.push({ name: item.title, browseId: item.browseId });
      }
    }
  }

  return {
    name: page.name,
    browseId,
    heroImage: page.heroImage,
    topSongs: page.topSongs,
    shelves: page.shelves,
    releases,
    related: related.slice(0, RELATED_CANDIDATES),
    radio: page.radio,
    shuffle: page.shuffle,
    monthlyListenerCount: page.monthlyListenerCount,
    subscriberCountText: page.subscriberCountText,
  };
}

/** The listener's artists, best first, scored from history, local chart and affinity. */
export function rankArtists(
  history: HistoryRow[],
  local: { name: string; id: string | null }[] | LocalTaste,
  affinity: Record<string, number> = {},
): { name: string; id: string | null }[] {
  const artists = Array.isArray(local) ? local : local.artists;
  const scores = new Map<string, { name: string; score: number }>();

  function credit(id: string | null, name: string, weight: number) {
    if (!id || !id.startsWith('UC') || !name.trim()) return;
    if (normalizedArtistName(name) === 'various artists') return;
    const existing = scores.get(id);
    scores.set(id, { name, score: (existing?.score ?? 0) + weight });
  }

  const size = Math.max(history.length, 1);
  history.forEach((song, index) => {
    const recency = 1 - index / size;
    const lead = song.artists.find((a) => a.id != null);
    if (lead) credit(lead.id, lead.name, 1 + recency * 0.5);
    else credit(song.artistId ?? null, song.artist, 1 + recency * 0.5);
  });

  artists.forEach((artist, index) => {
    credit(artist.id, artist.name, (artists.length - index) * 0.5);
  });

  // Affinity only reinforces artists still present in today's signals.
  if (Object.keys(affinity).length > 0) {
    for (const [id, value] of Object.entries(affinity)) {
      const existing = scores.get(id);
      if (existing && value > 0) scores.set(id, { ...existing, score: existing.score + value * AFFINITY_WEIGHT });
    }
  }

  return [...scores.entries()]
    .sort((a, b) => b[1].score - a[1].score)
    .map(([id, value]) => ({ name: value.name, id }));
}

/** The next build's affinity map: yesterday's scores decayed, then each played artist credited. */
export function updateAffinity(
  previous: Record<string, number>,
  history: HistoryRow[],
  local: LocalTaste,
): Record<string, number> {
  const next: Record<string, number> = {};
  for (const [id, score] of Object.entries(previous)) {
    if (id.startsWith('UC') && score > 0) next[id] = score * AFFINITY_DECAY;
  }
  const size = Math.max(history.length, 1);
  history.forEach((song, index) => {
    const id = song.artists.find((a) => a.id != null)?.id ?? song.artistId ?? null;
    if (!id?.startsWith('UC')) return;
    const recency = 1 - index / size;
    next[id] = (next[id] ?? 0) + 1 + recency * 0.75;
  });
  local.artists.forEach((artist, index) => {
    if (!artist.id?.startsWith('UC')) return;
    const position = local.artists.length - index;
    const plays = Math.min(local.artistPlays[artist.id] ?? 0, PLAYS_CAP);
    next[artist.id] = (next[artist.id] ?? 0) + position * 0.5 + plays * 0.2;
  });
  return Object.fromEntries(
    Object.entries(next)
      .filter(([, v]) => v > 0.01)
      .sort((a, b) => b[1] - a[1])
      .slice(0, AFFINITY_LIMIT),
  );
}

// ---- Cards -------------------------------------------------------------------

function latestRelease(artists: MappedArtist[], shownPicks: Set<string>): TopPick | null {
  type Candidate = { rank: number; artist: MappedArtist; item: ArtistRelease; year: number; single: boolean };
  const candidates: Candidate[] = [];
  artists.forEach((artist, rank) => {
    for (const item of artist.releases.slice(0, 1)) {
      candidates.push({ rank, artist, item, year: yearOf(item.subtitle), single: isSingle(item.subtitle) });
    }
  });
  // Newest year first; within a year a single wins over an auto-made compilation.
  candidates.sort(
    (a, b) => b.year - a.year || (b.single ? 1 : 0) - (a.single ? 1 : 0) || a.rank - b.rank,
  );
  const best =
    candidates.find((c) => !shownPicks.has(pickSignature('LATEST_RELEASE', c.artist.name, c.item.title))) ??
    candidates[0];
  if (!best) return null;
  return {
    kind: 'LATEST_RELEASE',
    title: best.item.title,
    subtitle: best.item.subtitle,
    artistName: best.artist.name,
    images: best.item.thumbnail ? [best.item.thumbnail] : [],
    browseId: best.item.browseId,
    exclude: [],
    hints: [],
  };
}

function watchTargetOf(browseId: string | null | undefined): WatchTarget | null {
  const id = browseId?.replace(/^VL/, '');
  return id ? { playlistId: id } : null;
}

function personalStation(mixes: Map<Mix, MixItem>, history: HistoryRow[], local: LocalTaste): TopPick | null {
  const seed = local.songs?.[0] ?? history[0];
  const watch: WatchTarget | null = watchTargetOf(mixes.get(Mix.SUPERMIX)?.browseId) ??
    (seed ? { playlistId: `RDAMVM${seed.videoId}`, videoId: seed.videoId } : null);
  if (!watch) return null;
  return {
    kind: 'PERSONAL_STATION',
    title: 'Your Station',
    subtitle: '',
    images: [],
    watch,
    exclude: [],
    hints: [],
  };
}

function moodPick(now: Date, local: LocalTaste, random: () => number): TopPick {
  const mood = moodById(moodForHour(now.getHours(), random)) ?? coreMoods()[0]!;
  return {
    kind: 'MOOD',
    title: mood.label,
    subtitle: mood.line,
    images: [],
    mood,
    exclude: [],
    hints: [...new Set([...local.genres.map((g) => g.toLowerCase()), ...regionHints()])],
  };
}

function andSimilar(artist: MappedArtist, photos: Map<string, string>): TopPick | null {
  const radio = artist.radio ?? null;
  if (!radio) return null;
  // No Apple photo of the artist, no card: the big circle is the card.
  const face = photos.get(artist.name);
  if (!face) return null;
  const related = artist.related
    .map((r) => photos.get(r.name))
    .filter((url): url is string => !!url && url !== face)
    .filter((url, i, arr) => arr.indexOf(url) === i)
    .slice(0, 2);
  return {
    kind: 'ARTIST_AND_SIMILAR',
    title: artist.name,
    subtitle: '',
    artistName: artist.name,
    artistBrowseId: artist.browseId,
    images: [face, ...related],
    watch: radio,
    exclude: [],
    hints: [],
  };
}

function featured(artist: MappedArtist, photos: Map<string, string>): TopPick | null {
  const watch = artist.shuffle ?? artist.radio ?? null;
  if (!watch) return null;
  const face = photos.get(artist.name);
  if (!face) return null;
  return {
    kind: 'FEATURED_ARTIST',
    title: artist.name,
    subtitle: artist.monthlyListenerCount || artist.subscriberCountText || '',
    artistName: artist.name,
    artistBrowseId: artist.browseId,
    images: [face],
    watch,
    exclude: [],
    hints: [],
  };
}

function discoveryStation(mixes: Map<Mix, MixItem>, artists: MappedArtist[], history: HistoryRow[]): TopPick | null {
  const discover = watchTargetOf(mixes.get(Mix.DISCOVER)?.browseId);
  if (discover) {
    return {
      kind: 'DISCOVERY_STATION',
      title: 'Discovery Station',
      subtitle: '',
      images: [],
      watch: discover,
      exclude: [],
      hints: [],
    };
  }
  // No Discover Mix: the top artist's Mix with everything already heard filtered out at play time.
  const seed = artists[0];
  if (!seed?.radio) return null;
  return {
    kind: 'DISCOVERY_STATION',
    title: 'Discovery Station',
    subtitle: '',
    artistName: seed.name,
    images: [],
    watch: seed.radio,
    exclude: history.slice(0, 200).map((h) => h.videoId),
    hints: [],
  };
}

function newReleaseMix(mixes: Map<Mix, MixItem>): TopPick | null {
  const mix = mixes.get(Mix.NEW_RELEASE);
  const watch = watchTargetOf(mix?.browseId);
  if (!mix || !watch) return null;
  return {
    kind: 'NEW_RELEASE_MIX',
    title: mix.title,
    subtitle: mix.subtitle ?? '',
    images: mix.thumbnail ? [mix.thumbnail] : [],
    watch,
    exclude: [],
    hints: [],
  };
}

// ---- Mixes -------------------------------------------------------------------

function isMixItem(item: FeedShelfItem): boolean {
  return item.browseId?.replace(/^VL/, '').startsWith('RDTMAK') === true;
}

async function findMixes(shelves: FeedShelf[], deps: TopPicksDeps): Promise<Map<Mix, MixItem>> {
  const onHome = shelves.flatMap((s) => s.items).filter(isMixItem);
  const mixes = onHome.length ? onHome : (await deps.mixes?.().catch(() => []) ?? []).filter(isMixItem);
  const found = new Map<Mix, MixItem>();
  for (const item of mixes) {
    const title = item.title.toLowerCase();
    const kind = title.includes('supermix')
      ? Mix.SUPERMIX
      : title.includes('discover')
        ? Mix.DISCOVER
        : title.includes('new release')
          ? Mix.NEW_RELEASE
          : null;
    if (kind && !found.has(kind) && item.browseId) {
      found.set(kind, { ...item, browseId: item.browseId });
    }
  }
  if (found.size === 0 && mixes.length > 0 && mixes[0]!.browseId) {
    found.set(Mix.SUPERMIX, { ...mixes[0]!, browseId: mixes[0]!.browseId });
  }
  return found;
}

// ---- Apple artist photos -----------------------------------------------------

/** Run at most [limit] lookups together. */
async function limited<T>(items: T[], limit: number, run: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const item = items[next++]!;
        await run(item);
      }
    }),
  );
}

async function applePhotos(artists: MappedArtist[], deps: TopPicksDeps): Promise<Map<string, string>> {
  const catalogues = new Map<string, () => Iterable<string> | Promise<Iterable<string>>>();
  for (const artist of artists) {
    if (!catalogues.has(artist.name)) {
      catalogues.set(artist.name, () => titlesOf(artist.topSongs, artist.shelves));
    }
  }
  for (const artist of artists) {
    for (const related of artist.related) {
      if (!catalogues.has(related.name)) {
        catalogues.set(related.name, async () => {
          const page = await deps.artistPage(related.browseId).catch(() => null);
          return page ? titlesOf(page.topSongs, page.shelves) : [];
        });
      }
    }
  }
  const photo = deps.applePhoto ?? defaultApplePhoto;
  const found = new Map<string, string>();
  await limited([...catalogues.entries()], PHOTO_LOOKUPS_AT_ONCE, async ([name, catalogue]) => {
    const url = await photo(name, catalogue).catch(() => null);
    if (url) found.set(name, url);
  });
  return found;
}

// ---- Build -------------------------------------------------------------------

/**
 * Builds the Top Picks row. [affinity] and [recent] are the previous build's
 * memory, [now] is the clock for the mood pick, and [random] drives sampling.
 */
export async function buildTopPicks(
  deps: TopPicksDeps,
  local: LocalTaste,
  now: Date = new Date(),
  affinity: Record<string, number> = {},
  recent: string[] = [],
  random: () => number = Math.random,
  _listenerName: string | null = null,
): Promise<TopPicksBuild> {
  const [history, shelves] = await Promise.all([deps.history(), deps.homeShelves()]);
  // Learn first, then rank against what was learned.
  const learned = updateAffinity(affinity, history, local);
  const recentArtists = new Set<string>(
    recent.filter((r): r is string => r.startsWith(ARTIST_PREFIX)).map((r) => r.slice(ARTIST_PREFIX.length)),
  );
  const ranked = rankArtists(history, local, learned);
  const picked = selectArtists(ranked.slice(0, ARTIST_POOL), ARTISTS, recentArtists, random);

  const pages = await Promise.all(
    picked.map((a) => (a.id ? deps.artistPage(a.id).catch(() => null) : Promise.resolve(null))),
  );
  const artists: MappedArtist[] = [];
  const seenNames = new Set<string>();
  for (let i = 0; i < picked.length; i++) {
    const ref = picked[i];
    const page = pages[i];
    if (!ref?.id || !page) continue;
    const key = normalizedArtistName(page.name);
    if (seenNames.has(key)) continue;
    seenNames.add(key);
    artists.push(mapArtistPage(ref.id, page));
  }

  const [photos, mixes] = await Promise.all([applePhotos(artists, deps), findMixes(shelves, deps)]);
  const shownPicks = new Set(recent.filter((r) => r.startsWith(PICK_PREFIX)));
  const lead = latestRelease(artists, shownPicks);
  const preUsed = lead?.artistName ? new Set([normalizedArtistName(lead.artistName)]) : new Set<string>();

  const rest = onePerArtist(
    [
      personalStation(mixes, history, local),
      moodPick(now, local, random),
      artists[0] ? andSimilar(artists[0], photos) : null,
      artists[1] ? featured(artists[1], photos) : null,
      newReleaseMix(mixes),
      artists[2] ? andSimilar(artists[2], photos) : null,
      discoveryStation(mixes, artists, history),
    ],
    preUsed,
  );

  const picks = [...(lead ? [lead] : []), ...shuffle(rest, random)];
  return {
    picks,
    affinity: learned,
    recent: recentAfter(picks, picked, recent),
  };
}

// ---- Queues ------------------------------------------------------------------

/**
 * The queue a card starts. Never called for LATEST_RELEASE, which opens its
 * album page. Returns an empty array when nothing could be loaded, so the tap
 * leaves whatever was playing alone.
 */
export async function topPickQueue(pick: TopPick, deps: TopPicksDeps): Promise<Track[]> {
  if (pick.kind === 'MOOD') return moodQueue(pick, deps);
  if (!pick.watch || !deps.watchQueue) return [];
  if (pick.kind === 'PERSONAL_STATION' || pick.kind === 'DISCOVERY_STATION') {
    return freshStation(pick, deps);
  }
  return deps.watchQueue(pick.watch).catch(() => []);
}

/**
 * A Made for You station that sounds different on every tap: YouTube's mix
 * supplies the core, blended with the radios of a few tracks drawn at random
 * from the listener's history. A Discovery Station leaves out everything in
 * that history and the seed artist, so what it adds stays new.
 */
async function freshStation(pick: TopPick, deps: TopPicksDeps): Promise<Track[]> {
  const watchQueue = deps.watchQueue!;
  const [mix, history] = await Promise.all([
    watchQueue(pick.watch!).catch(() => []),
    deps.history().catch(() => []),
  ]);
  const seeds = shuffle(history.slice(0, SEED_POOL), Math.random).slice(0, SEED_RADIOS);
  const radios = await Promise.all(
    seeds.map((seed) =>
      watchQueue({ playlistId: `RDAMVM${seed.videoId}`, videoId: seed.videoId }).catch(() => []),
    ),
  );
  const around = radios.flat();

  const discovery = pick.kind === 'DISCOVERY_STATION';
  const heard = new Set(discovery ? [...history.map((h) => h.videoId), ...pick.exclude] : []);
  const seedArtist = discovery ? (pick.artistName?.toLowerCase() ?? null) : null;
  const keep = (track: Track) =>
    !heard.has(track.videoId) &&
    (seedArtist == null || !track.artists.map((a) => a.name).join(', ').toLowerCase().includes(seedArtist));

  const core = shuffle(mix.filter(keep), Math.random).slice(0, STATION_FROM_MIX);
  const coreIds = new Set(core.map((t) => t.videoId));
  const extra = shuffle(
    around.filter((t) => keep(t) && !coreIds.has(t.videoId))
      .filter((t, i, arr) => arr.findIndex((other) => other.videoId === t.videoId) === i),
    Math.random,
  ).slice(0, STATION_SIZE - core.length);
  const station = shuffle([...core, ...extra], Math.random);
  if (station.length >= MIN_FILTERED_QUEUE) return station;
  return mix.length ? shuffle(mix, Math.random) : [];
}

/**
 * A mood's queue: the mood's own playlists, shuffled together. A shelf naming
 * the listener's own scene (from [pick.hints]) wins.
 */
async function moodQueue(pick: TopPick, deps: TopPicksDeps): Promise<Track[]> {
  const mood = pick.mood;
  if (!mood || !deps.moodGenreShelves) return [];
  const shelves = await deps.moodGenreShelves(mood).catch(() => []);
  const playlistsOf = (shelf: FeedShelf) => shelf.items.filter((i) => i.browseId?.startsWith('VL'));
  const candidates = shelves.filter((shelf) => playlistsOf(shelf).length > 0);
  const score = (shelf: FeedShelf) => {
    const title = shelf.title.toLowerCase();
    return (
      2 * mood.shelfWords.filter((word) => title.includes(word)).length +
      pick.hints.filter((hint) => hint.trim() && title.includes(hint)).length
    );
  };
  const best = candidates.reduce((max, shelf) => Math.max(max, score(shelf)), -Infinity);
  if (!Number.isFinite(best)) return [];
  const tied = candidates.filter((shelf) => score(shelf) === best);
  const shelf = tied[Math.floor(Math.random() * tied.length)]!;
  const chosen = shuffle(playlistsOf(shelf).slice(0, 6), Math.random).slice(0, MOOD_PLAYLISTS);
  const groups = await Promise.all(
    chosen.map(async (item) => {
      const id = item.browseId!.replace(/^VL/, '');
      const audio = await deps.playlistAsAudio?.(id).catch(() => []);
      if (audio?.length) return audio;
      return (await deps.browseSongs?.(item.browseId!).catch(() => [])) ?? [];
    }),
  );
  const seen = new Set<string>();
  return shuffle(
    groups.flat().filter((t) => t.videoId && !seen.has(t.videoId) && seen.add(t.videoId)),
    Math.random,
  ).slice(0, MOOD_QUEUE);
}

/** A mood station for a Find Your Mood tile, steered by the listener's scene. */
export function moodStation(mood: Mood, hints: string[] = regionHints()): TopPick {
  return {
    kind: 'MOOD',
    title: mood.label,
    subtitle: mood.line,
    images: [],
    mood,
    hints: [...new Set(hints)],
    exclude: [],
  };
}

// ---- Memory ------------------------------------------------------------------

/** What one row is called in [StoredTopPicks.recent]. */
function pickSignatureOf(pick: TopPick): string {
  return pickSignature(pick.kind, pick.artistName ?? '', pick.title);
}

/** A day's row as stored on disk, so Home can paint it before any request. */
export interface StoredTopPicks {
  listener: string | null;
  /** The hour it was built in, e.g. `2026-10-21T15`. */
  day: string;
  picks: TopPick[];
  /** Apple photo answers, misses included, so the next build doesn't ask again. */
  photos: Record<string, string>;
  /** Artists the listener actually plays, decayed each build. */
  affinity: Record<string, number>;
  /** Artists and picks the last rows carried, so the next one rotates. */
  recent: string[];
}

export function encodeStored(stored: StoredTopPicks): string {
  return JSON.stringify(stored);
}

export function decodeStored(text: string): StoredTopPicks | null {
  try {
    const parsed = JSON.parse(text) as Partial<StoredTopPicks>;
    if (!parsed || !Array.isArray(parsed.picks) || typeof parsed.day !== 'string') return null;
    return {
      listener: typeof parsed.listener === 'string' ? parsed.listener : null,
      day: parsed.day,
      picks: parsed.picks,
      photos: parsed.photos && typeof parsed.photos === 'object' ? parsed.photos : {},
      affinity: parsed.affinity && typeof parsed.affinity === 'object' ? parsed.affinity : {},
      recent: Array.isArray(parsed.recent) ? parsed.recent : [],
    };
  } catch {
    return null;
  }
}

/** Which hour of the clock [now] falls in: date and hour, 00 to 23. */
export function topPicksSlot(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}`;
}

/** The stored row for [listener], if any; seeds the Apple photo cache with it. */
export function loadStoredTopPicks(listener: string | null): StoredTopPicks | null {
  try {
    const text = localStorage.getItem(STORAGE_KEY);
    if (!text) return null;
    const stored = decodeStored(text);
    if (!stored || stored.listener !== listener || stored.picks.length === 0) return null;
    seedPhotos(stored.photos);
    return stored;
  } catch {
    return null;
  }
}

export function saveStoredTopPicks(stored: StoredTopPicks): void {
  try {
    localStorage.setItem(STORAGE_KEY, encodeStored(stored));
  } catch {
    // Private mode or full storage: keep it in memory for the session.
  }
}

/**
 * Puts the Top Picks row on screen from disk immediately, then rebuilds it in
 * the first open of a new hour. [onShow] receives the stored row before any
 * request and the new row once built, so Home never waits on it.
 */
export async function loadTopPicks(options: {
  deps: TopPicksDeps;
  local: LocalTaste;
  listener: string | null;
  now?: Date;
  rebuild?: boolean;
  onShow?: (picks: TopPick[], slot: string) => void;
}): Promise<TopPick[] | null> {
  const { deps, local, listener, now = new Date(), rebuild = false, onShow } = options;
  const slot = topPicksSlot(now);
  const stored = loadStoredTopPicks(listener);
  if (stored) onShow?.(stored.picks, stored.day);
  if (!rebuild && stored?.day === slot) return stored.picks;
  const built = await buildTopPicks(deps, local, now, stored?.affinity ?? {}, stored?.recent ?? [], Math.random, listener);
  if (built.picks.length === 0) return stored?.picks ?? null;
  onShow?.(built.picks, slot);
  saveStoredTopPicks({
    listener,
    day: slot,
    picks: built.picks,
    photos: photoSnapshot(),
    affinity: built.affinity,
    recent: built.recent,
  });
  return built.picks;
}

/** The signature list [loadTopPicks] will save next, exposed for tests. */
export function signaturesOf(picks: TopPick[]): string[] {
  return picks.map(pickSignatureOf);
}
