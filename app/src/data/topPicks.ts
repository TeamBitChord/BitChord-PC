/**
 * Home's "Top Picks for You" row: personalized artist recommendations built from
 * what the listener already tells YouTube Music, ported from the Android app's
 * `TopPicks` (BitChord #2204).
 *
 * Every card comes from data already to hand:
 *  - the listener's top artists are ranked from their listening history, with
 *    this app's own play counts as a second opinion;
 *  - the three top artists' artist pages supply the latest release, related
 *    artists and header radios;
 *  - YouTube's own mixes (Supermix, Discover Mix, New Release Mix) come off
 *    the home feed.
 *
 * A card with nothing behind it is left out rather than filled with a
 * placeholder. Queues are built only when a card is played.
 */

import type { Track } from '@/data/music/types';
import type { Mood } from '@/lib/moods';
import { normalizedArtistName } from '@/lib/artistCredits';
import { moodById, coreMoods, moodForHour, regionHints } from '@/lib/moods';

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

const ARTIST_PREFIX = 'artist:';
const PICK_PREFIX = 'pick:';

const YEAR = /\b(19|20)\d{2}\b/;
const SINGLE = /\b(Single|EP)\b/;

/** A YouTube Music watch queue to start: what the `next` endpoint is asked for. */
export interface WatchTarget {
  playlistId: string;
  videoId?: string;
  params?: string;
}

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
  /** For a Discovery Station: track ids to leave out of the queue (what the
   *  listener has already played). */
  exclude: string[];
  /** Words that steer a mood station toward the listener's own scene. */
  hints: string[];
  /** Seed video id for station cards, resolved to a track at play time. */
  seedVideoId?: string;
}

/** What this app knows about the listener's taste without asking YouTube. */
export interface LocalTaste {
  artists: { name: string; id: string | null; plays: number }[];
  artistPlays: Record<string, number>;
  genres: string[];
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
}

/** One shelf as the feed hands it over, for mix detection. */
export interface FeedShelf {
  title: string;
  items: { title: string; browseId?: string | null }[];
}

/** What the builder needs from the outside: injectable so it can be tested. */
export interface TopPicksDeps {
  /** The listener's listening history, newest first. */
  history: () => Promise<HistoryRow[]>;
  /** The home feed's shelves, to spot mixes on. */
  homeShelves: () => Promise<FeedShelf[]>;
  /** An artist's landing page. */
  artistPage: (browseId: string) => Promise<{
    name: string;
    heroImage: string | null;
    topSongs: Track[];
    shelves: { title: string; items: { title: string; browseId?: string | null }[] }[];
  } | null>;
}

/** One mix YouTube offers: Supermix, Discover Mix, New Release Mix. */
enum Mix {
  SUPERMIX = 'supermix',
  DISCOVER = 'discover',
  NEW_RELEASE = 'new release',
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
  releases: ArtistRelease[];
  related: RelatedArtist[];
}

/** A card's text: eyebrow line, title, subtitle. */
interface CardText {
  eyebrow: string;
  title: string;
  subtitle: string;
}

// ---- Pure ranking, affinity and rotation -------------------------------------

/** [count] of [ranked] at random, the higher an artist sits the likelier. */
export function weightedSample<T>(ranked: T[], count: number, random: () => number): T[] {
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
  random: () => number,
): { name: string; id: string | null }[] {
  if (ranked.length === 0 || count <= 0) return [];
  const fresh = ranked.filter((a) => a.id != null && !recent.has(a.id));
  const stale = ranked.filter((a) => a.id != null && recent.has(a.id));
  const picked = weightedSample(fresh, count, random).slice();
  if (picked.length < count) {
    picked.push(...weightedSample(stale, count - picked.length, random));
  }
  return picked;
}

/** [cards] with one card per artist, first come first served. A card with no
 *  artist — a mood, a station, a mix — always passes. [preUsed] is the lead's
 *  artist, which must not come straight back. */
