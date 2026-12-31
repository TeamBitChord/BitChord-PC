import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { getShowSpeed, nextSpeed, setShowSpeed, showKey } from './speed';

// The same cases as ShowSpeedTest.kt. Its speedFor ones are the phone's own: here only an episode outside a party reads a saved speed.
const cases = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../../fixtures/podcast-speed.json', import.meta.url)), 'utf8'),
) as {
  next: { name: string; current: number; expected: number }[];
  key: { name: string; showName: string | null; expected: string | null }[];
};

const memory = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
};

describe('show speed rules', () => {
  it.each(cases.next)('next: $name', (c) => expect(nextSpeed(c.current)).toBe(c.expected));
  it.each(cases.key)('key: $name', (c) => expect(showKey(c.showName)).toBe(c.expected));
});

describe('show speed store', () => {
  it('keeps what it saved', () => {
    const s = memory();
    setShowSpeed('financial audit', 1.5, s);
    expect(getShowSpeed('financial audit', s)).toBe(1.5);
    expect(getShowSpeed('another show', s)).toBeNull();
    expect(getShowSpeed(null, s)).toBeNull();
  });

  it('starts empty from an unreadable store', () => {
    const s = memory();
    s.setItem('bitchord:showSpeed', '{not json');
    expect(getShowSpeed('financial audit', s)).toBeNull();
    setShowSpeed('financial audit', 2, s);
    expect(getShowSpeed('financial audit', s)).toBe(2);
  });
});
