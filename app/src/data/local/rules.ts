import { LOCAL_GROUP_PREFIX } from './ids';

/**
 * The phone's Local Music rules, for files read from a folder rather than
 * MediaStore rows: which files count as music and how their tags are cleaned
 * up (shared/.../data/LocalMusicRules.kt), and the albums, artists and
 * folders they group into, with the page ids those groupings are addressed by
 * (shared/.../data/LocalGroups.kt). A library groups and names its tracks here
 * as it does on the phone.
 */

/** LocalMusicRules.MIN_LOCAL_MUSIC_DURATION_MS. */
const MIN_MUSIC_MS = 30_000;

/** LocalMusicRules.localMusicExtensions, of the formats the scan lists (scan.ts AUDIO_FILE). WAV is left out on purpose: the filter hides it, as the phone's does. */
const MUSIC_EXTENSIONS = new Set(['mp3', 'm4a', 'mp4', 'flac', 'ogg', 'oga', 'opus', 'aac']);

const NON_MUSIC_PATH_SEGMENTS = [
  '/alarms/',
  '/notifications/',
  '/ringtones/',
  '/podcasts/',
  '/audiobooks/',
  '/recordings/',
  '/voice recorder/',
  '/sound_recorder/',
  '/call_rec/',
  '/whatsapp voice notes/',
];

/** Kotlin's substringAfterLast(char, missing). */
const after = (s: string, c: string, missing = s) => (s.includes(c) ? s.slice(s.lastIndexOf(c) + 1) : missing);
/** Kotlin's substringBeforeLast(char, missing). */
const before = (s: string, c: string, missing = s) => (s.includes(c) ? s.slice(0, s.lastIndexOf(c)) : missing);
const extensionOf = (name: string) => after(name, '.', '').toLowerCase();

/**
 * The "Filter non-music audio" rule (LocalMusicRules.isEligibleLocalMusic):
 * no clip under 30 s (0 is an unknown length, and kept), only music
 * extensions, and nothing from a recorder, ringtone or podcast folder.
 */
export function isEligibleLocalMusic(durationMs: number, path: string): boolean {
  const ms = Math.trunc(durationMs);
  if (ms >= 1 && ms < MIN_MUSIC_MS) return false;
  if (!MUSIC_EXTENSIONS.has(extensionOf(path))) return false;
  const lower = path.toLowerCase();
  return !NON_MUSIC_PATH_SEGMENTS.some((segment) => lower.includes(segment));
}

/** LocalMusicRules.cleanTag: null for a blank tag, or what a scanner writes for none. */
export function localCleanTag(raw: string | null | undefined): string | null {
  return raw == null || raw.trim() === '' || raw === '<unknown>' ? null : raw;
}

/** LocalMusicRules.removeAudioExtension. */
function removeAudioExtension(name: string): string {
  const extension = extensionOf(name);
  if (!MUSIC_EXTENSIONS.has(extension) && extension !== 'wav') return name;
  const stem = before(name, '.');
  return stem.trim() ? stem : name;
}

/** A track's title: the title tag without a stray audio extension, else the file name without its own. */
export function localTitle(tag: string | null | undefined, fileName: string): string {
  const clean = localCleanTag(tag);
  if (clean !== null) return removeAudioExtension(clean);
  const stem = before(fileName, '.');
  return stem.trim() ? stem : fileName;
}

/** LocalMusicRules.trackNumberFromTag: "3" or "3/12" as 3; null when it isn't a track number. */
export function localTrackNumber(raw: string | null | undefined): number | null {
  if (raw == null) return null;
  const head = raw.split('/')[0]!.trim();
  if (!/^[+-]?\d+$/.test(head)) return null;
  const n = Number(head);
  return n >= 1 && n <= 999 ? n : null;
}

// ---- Groupings (LocalGroups.kt) --------------------------------------------------------

/** One file as the groupings read it: [path] is under the chosen folder, led by its name (`/Music/Rock/song.mp3`). */
export interface LocalRow {
  title: string;
  artist: string;
  album: string | null;
  path: string;
  trackNumber: number | null;
  thumbnailUrl: string | null;
}

export type LocalGroupKind = 'album' | 'artist' | 'folder';

/** One album, artist or directory, its songs as positions in the rows it was built from, in its page's order. */
export interface LocalGroupRow {
  browseId: string;
  title: string;
  /** An album's artist, a directory's place, or blank for an artist. */
  subtitle: string;
  thumbnailUrl: string | null;
  kind: LocalGroupKind;
  songs: number[];
}

// `local:group:album:Some: Name`: the name, which may hold colons of its own, is everything after the kind.
const pageId = (kind: LocalGroupKind, name: string) => `${LOCAL_GROUP_PREFIX}${kind}:${name}`;

export const localAlbumPageId = (name: string) => pageId('album', name);
export const localArtistPageId = (name: string) => pageId('artist', name);

