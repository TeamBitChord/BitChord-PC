import { Check } from 'lucide-react';
import { useMemo, useSyncExternalStore } from 'react';
import {
  type EpisodeMark,
  episodeMark,
  type EpisodeProgress,
  episodesVersion,
  getAllEpisodes,
  onEpisodesChange,
} from '@/playback/podcast/progress';
import { formatDuration } from './links';

let seen = -1;
let episodes: Record<string, EpisodeProgress> = {};

/** The store, parsed once per change rather than once per row. */
export function allEpisodes(): Record<string, EpisodeProgress> {
  if (seen !== episodesVersion()) {
    try {
      episodes = getAllEpisodes();
    } catch {
      episodes = {}; // Storage blocked: no marks.
    }
    seen = episodesVersion();
  }
  return episodes;
}

/**
 * Where podcast episode `videoId` was left, following its saves. Only this row's
 * own mark is compared, so another episode's save doesn't re-render it.
 * shortcut: follows this tab only; listen for the `storage` event if marks must cross tabs.
 */
export function useEpisodeMark(videoId: string, isPodcast: boolean | undefined): EpisodeMark {
  const key = useSyncExternalStore(onEpisodesChange, () =>
    isPodcast ? JSON.stringify(episodeMark(allEpisodes()[videoId])) : '{"kind":"none"}',
  );
  return useMemo(() => JSON.parse(key) as EpisodeMark, [key]);
}

/** What a screen reader hears for the mark: "Played", or the time still to hear. */
export function episodeMarkText(mark: EpisodeMark): string | null {
  if (mark.kind === 'played') return 'Played';
  if (mark.kind === 'started') return `${formatDuration(mark.leftMs / 1000)} left`;
  return null;
}

/** A started episode's bar, along the bottom of the artwork it sits over (a `relative` parent). */
export function EpisodeProgressBar({ mark }: { mark: EpisodeMark }) {
  if (mark.kind !== 'started') return null;
  return (
    <span className="pointer-events-none absolute inset-x-1 bottom-1 h-1 overflow-hidden rounded-pill bg-black/55" aria-hidden="true">
      <span className="block h-full bg-key" style={{ width: `${mark.fraction * 100}%` }} />
    </span>
  );
}

/** A played episode's tick, beside its title, plus the mark's hidden text for screen readers. */
export function EpisodeMarkLabel({ mark }: { mark: EpisodeMark }) {
  const text = episodeMarkText(mark);
  if (!text) return null;
  return (
    <>
      {mark.kind === 'played' && <Check size={14} strokeWidth={2.5} className="ms-1.5 shrink-0 text-secondary" aria-hidden="true" />}
      <span className="sr-only">, {text}</span>
    </>
  );
}
