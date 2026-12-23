import { create } from 'zustand';
import { LYRICS_SOURCES, orderedSources, type LyricsSourceId } from './sources';

export const MIN_LYRICS_OFFSET_MS = -5_000;
export const MAX_LYRICS_OFFSET_MS = 5_000;
export const LYRICS_OFFSET_STEP_MS = 100;

export function normalizeLyricsOffsetMs(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(MIN_LYRICS_OFFSET_MS, Math.min(MAX_LYRICS_OFFSET_MS, Math.round(value)));
}

/** Shifts playback time by user offset: positive values delay lyrics, negative bring them forward. */
export function adjustedLyricsPositionMs(positionMs: number, offsetMs: number): number {
  return Math.max(0, positionMs - offsetMs);
}

/** Inverts [adjustedLyricsPositionMs] so tapping a lyric seeks the audio to match the displayed offset. */
export function adjustedLyricsSeekTargetSec(lineTimeMs: number, offsetMs: number): number {
  return Math.max(0, (lineTimeMs + offsetMs) / 1000);
}

export function formatLyricsOffset(offsetMs: number): string {
  const sec = offsetMs / 1000;
  return `${sec >= 0 ? '+' : ''}${sec.toFixed(1)} s`;
}

export const MIN_LYRICS_SCALE = 80;
export const MAX_LYRICS_SCALE = 200;

export function normalizeLyricsScale(value: number): number {
  if (!Number.isFinite(value)) return 100;
  return Math.max(MIN_LYRICS_SCALE, Math.min(MAX_LYRICS_SCALE, Math.round(value)));
}

/**
 * Which lyric providers are asked, and in what order (the desktop's lyric
 * settings). Kept in localStorage and synced to desktop config/settings.json.
 */
interface LyricsSettings {
  order: LyricsSourceId[];
  disabled: LyricsSourceId[];
  /** Keep looking past a line-timed answer for a word-timed one (LyricsRepository.prioritizeSyllableSync). */
  preferSyllables: boolean;
  /** Positive values delay synced lyrics; negative values bring them forward. */
  offsetMs: number;
  /** Apple Music on Mac: the current line sits above the middle, and the lines already sung drop out. */
  macOsLyrics: boolean;
  /** Full-screen lyric line size, as a percentage of the window's own step. */
  lyricScale: number;
  /** Apple Music: the full-screen backdrop's colour masses drift, stretch and merge. */
  movingBlobs: boolean;
  /** Drives the full-screen backdrop's brightness and scale from the music's loudness. */
  reactiveBackdrop: boolean;
  setEnabled: (id: LyricsSourceId, on: boolean) => void;
  move: (id: LyricsSourceId, by: -1 | 1) => void;
  setPreferSyllables: (on: boolean) => void;
  setOffsetMs: (ms: number) => void;
  setMacOsLyrics: (on: boolean) => void;
  setLyricScale: (percent: number) => void;
  setMovingBlobs: (on: boolean) => void;
  setReactiveBackdrop: (on: boolean) => void;
  hydrate: (
    saved: Partial<
      Pick<
        LyricsSettings,
        | 'order'
        | 'disabled'
        | 'preferSyllables'
        | 'offsetMs'
        | 'macOsLyrics'
        | 'lyricScale'
        | 'movingBlobs'
        | 'reactiveBackdrop'
      >
    >,
  ) => void;
  reset: () => void;
}

const KEY = 'bitchord:lyrics';
type Saved = Pick<
  LyricsSettings,
  | 'order'
  | 'disabled'
  | 'preferSyllables'
  | 'offsetMs'
  | 'macOsLyrics'
  | 'lyricScale'
  | 'movingBlobs'
  | 'reactiveBackdrop'
>;
const OFFERED = new Set<string>(LYRICS_SOURCES.map((s) => s.id));

const DEFAULTS: Saved = {
  order: LYRICS_SOURCES.map((s) => s.id),
  disabled: [],
  preferSyllables: false,
  offsetMs: 0,
  macOsLyrics: false,
  lyricScale: 100,
  movingBlobs: true,
  reactiveBackdrop: true,
};

