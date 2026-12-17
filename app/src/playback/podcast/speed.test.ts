import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { getShowSpeed, MAX_SHOWS, nextSpeed, setShowSpeed, showKey, speedFor } from './speed';

// The same cases as ShowSpeedTest.kt.
const cases = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../../fixtures/podcast-speed.json', import.meta.url)), 'utf8'),
) as {
  next: { name: string; current: number; expected: number }[];
  key: { name: string; showName: string | null; expected: string | null }[];
  speedFor: { name: string; isPodcast: boolean; saved: number | null; musicSpeed: number; inParty: boolean; expected: number }[];
};

const memory = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
};

describe('show speed rules', () => {
  it.each(cases.next)('next: $name', (c) => expect(nextSpeed(c.current)).toBe(c.expected));
  it.each(cases.key)('key: $name', (c) => expect(showKey(c.showName)).toBe(c.expected));
  it.each(cases.speedFor)('speedFor: $name', (c) =>
    expect(speedFor(c.isPodcast, c.saved, c.musicSpeed, c.inParty)).toBe(c.expected),
  );
});

describe('show speed store', () => {
  it('keeps what it saved', () => {
    const s = memory();
    setShowSpeed('financial audit', 1.5, 1, s);
    expect(getShowSpeed('financial audit', s)).toBe(1.5);
    expect(getShowSpeed('another show', s)).toBeNull();
    expect(getShowSpeed(null, s)).toBeNull();
  });

  it('drops the least recently set past the cap', () => {
    const s = memory();
    for (let i = 0; i <= MAX_SHOWS; i++) setShowSpeed(`show${i}`, 1.2, i, s);
    expect(getShowSpeed('show0', s)).toBeNull();
    expect(getShowSpeed(`show${MAX_SHOWS}`, s)).toBe(1.2);
  });

  it('starts empty from an unreadable store', () => {
    const s = memory();
    s.setItem('bitchord:showSpeed', '{not json');
    expect(getShowSpeed('financial audit', s)).toBeNull();
    setShowSpeed('financial audit', 2, 1, s);
    expect(getShowSpeed('financial audit', s)).toBe(2);
  });
});
