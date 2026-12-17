/**
 * Where each podcast episode was left, so it can resume. A line-for-line port of
 * shared/.../playback/podcast/EpisodeProgress.kt in BitChord; both run the cases
 * in fixtures/podcast-progress.json, so change them together.
 */
export interface EpisodeProgress {
  positionMs: number;
  /** 0 while unknown. */
  durationMs: number;
  played: boolean;
  updatedAt: number;
  /** The episode as last heard, so Continue listening can draw it with no fetch. Absent on older entries. */
  title?: string;
  show?: string;
  artworkUrl?: string;
}

/** The title, show and artwork saved with an episode's progress. */
export type EpisodeSnapshot = Pick<EpisodeProgress, 'title' | 'show' | 'artworkUrl'>;

/** Below this an episode counts as not started, and a played one as not yet replayed. */
export const RESUME_MIN_MS = 15_000;
/** Resume a little before the stop, so the listener catches the sentence again. */
export const REWIND_MS = 5_000;
/** Credits and outros: this close to the end counts as finished. */
export const END_SLACK_MS = 30_000;
export const END_FRACTION = 0.98;
/** The most episodes the store keeps; the least recently touched go first. */
export const MAX_EPISODES = 500;

/** Where to start `p`: 0 if new, played or barely begun, else REWIND_MS before where it stopped. */
export function resumeAtMs(p: EpisodeProgress | null | undefined): number {
  if (!p || p.played || p.positionMs < RESUME_MIN_MS) return 0;
  return Math.max(0, p.positionMs - REWIND_MS);
}

/**
 * `prev` moved to `positionMs`. Near the end it becomes played; a played episode
 * heard again becomes unplayed once past RESUME_MIN_MS, and an unplayed one keeps
 * its point until the listener is RESUME_MIN_MS in. A duration of 0 or less (or
 * NaN) is unknown and keeps the last known one.
 */
export function advance(
  prev: EpisodeProgress | null | undefined,
  positionMs: number,
  durationMs: number,
  now: number,
): EpisodeProgress {
  const duration = durationMs > 0 ? durationMs : (prev?.durationMs ?? 0);
  const position = duration > 0 ? Math.min(Math.max(positionMs, 0), duration) : Math.max(positionMs, 0);
  const nearEnd = duration > 0 && (duration - position <= END_SLACK_MS || position >= duration * END_FRACTION);
  const replaying = prev?.played === true && position < RESUME_MIN_MS;
  // The first save after a track change lands at ~0 s, before the resume seek.
  if (prev && !prev.played && !nearEnd && position < RESUME_MIN_MS) {
    return { ...prev, durationMs: duration, updatedAt: now };
  }
  return {
    positionMs: position,
    durationMs: duration,
    played: nearEnd || replaying,
    updatedAt: now,
    ...(prev && { title: prev.title, show: prev.show, artworkUrl: prev.artworkUrl }),
  };
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;
const KEY = 'bitchord:episodeProgress';

/** What an episode's row shows: nothing, a bar `fraction` full with `leftMs` to go, or the played tick. */
export type EpisodeMark = { kind: 'none' } | { kind: 'started'; fraction: number; leftMs: number } | { kind: 'played' };

/** The mark for `p`. A bar only where a tap resumes (`resumeAtMs`), so the two never disagree. */
export function episodeMark(p: EpisodeProgress | null | undefined): EpisodeMark {
  if (!p) return { kind: 'none' };
  if (p.played) return { kind: 'played' };
  if (resumeAtMs(p) > 0 && p.durationMs > 0) {
    return { kind: 'started', fraction: Math.min(1, Math.max(0, p.positionMs / p.durationMs)), leftMs: p.durationMs - p.positionMs };
  }
  return { kind: 'none' };
}

/** "Mark as played": played, keeping the position and duration already known. */
export function markedPlayed(prev: EpisodeProgress | null | undefined, now: number): EpisodeProgress {
  return prev ? { ...prev, played: true, updatedAt: now } : { positionMs: 0, durationMs: 0, played: true, updatedAt: now };
}

const listeners = new Set<() => void>();
let version = 0;

/** Called after any episode's progress changes in this tab. */
export function onEpisodesChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Bumped on every change, so readers can cache what they parsed. */
export const episodesVersion = () => version;

function save(all: Record<string, EpisodeProgress>, storage: Store) {
  try {
    storage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Storage full or blocked: the episode just won't resume.
  }
  version++;
  for (const listener of listeners) listener();
}

function load(storage: Store): Record<string, EpisodeProgress> {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(KEY) ?? '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, EpisodeProgress>) : {};
  } catch {
    return {}; // A corrupt entry costs the resume points, never playback.
  }
}

export function getAllEpisodes(storage: Store = localStorage): Record<string, EpisodeProgress> {
  return load(storage);
}

export function getEpisode(videoId: string, storage: Store = localStorage): EpisodeProgress | null {
  return load(storage)[videoId] ?? null;
}

/**
 * The episode is at `positionMs`: save it, marking it played near the end.
 * `snapshot` refreshes its title, show and artwork; what it leaves out keeps the last.
 */
export function recordEpisode(
  videoId: string,
  positionMs: number,
  durationMs: number,
  now = Date.now(),
  storage: Store = localStorage,
  snapshot: EpisodeSnapshot = {},
): void {
  const all = load(storage);
  const next = advance(all[videoId], positionMs, durationMs, now);
  all[videoId] = {
    ...next,
    title: snapshot.title ?? next.title,
    show: snapshot.show ?? next.show,
    artworkUrl: snapshot.artworkUrl ?? next.artworkUrl,
  };
  const ids = Object.keys(all);
  if (ids.length > MAX_EPISODES) {
    ids.sort((a, b) => all[a]!.updatedAt - all[b]!.updatedAt);
    for (const id of ids.slice(0, ids.length - MAX_EPISODES)) delete all[id];
  }
  save(all, storage);
}

/** "Mark as played", from a row's menu. */
export function markEpisodePlayed(videoId: string, now = Date.now(), storage: Store = localStorage): void {
  const all = load(storage);
  all[videoId] = markedPlayed(all[videoId], now);
  save(all, storage);
}

/** "Mark as unplayed": forget the episode, so it plays from the top. */
export function clearEpisode(videoId: string, storage: Store = localStorage): void {
  const all = load(storage);
  if (!(videoId in all)) return;
  delete all[videoId];
  save(all, storage);
}

/** The most episodes Continue listening shows. */
export const CONTINUE_LIMIT = 20;

/**
 * Continue listening: episodes a tap resumes (a `started` mark) that the shelf
 * can draw without a fetch (a snapshot), most recently heard first.
 */
export function continueListening(
  all: Record<string, EpisodeProgress>,
  limit = CONTINUE_LIMIT,
): [string, EpisodeProgress][] {
  return Object.entries(all)
    .filter(([, p]) => episodeMark(p).kind === 'started' && p.title != null)
    .sort(([, a], [, b]) => b.updatedAt - a.updatedAt)
    .slice(0, limit);
}