export function onePerArtist(cards: (TopPick | null)[], preUsed: Set<string> = new Set<string>()): TopPick[] {
  const used = new Set(preUsed);
  const kept: TopPick[] = [];
  for (const card of cards) {
    if (!card) continue;
    const artist = card.artistName ? normalizedArtistName(card.artistName) : null;
    if (artist == null) {
      kept.push(card);
    } else if (!used.has(artist)) {
      used.add(artist);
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

function mapArtistPage(
  browseId: string,
  page: { name: string; heroImage: string | null; topSongs: Track[]; shelves: { title: string; items: { title: string; browseId?: string | null }[] }[] },
): MappedArtist {
  const releases: ArtistRelease[] = [];
  const related: RelatedArtist[] = [];

  for (const shelf of page.shelves) {
    // The release shelves are the ones of albums (MPRE… pages). Each is newest
    // first, so only its lead card is a candidate.
    if (shelf.items.some((i) => i.browseId?.startsWith('MPRE'))) {
      const lead = shelf.items[0];
      if (lead?.browseId) {
        releases.push({
          title: lead.title,
          subtitle: '',
          browseId: lead.browseId,
          thumbnail: null,
        });
      }
    }
    // "Fans might also like": artist channels only, not the artist themselves.
    if (shelf.items.length > 0 && shelf.items.every((i) => i.browseId?.startsWith('UC'))) {
      const own = normalizedArtistName(page.name);
      for (const item of shelf.items) {
        if (!item.browseId || item.browseId === browseId) continue;
        const name = normalizedArtistName(item.title);
        if (!name || name === own) continue;
        related.push({ name: item.title, browseId: item.browseId });
      }
    }
  }

  return {
    name: page.name,
    browseId,
    heroImage: page.heroImage,
    topSongs: page.topSongs,
    releases,
    related: related.slice(0, 4),
  };
}

/** The listener's artists, best first, scored from history, local chart and affinity. */
export function rankArtists(
  history: HistoryRow[],
  local: LocalTaste,
  affinity: Record<string, number> = {},
): { name: string; id: string | null }[] {
  const scores = new Map<string, { name: string; score: number }>();

  function credit(id: string | null, name: string, weight: number) {
    if (!id || !id.startsWith('UC') || !name.trim()) return;
    if (normalizedArtistName(name) === 'various artists') return;
    const existing = scores.get(id);
    scores.set(id, { name, score: (existing?.score ?? 0) + weight });
  }

  // The account's history is the strongest signal: every row counts once,
  // with a little extra the more recent it is.
  const size = Math.max(history.length, 1);
  history.forEach((song, index) => {
    const recency = 1 - index / size;
    const lead = song.artists.find((a) => a.id != null);
    if (lead) credit(lead.id, lead.name, 1 + recency * 0.5);
    else credit(null, song.artist, 1 + recency * 0.5);
  });

  // The app's own chart is the second opinion, and all there is signed out.
  local.artists.forEach((artist, index) => {
    if (artist.id) credit(artist.id, artist.name, (local.artists.length - index) * 0.5);
  });

  // Affinity is the long memory: it reinforces artists still present today.
  if (Object.keys(affinity).length > 0) {
    for (const [id, value] of Object.entries(affinity)) {
      if (value <= 0) continue;
      const existing = scores.get(id);
      if (existing) scores.set(id, { ...existing, score: existing.score + value * AFFINITY_WEIGHT });
    }
  }

  return [...scores.entries()]
    .sort((a, b) => b[1].score - a[1].score)
    .map(([id, value]) => ({ name: value.name, id }));
}

/** The next build's affinity map: yesterday's scores decayed, then each artist
 *  in [history] credited by how recently they were heard and each artist in
 *  the local chart credited by position and play count. */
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
    const id = song.artists.find((a) => a.id != null)?.id ?? null;
    if (!id || !id.startsWith('UC')) return;
    const recency = 1 - index / size;
    next[id] = (next[id] ?? 0) + 1 + recency * 0.75;
  });
  local.artists.forEach((artist, index) => {
    if (!artist.id || !artist.id.startsWith('UC')) return;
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

function cardText(pick: TopPick, listenerName: string | null): CardText {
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
      return { eyebrow: 'Mood for You', title: pick.mood?.label ?? 'Mood', subtitle: pick.mood?.line ?? '' };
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

function latestRelease(
  artists: MappedArtist[],
  shownPicks: Set<string>,
): TopPick | null {
  type Candidate = { rank: number; artist: MappedArtist; item: ArtistRelease; year: number; single: boolean };
  const candidates: Candidate[] = [];
  artists.forEach((artist, rank) => {
    for (const item of artist.releases.slice(0, 1)) {
      candidates.push({ rank, artist, item, year: yearOf(item.subtitle), single: isSingle(item.subtitle) });
    }
  });
  // Newest year first. Within a year a single wins.
  candidates.sort(
    (a, b) =>
      b.year - a.year ||
      (b.single ? 1 : 0) - (a.single ? 1 : 0) ||
      a.rank - b.rank,
  );
  const best =
    candidates.find((c) => !shownPicks.has(pickSignature('LATEST_RELEASE', c.artist.name, c.item.title))) ??
    candidates[0]!;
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

function personalStation(
  mixes: Map<Mix, { title: string; browseId: string }>,
  history: HistoryRow[],
  local: LocalTaste,
): TopPick | null {
  const supermix = mixes.get(Mix.SUPERMIX);
  if (supermix) {
    return {
      kind: 'PERSONAL_STATION',
      title: 'Your Station',
      subtitle: '',
      images: [],
      watch: { playlistId: supermix.browseId },
      exclude: [],
      hints: [],
    };
  }
  // No Supermix: a radio off the track the listener plays most.
  const topArtist = local.artists[0];
  const seed = topArtist
    ? history.find((h) => h.artists.some((a) => a.id === topArtist.id || normalizedArtistName(a.name) === normalizedArtistName(topArtist.name)))
    : history[0];
  if (!seed) return null;
  return {
    kind: 'PERSONAL_STATION',
    title: 'Your Station',
    subtitle: '',
    images: [],
    watch: { playlistId: `RDAMVM${seed.videoId}`, videoId: seed.videoId },
    seedVideoId: seed.videoId,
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
    hints: [...local.genres.map((g) => g.toLowerCase()), ...regionHints()],
  };
}

function andSimilar(artist: MappedArtist, photos: Map<string, string>): TopPick | null {
  const face = photos.get(artist.name);
  if (!face) return null;
  const related = artist.related
    .map((r) => photos.get(r.name))
    .filter((url): url is string => !!url && url !== face)
    .filter((url, i, arr) => arr.indexOf(url) === i)
    .slice(0, 2);
  const seedTrack = artist.topSongs[0];
  return {
    kind: 'ARTIST_AND_SIMILAR',
    title: `${artist.name} & Similar Artists`,
    subtitle: '',
    artistName: artist.name,
    artistBrowseId: artist.browseId,
    images: [face, ...related],
    watch: seedTrack ? { playlistId: `RDAMVM${seedTrack.videoId}`, videoId: seedTrack.videoId } : undefined,
    seedVideoId: seedTrack?.videoId ?? undefined,
    exclude: [],
    hints: [],
  };
}

function featured(artist: MappedArtist): TopPick | null {
  const seedTrack = artist.topSongs[0];
  if (!seedTrack) return null;
  const subtitle = artist.topSongs.slice(1, 3).map((t) => t.title).join(', ');
  return {
    kind: 'FEATURED_ARTIST',
    title: artist.name,
    subtitle,
    artistName: artist.name,
    artistBrowseId: artist.browseId,
    images: [],
    watch: { playlistId: `RDAMVM${seedTrack.videoId}`, videoId: seedTrack.videoId },
    seedVideoId: seedTrack.videoId,
    exclude: [],
    hints: [],
  };
}

function discoveryStation(
  mixes: Map<Mix, { title: string; browseId: string }>,
  artists: MappedArtist[],
  history: HistoryRow[],
): TopPick | null {
  const discover = mixes.get(Mix.DISCOVER);
  if (discover) {
    return {
      kind: 'DISCOVERY_STATION',
      title: 'Discovery Station',
      subtitle: '',
      images: [],
      watch: { playlistId: discover.browseId },
      exclude: [],
      hints: [],
    };
  }
  // No Discover Mix: the top artist's radio with everything already heard
  // filtered out at play time.
  const seed = artists[0];
  if (!seed || !seed.topSongs[0]) return null;
  return {
    kind: 'DISCOVERY_STATION',
    title: 'Discovery Station',
    subtitle: '',
    artistName: seed.name,
    images: [],
    watch: { playlistId: `RDAMVM${seed.topSongs[0].videoId}`, videoId: seed.topSongs[0].videoId },
    exclude: history.slice(0, 200).map((h) => h.videoId),
    hints: [],
    seedVideoId: seed.topSongs[0].videoId,
  };
}

function newReleaseMix(mixes: Map<Mix, { title: string; browseId: string }>): TopPick | null {
  const mix = mixes.get(Mix.NEW_RELEASE);
  if (!mix) return null;
  return {
    kind: 'NEW_RELEASE_MIX',
    title: mix.title,
    subtitle: '',
    images: [],
    watch: { playlistId: mix.browseId },
    exclude: [],
    hints: [],
  };
}

// ---- Mixes -------------------------------------------------------------------

function findMixes(shelves: FeedShelf[]): Map<Mix, { title: string; browseId: string }> {
  const onHome = shelves.flatMap((s) => s.items).filter((i) => i.browseId?.startsWith('VL') && i.browseId!.slice(2).startsWith('RDTMAK'));
  const mixes = onHome.length > 0 ? onHome : [];
  const found = new Map<Mix, { title: string; browseId: string }>();
  for (const item of mixes) {
    const title = item.title.toLowerCase();
    let kind: Mix | null = null;
    if (title.includes('supermix')) kind = Mix.SUPERMIX;
    else if (title.includes('discover')) kind = Mix.DISCOVER;
    else if (title.includes('new release')) kind = Mix.NEW_RELEASE;
    if (kind && !found.has(kind)) {
      found.set(kind, { title: item.title, browseId: item.browseId! });
    }
  }
  if (found.size === 0 && mixes.length > 0) {
    const first = mixes[0]!;
    found.set(Mix.SUPERMIX, { title: first.title, browseId: first.browseId! });
  }
  return found;
}

// ---- Build -------------------------------------------------------------------

/**
 * Builds the Top Picks row.
 *
 * [affinity] and [recent] are the previous build's memory. [now] is the clock
 * for the mood pick. [random] drives sampling so the row changes each build.
 */
export async function buildTopPicks(
  deps: TopPicksDeps,
  local: LocalTaste,
  now: Date = new Date(),
  affinity: Record<string, number> = {},
  recent: string[] = [],
  random: () => number = Math.random,
  listenerName: string | null = null,
): Promise<TopPicksBuild> {
  const [history, shelves] = await Promise.all([deps.history(), deps.homeShelves()]);
  // Learn first, then rank against what was learned.
  const learned = updateAffinity(affinity, history, local);
  const ranked = rankArtists(history, local, learned);
  const recentArtists = new Set<string>(
    recent.filter((r): r is string => r.startsWith(ARTIST_PREFIX)).map((r) => r.slice(ARTIST_PREFIX.length)),
  );
  const picked = selectArtists(ranked.slice(0, ARTIST_POOL), ARTISTS, recentArtists, random);

  // Fetch artist landing pages in parallel.
  const pages = await Promise.all(
    picked.map((a) => (a.id ? deps.artistPage(a.id) : Promise.resolve(null))),
  );
  const artists: MappedArtist[] = [];
  const seenNames = new Set<string>();
  for (let i = 0; i < picked.length; i++) {
    const ref = picked[i];
    const page = pages[i];
    if (!ref || !ref.id || !page) continue;
    const key = normalizedArtistName(page.name);
    if (seenNames.has(key)) continue;
    seenNames.add(key);
    artists.push(mapArtistPage(ref.id, {
      name: page.name,
      heroImage: page.heroImage,
      topSongs: page.topSongs,
      shelves: page.shelves,
    }));
  }

  const mixes = findMixes(shelves);
  const photos = new Map<string, string>();
  for (const a of artists) {
    if (a.heroImage) photos.set(a.name, a.heroImage);
  }

  const shownPicks = new Set(recent.filter((r) => r.startsWith(PICK_PREFIX)));
  const lead = latestRelease(artists, shownPicks);
  const preUsed = lead?.artistName ? new Set<string>([normalizedArtistName(lead.artistName)]) : new Set<string>();

  const rest = onePerArtist(
    [
      personalStation(mixes, history, local),
      moodPick(now, local, random),
      artists[0] ? andSimilar(artists[0], photos) : null,
      artists[1] ? featured(artists[1]) : null,
      newReleaseMix(mixes),
      artists[2] ? andSimilar(artists[2], photos) : null,
      discoveryStation(mixes, artists, history),
    ],
    preUsed,
  )
    .sort(() => random() - 0.5);

  const picks = [...(lead ? [lead] : []), ...rest];
  return {
    picks,
    affinity: learned,
    recent: recentAfter(picks, picked, recent),
  };
}