function parse(browseId: string): { kind: LocalGroupKind; name: string } | null {
  if (!browseId.startsWith(LOCAL_GROUP_PREFIX)) return null;
  const rest = browseId.slice(LOCAL_GROUP_PREFIX.length);
  const kind = rest.split(':', 1)[0];
  if (kind !== 'album' && kind !== 'artist' && kind !== 'folder') return null;
  return { kind, name: rest.slice(kind.length + 1) };
}

/** What kind of grouping [browseId] is, or null if it isn't one. */
export const localGroupKind = (browseId: string): LocalGroupKind | null => parse(browseId)?.kind ?? null;

/** Kotlin's String.CASE_INSENSITIVE_ORDER, near enough for titles. */
const caseless = (a: string, b: string) => {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return x < y ? -1 : x > y ? 1 : 0;
};

type Song = LocalRow & { i: number };

const byTitle = (songs: Song[]) => [...songs].sort((a, b) => caseless(a.title, b.title));

/** Release order: by track number, untagged rows after tagged ones, then title. As listed when none is tagged. */
function forAlbum(songs: Song[]): Song[] {
  if (!songs.some((s) => s.trackNumber !== null)) return songs;
  return [...songs].sort((a, b) => (a.trackNumber ?? Number.MAX_SAFE_INTEGER) - (b.trackNumber ?? Number.MAX_SAFE_INTEGER) || caseless(a.title, b.title));
}

/** The directory a file sits in. */
const directoryOf = (song: LocalRow) => before(song.path, '/');

/** Kotlin's groupBy: first-seen order. */
function groupBy<K>(songs: Song[], key: (s: Song) => K): Map<K, Song[]> {
  const groups = new Map<K, Song[]>();
  for (const s of songs) {
    const k = key(s);
    const list = groups.get(k);
    if (list) list.push(s);
    else groups.set(k, [s]);
  }
  return groups;
}

const row = (browseId: string, title: string, subtitle: string, thumbnailUrl: string | null, kind: LocalGroupKind, songs: Song[]): LocalGroupRow => ({
  browseId,
  title,
  subtitle,
  thumbnailUrl,
  kind,
  songs: songs.map((s) => s.i),
});

const firstArt = (songs: Song[]) => songs.find((s) => s.thumbnailUrl !== null)?.thumbnailUrl ?? null;

const album = (name: string, songs: Song[]) =>
  row(localAlbumPageId(name), name, songs[0]?.artist ?? '', firstArt(songs), 'album', forAlbum(songs));

// No cover of their own: a track's sleeve is not a picture of whoever made it.
const artist = (name: string, songs: Song[]) => row(localArtistPageId(name), name, '', null, 'artist', byTitle(songs));

// The place without its leading slash: `/Music/Rock/Live` is in `Music/Rock`.
const folder = (path: string, songs: Song[]) =>
  row(pageId('folder', path), after(path, '/'), before(path, '/').slice(1), firstArt(songs), 'folder', byTitle(songs));

const songsOf = (rows: LocalRow[]): Song[] => rows.map((r, i) => ({ ...r, i }));
const byGroupTitle = (a: LocalGroupRow, b: LocalGroupRow) => caseless(a.title, b.title);

/** The Albums tab, from the files' album tags; a track that names no album is the Songs tab's alone. */
export function localAlbums(rows: LocalRow[]): LocalGroupRow[] {
  const groups = [...groupBy(songsOf(rows), (s) => s.album)].flatMap(([name, songs]) => (name === null ? [] : [album(name, songs)]));
  return groups.sort(byGroupTitle);
}

/** The Artists tab, by name. */
export function localArtists(rows: LocalRow[]): LocalGroupRow[] {
  return [...groupBy(songsOf(rows), (s) => s.artist)].map(([name, songs]) => artist(name, songs)).sort(byGroupTitle);
}

/** The Folders tab: every directory holding any of the songs, the subtitle telling same-named ones apart. */
export function localFolders(rows: LocalRow[]): LocalGroupRow[] {
  const groups = [...groupBy(songsOf(rows), directoryOf)].map(([path, songs]) => folder(path, songs));
  return groups.sort((a, b) => byGroupTitle(a, b) || (a.subtitle < b.subtitle ? -1 : a.subtitle > b.subtitle ? 1 : 0));
}

/** The page [browseId] names, rebuilt from the rows by its id alone; null if it isn't a grouping. */
export function localGroup(browseId: string, rows: LocalRow[]): LocalGroupRow | null {
  const group = parse(browseId);
  if (!group) return null;
  const all = songsOf(rows);
  if (group.kind === 'album') return album(group.name, forAlbum(all.filter((s) => s.album === group.name)));
  if (group.kind === 'folder') return folder(group.name, all.filter((s) => directoryOf(s) === group.name));
  return artist(group.name, all.filter((s) => s.artist === group.name));
}

/** Whether the rows are one album's own tracks, numbered by their tags (LocalGroups.kt useTrackTags). */
export function localUseTrackTags(rows: LocalRow[]): boolean {
  if (!rows.length || !rows.some((r) => r.trackNumber !== null)) return false;
  const name = rows[0]!.album;
  return name !== null && rows.every((r) => r.album === name);
}
