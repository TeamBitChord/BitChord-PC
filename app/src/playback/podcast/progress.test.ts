import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  advance,
  clearEpisode,
  continueListening,
  type EpisodeProgress,
  episodeMark,
  getEpisode,
  markedPlayed,
  markEpisodePlayed,
  MAX_EPISODES,
  onEpisodesChange,
  recordEpisode,
  resumeAtMs,
} from './progress';

// The same cases as EpisodeProgressTest.kt.
const cases = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../../fixtures/podcast-progress.json', import.meta.url)), 'utf8'),
) as {
  resume: { name: string; progress: EpisodeProgress | null; expected: number }[];
  advance: { name: string; before: EpisodeProgress | null; positionMs: number; durationMs: number; after: EpisodeProgress }[];
};

const memory = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
};

describe('episode progress rules', () => {
  it.each(cases.resume)('resume: $name', (c) => expect(resumeAtMs(c.progress)).toBe(c.expected));
  it.each(cases.advance)('advance: $name', (c) => expect(advance(c.before, c.positionMs, c.durationMs, 1000)).toEqual(c.after));
  it('treats a NaN duration as unknown', () => {
    expect(advance(null, 90_000, Number.NaN, 1).durationMs).toBe(0);
  });
});

describe('episode progress store', () => {
  it('keeps what it saved', () => {
    const s = memory();
    recordEpisode('ep1', 60_000, 3_600_000, 5, s);
    expect(getEpisode('ep1', s)).toEqual({ positionMs: 60_000, durationMs: 3_600_000, played: false, updatedAt: 5 });
  });

  it('drops the least recently touched past the cap', () => {
    const s = memory();
    for (let i = 0; i <= MAX_EPISODES; i++) recordEpisode(`ep${i}`, 60_000, 3_600_000, i, s);
    expect(getEpisode('ep0', s)).toBeNull();
    expect(getEpisode(`ep${MAX_EPISODES}`, s)?.positionMs).toBe(60_000);
  });

  it('starts empty from an unreadable store', () => {
    const s = memory();
    s.setItem('bitchord:episodeProgress', '{not json');
    expect(getEpisode('ep1', s)).toBeNull();
    recordEpisode('ep1', 60_000, 3_600_000, 1, s);
    expect(getEpisode('ep1', s)?.positionMs).toBe(60_000);
  });
});

// The same cases as EpisodeMarkTest.kt.
const uiCases = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../../fixtures/podcast-progress-ui.json', import.meta.url)), 'utf8'),
) as {
  mark: { name: string; progress: EpisodeProgress | null; expected: { kind: string; fraction?: number; leftMs?: number } }[];
  markPlayed: { name: string; before: EpisodeProgress | null; after: EpisodeProgress }[];
};

describe('episode marks', () => {
  it.each(uiCases.mark)('mark: $name', (c) => expect(episodeMark(c.progress)).toEqual(c.expected));
  it.each(uiCases.markPlayed)('markPlayed: $name', (c) => expect(markedPlayed(c.before, 7)).toEqual(c.after));

  it('marks played, clears, and tells listeners each time', () => {
    const s = memory();
    const heard: number[] = [];
    const stop = onEpisodesChange(() => heard.push(1));
    recordEpisode('ep1', 60_000, 3_600_000, 1, s);
    markEpisodePlayed('ep1', 2, s);
    expect(getEpisode('ep1', s)).toEqual({ positionMs: 60_000, durationMs: 3_600_000, played: true, updatedAt: 2 });
    clearEpisode('ep1', s);
    expect(getEpisode('ep1', s)).toBeNull();
    stop();
    recordEpisode('ep2', 60_000, 3_600_000, 3, s);
    expect(heard).toHaveLength(3);
  });
});

// The same cases as ContinueListeningTest.kt.
const continueCases = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../../fixtures/podcast-continue.json', import.meta.url)), 'utf8'),
) as {
  continue: { name: string; limit: number; all: Record<string, EpisodeProgress>; expected: string[] }[];
  advance: { name: string; before: EpisodeProgress | null; positionMs: number; durationMs: number; now: number; after: EpisodeProgress }[];
};

describe('continue listening', () => {
  it.each(continueCases.continue)('continue: $name', (c) =>
    expect(continueListening(c.all, c.limit).map(([id]) => id)).toEqual(c.expected),
  );
  it.each(continueCases.advance)('advance: $name', (c) => expect(advance(c.before, c.positionMs, c.durationMs, c.now)).toEqual(c.after));

  it('shows at most 20 by default', () => {
    const all = Object.fromEntries(
      Array.from({ length: 25 }, (_, i) => [`e${i}`, { positionMs: 900_000, durationMs: 3_600_000, played: false, updatedAt: i, title: `E${i}` }]),
    );
    expect(continueListening(all)).toHaveLength(20);
  });

  it('saves the snapshot with progress, and a save without one keeps the last', () => {
    const s = memory();
    recordEpisode('ep1', 60_000, 3_600_000, 1, s, { title: 'Ep', show: 'Show', artworkUrl: 'art' });
    recordEpisode('ep1', 70_000, 3_600_000, 2, s);
    expect(getEpisode('ep1', s)).toMatchObject({ positionMs: 70_000, title: 'Ep', show: 'Show', artworkUrl: 'art' });
  });
});
