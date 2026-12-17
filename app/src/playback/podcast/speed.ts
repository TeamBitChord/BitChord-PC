/**
 * The speed each podcast show plays at. A line-for-line port of
 * shared/.../playback/podcast/ShowSpeed.kt in BitChord; both run the cases in
 * fixtures/podcast-speed.json, so change them together.
 */

/** The speeds a tap on the episode speed button steps through, from 1×. */
export const SPEED_STEPS = [1, 1.2, 1.5, 1.75, 2, 0.8];
/** The most shows whose speed is kept; the least recently set go first. */
export const MAX_SHOWS = 200;

/** The step after `current`; a speed off the list goes back to 1×. */
export function nextSpeed(current: number): number {
  const i = SPEED_STEPS.indexOf(current);
  return i < 0 ? 1 : SPEED_STEPS[(i + 1) % SPEED_STEPS.length]!;
}

/** A show's key: its name, trimmed and lower-cased. No row carries a show id, so the name stands in. */
export function showKey(name: string | null | undefined): string | null {
  return name?.trim().toLowerCase() || null;
}

/** What an item plays at: an episode its show's saved speed, else 1×; music `musicSpeed`. A party plays everyone at `musicSpeed`. */
export function speedFor(isPodcast: boolean, saved: number | null, musicSpeed: number, inParty: boolean): number {
  return !isPodcast || inParty ? musicSpeed : (saved ?? 1);
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;
type Entry = { speed: number; updatedAt: number };
const KEY = 'bitchord:showSpeed';

function load(storage: Store): Record<string, Entry> {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(KEY) ?? '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, Entry>) : {};
  } catch {
    return {}; // A corrupt entry costs the saved speeds, never playback.
  }
}

export function getShowSpeed(show: string | null, storage: Store = localStorage): number | null {
  return show ? (load(storage)[show]?.speed ?? null) : null;
}

export function setShowSpeed(show: string, speed: number, now = Date.now(), storage: Store = localStorage): void {
  const all = load(storage);
  all[show] = { speed, updatedAt: now };
  const shows = Object.keys(all);
  if (shows.length > MAX_SHOWS) {
    shows.sort((a, b) => all[a]!.updatedAt - all[b]!.updatedAt);
    for (const s of shows.slice(0, shows.length - MAX_SHOWS)) delete all[s];
  }
  try {
    storage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Storage full or blocked: the show just plays at 1× next time.
  }
}
