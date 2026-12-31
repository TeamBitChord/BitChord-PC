import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { mediaKeySkipSec, SKIP_BACK_MS, SKIP_FORWARD_MS, skipTargetMs } from './skip';

// The same cases as PodcastSkipTest.kt.
const cases = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../../fixtures/podcast-skip.json', import.meta.url)), 'utf8'),
) as { skip: { name: string; positionMs: number; durationMs: number; deltaMs: number; expected: number }[] };

describe('podcast skip rule', () => {
  it.each(cases.skip)('$name', (c) => expect(skipTargetMs(c.positionMs, c.durationMs, c.deltaMs)).toBe(c.expected));

  it('skips 15 s back and 30 s forward', () => {
    expect(SKIP_BACK_MS).toBe(15_000);
    expect(SKIP_FORWARD_MS).toBe(30_000);
  });
});

describe('media key skip amounts', () => {
  it('uses the podcast amounts for an episode', () => {
    expect(mediaKeySkipSec(true, false)).toBe(15);
    expect(mediaKeySkipSec(true, true)).toBe(30);
  });

  it('keeps 10 s for music', () => {
    expect(mediaKeySkipSec(false, false)).toBe(10);
    expect(mediaKeySkipSec(undefined, true)).toBe(10);
  });
});
