// Podcast skip controls. A line-for-line port of PodcastSkip.kt in BitChord;
// both run fixtures/podcast-skip.json, so a rule changed here must change there.

/** Back far enough to hear a missed sentence again. */
export const SKIP_BACK_MS = 15_000;
/** Forward far enough to clear an ad read in a tap or two. */
export const SKIP_FORWARD_MS = 30_000;
/** How close to the end a forward skip may land: the episode still ends by itself. */
const END_GUARD_MS = 1_000;
/** What the OS media keys move music by when they don't say. */
const MUSIC_MEDIA_KEY_SEC = 10;

/**
 * Where a skip of `deltaMs` from `positionMs` lands in an episode `durationMs`
 * long: never before 0, and never into the last second. A duration of 0 or
 * less is unknown and clamps at 0 only.
 */
export function skipTargetMs(positionMs: number, durationMs: number, deltaMs: number): number {
  const target = Math.max(0, positionMs + deltaMs);
  if (durationMs <= 0 || deltaMs <= 0) return target;
  // Already inside the guard: stay put rather than step backwards.
  return Math.min(target, Math.max(positionMs, durationMs - END_GUARD_MS));
}

/** The seconds a media key moves by when the OS gives no offset. */
export function mediaKeySkipSec(isPodcast: boolean | undefined, forward: boolean): number {
  if (!isPodcast) return MUSIC_MEDIA_KEY_SEC;
  return (forward ? SKIP_FORWARD_MS : SKIP_BACK_MS) / 1000;
}
