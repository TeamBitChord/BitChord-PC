/**
 * An artist's photo as Apple Music shows it — the square portrait on their
 * artist page — found from nothing but their name. Top Picks draws its artist
 * cards with these rather than YouTube's channel art.
 *
 * Two unauthenticated requests, both small:
 *  - the iTunes search API turns the name into an Apple Music artist page,
 *    taken only when the name it gives back is the name asked for *and* that
 *    Apple artist shares a song or release title with the YouTube artist's
 *    own page — a name alone has put another "Krsna"'s face on KR$NA;
 *  - that page's `og:image`, taken from its head and required to live under
 *    Apple's artist-photo buckets, never a record cover.
 *
 * Answers, misses included, are cached for the process and handed to
 * [seed]/[snapshot] so a row rebuilt on every Home open asks only once.
 */

import { lyricsGet } from '@/lyrics/http';
import type { Track } from './music/types';

const KEY_PREFIX = 'v2|';
const HEAD_LIMIT = 64 * 1024;
const MATCHES_TRIED = 2;
const OG_IMAGE = /property="og:image"\s+content="([^"]+)"/;

export type FetchText = (url: string) => Promise<string | null>;

const defaultFetch: FetchText = (url) =>
  lyricsGet(url, url.startsWith('https://music.apple.com/') ? { route: 'extension' } : undefined);

/** Case, accents and punctuation are not what makes two names different; `$` stands in for `s`. */
export function matchKey(name: string): string {
  return name.toLowerCase().replace(/\$/g, 's').normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '');
}

/** A title reduced to what Apple and YouTube agree on; too short a title proves nothing. */
export function titleKey(title: string): string | null {
  const key = matchKey(title.split(' (')[0]!.split(' [')[0]!.replace(/( - Single| - EP)$/, ''));
  return key.length >= 4 ? key : null;
}

export function catalogueKeys(titles: Iterable<string>): Set<string> {
  const keys = new Set<string>();
  for (const title of titles) {
    const key = titleKey(title);
    if (key) keys.add(key);
  }
  return keys;
}

/** The titles a YouTube artist page vouches for: its songs and its own releases. */
export function titlesOf(
  songs: Pick<Track, 'title'>[],
  shelves: { items: { title: string; browseId?: string | null }[] }[],
): string[] {
  return [
    ...songs.map((s) => s.title),
    ...shelves.flatMap((s) => s.items).filter((i) => i.browseId?.startsWith('MPRE')).map((i) => i.title),
  ];
}

/** Whether Apple artist [artistId] has a song or release whose title is in [keys]. */
export async function sharesTitles(
  artistId: string | number,
  keys: Set<string>,
  fetchText: FetchText = defaultFetch,
): Promise<boolean> {
  if (!keys.size) return false;
  const body = await fetchText(`https://itunes.apple.com/lookup?id=${encodeURIComponent(String(artistId))}&entity=song&limit=200`);
  if (!body) return false;
  try {
    const rows = (JSON.parse(body) as { results?: Record<string, unknown>[] }).results ?? [];
    return rows.some((row) =>
      ['trackName', 'collectionName'].some((field) => {
        const title = row[field];
        return typeof title === 'string' && titleKey(title) !== null && keys.has(titleKey(title)!);
      }),
    );
  } catch {
    return false;
  }
}

/** A portrait rather than a record cover: Apple's artist photos live under these buckets. */
export function isArtistPhoto(url: string): boolean {
  const bucket = url.split('mzstatic.com/image/thumb/')[1]?.split('/')[0] ?? '';
  return bucket.startsWith('Features') || bucket.startsWith('AMCArtistImages');
}

const known = new Map<string, string>();

/** Answers from an earlier process, with the catalogue check already made. */
export function seedPhotos(photos: Record<string, string>): void {
  for (const [key, url] of Object.entries(photos)) {
    if (key.startsWith(KEY_PREFIX) && (url === '' || isArtistPhoto(url))) {
      if (!known.has(key)) known.set(key, url);
    }
  }
}

/** Everything known now, misses included, for the next process. */
export function photoSnapshot(): Record<string, string> {
  return Object.fromEntries(known);
}

/**
 * [artistName]'s Apple Music photo, or null when Apple has none that provably
 * is them. [catalogue] supplies the YouTube page's songs and releases, only
 * asked for on a cache miss. A network failure is not remembered; a proved
 * miss ("") is.
 */
export async function photoFor(
  artistName: string,
  catalogue: () => Iterable<string> | Promise<Iterable<string>>,
  fetchText: FetchText = defaultFetch,
): Promise<string | null> {
  const key = matchKey(artistName);
  if (!key) return null;
  const cacheKey = KEY_PREFIX + key;
  const cached = known.get(cacheKey);
  if (cached !== undefined) return cached || null;
  const keys = catalogueKeys(await Promise.resolve().then(() => catalogue()).catch(() => []));
  if (!keys.size) return null;

  let found: string;
  try {
    found = (await lookup(artistName, key, keys, fetchText)) ?? '';
  } catch {
    // A network miss: not remembered, so the next build can try again.
    return null;
  }
  known.set(cacheKey, found);
  return found || null;
}

async function lookup(
  artistName: string,
  key: string,
  keys: Set<string>,
  fetchText: FetchText,
): Promise<string | null> {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(artistName)}&entity=musicArtist&limit=5`;
  const body = await fetchText(url);
  if (!body) return null;
  const results = (JSON.parse(body) as { results?: Record<string, unknown>[] }).results ?? [];
  const candidates = results.filter((result) => {
    const name = typeof result.artistName === 'string' ? result.artistName : '';
    const link = typeof result.artistLinkUrl === 'string' ? result.artistLinkUrl : '';
    return matchKey(name) === key && link.startsWith('https://music.apple.com/');
  });
  let tried = 0;
  for (const result of candidates) {
    const id = Number(result.artistId);
    if (!Number.isFinite(id) || id <= 0) continue;
    // A candidate that shares no title is somebody else, and never counts
    // against the two matches tried.
    if (!(await sharesTitles(id, keys, fetchText))) continue;
    const pageUrl = typeof result.artistLinkUrl === 'string' ? result.artistLinkUrl.split('?')[0]! : '';
    const image = await ogImage(pageUrl, fetchText);
    if (image) return image;
    if (++tried >= MATCHES_TRIED) break;
  }
  return null;
}

async function ogImage(pageUrl: string, fetchText: FetchText): Promise<string | null> {
  const html = await fetchText(pageUrl);
  if (!html) return null;
  const head = html.slice(0, HEAD_LIMIT);
  const match = OG_IMAGE.exec(head);
  const url = match?.[1];
  return url && isArtistPhoto(url) ? url : null;
}

export const AppleArtistPhotos = { seed: seedPhotos, snapshot: photoSnapshot, photoFor };
