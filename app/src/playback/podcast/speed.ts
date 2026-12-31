/**
 * The speed each podcast show plays at. The steps and the show key are those of
 * shared/.../playback/podcast/ShowSpeed.kt in BitChord; both run the cases in
 * fixtures/podcast-speed.json, so change them together.
 */

/** The speeds a tap on the episode speed button steps through, from 1×. */
export const SPEED_STEPS = [1, 1.2, 1.5, 1.75, 2, 0.8];

/** The step after `current`; a speed off the list goes back to 1×. */
export function nextSpeed(current: number): number {
  const i = SPEED_STEPS.indexOf(current);
  return i < 0 ? 1 : SPEED_STEPS[(i + 1) % SPEED_STEPS.length]!;
}

/** A show's key: its name, trimmed and lower-cased. No row carries a show id, so the name stands in. */
export function showKey(name: string | null | undefined): string | null {
  return name?.trim().toLowerCase() || null;
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;
const KEY = 'bitchord:showSpeed';

function load(storage: Store): Record<string, number> {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(KEY) ?? '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, number>) : {};
  } catch {
    return {}; // A corrupt entry costs the saved speeds, never playback.
  }
}

export function getShowSpeed(show: string | null, storage: Store = localStorage): number | null {
  const speed = show && load(storage)[show];
  return typeof speed === 'number' ? speed : null;
}

export function setShowSpeed(show: string, speed: number, storage: Store = localStorage): void {
  try {
    storage.setItem(KEY, JSON.stringify({ ...load(storage), [show]: speed }));
  } catch {
    // Storage full: the show just plays at 1× next time.
  }
}