function sanitize(saved: Partial<Saved>): Saved {
  return {
    order: orderedSources(saved.order ?? DEFAULTS.order),
    disabled: (saved.disabled ?? DEFAULTS.disabled).filter((id): id is LyricsSourceId => OFFERED.has(id)),
    preferSyllables: typeof saved.preferSyllables === 'boolean' ? saved.preferSyllables : DEFAULTS.preferSyllables,
    offsetMs: typeof saved.offsetMs === 'number' ? normalizeLyricsOffsetMs(saved.offsetMs) : DEFAULTS.offsetMs,
    macOsLyrics: typeof saved.macOsLyrics === 'boolean' ? saved.macOsLyrics : DEFAULTS.macOsLyrics,
    lyricScale: typeof saved.lyricScale === 'number' ? normalizeLyricsScale(saved.lyricScale) : DEFAULTS.lyricScale,
    movingBlobs: typeof saved.movingBlobs === 'boolean' ? saved.movingBlobs : DEFAULTS.movingBlobs,
    reactiveBackdrop: typeof saved.reactiveBackdrop === 'boolean' ? saved.reactiveBackdrop : DEFAULTS.reactiveBackdrop,
  };
}

function load(): Saved {
  try {
    return sanitize(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>);
  } catch {
    return DEFAULTS;
  }
}

export const useLyricsSettings = create<LyricsSettings>()((set, get) => {
  const save = (change: Partial<Saved>) => {
    set(change);
    const { order, disabled, preferSyllables, offsetMs, macOsLyrics, lyricScale, movingBlobs, reactiveBackdrop } =
      get();
    localStorage.setItem(
      KEY,
      JSON.stringify({
        order,
        disabled,
        preferSyllables,
        offsetMs,
        macOsLyrics,
        lyricScale,
        movingBlobs,
        reactiveBackdrop,
      }),
    );
  };
  return {
    ...load(),
    setEnabled: (id, on) => save({ disabled: on ? get().disabled.filter((d) => d !== id) : [...new Set([...get().disabled, id])] }),
    move: (id, by) => {
      const order = [...get().order];
      const at = order.indexOf(id);
      const to = at + by;
      if (at < 0 || to < 0 || to >= order.length) return;
      [order[at], order[to]] = [order[to]!, order[at]!];
      save({ order });
    },
    setPreferSyllables: (preferSyllables) => save({ preferSyllables }),
    setOffsetMs: (value) => {
      const normalized = normalizeLyricsOffsetMs(value);
      if (normalized !== get().offsetMs) save({ offsetMs: normalized });
    },
    setMacOsLyrics: (macOsLyrics) => save({ macOsLyrics }),
    setLyricScale: (value) => {
      const normalized = normalizeLyricsScale(value);
      if (normalized !== get().lyricScale) save({ lyricScale: normalized });
    },
    setMovingBlobs: (movingBlobs) => save({ movingBlobs }),
    setReactiveBackdrop: (reactiveBackdrop) => save({ reactiveBackdrop }),
    hydrate: (saved) => {
      const current = get();
      save(
        sanitize({
          order: current.order,
          disabled: current.disabled,
          preferSyllables: current.preferSyllables,
          offsetMs: current.offsetMs,
          macOsLyrics: current.macOsLyrics,
          lyricScale: current.lyricScale,
          movingBlobs: current.movingBlobs,
          reactiveBackdrop: current.reactiveBackdrop,
          ...saved,
        }),
      );
    },
    reset: () => save({ order: DEFAULTS.order, disabled: DEFAULTS.disabled, preferSyllables: DEFAULTS.preferSyllables }),
  };
});

/** The sources that will be asked, in the order they're asked. */
export function enabledSources(): LyricsSourceId[] {
  const { order, disabled } = useLyricsSettings.getState();
  return order.filter((id) => !disabled.includes(id));
}
