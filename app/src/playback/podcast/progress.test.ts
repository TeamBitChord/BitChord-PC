import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { advance, type EpisodeProgress, getEpisode, MAX_EPISODES, recordEpisode, resumeAtMs } from './progress';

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
