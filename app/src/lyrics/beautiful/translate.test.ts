import { afterEach, describe, expect, it, vi } from 'vitest';
import { line } from '@/lyrics/model';
import { translateMissingLines } from './translate';

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Beautiful Lyrics translation fallback', () => {
  it('translates only missing lines through Google’s gtx endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      json([
        [
          ['Hello\n', 'こんにちは', null, null, 10],
          ['Thank you', 'ありがとう', null, null, 10],
        ],
      ]),
    );
    vi.stubGlobal('fetch', fetchMock);

    const lines = [
      line(0, 'こんにちは'),
      line(1_000, ''),
      line(2_000, 'さようなら', { translation: 'Goodbye' }),
      line(3_000, 'ありがとう'),
    ];
    const result = await translateMissingLines(lines);

    expect(result).toEqual({ 0: 'Hello', 3: 'Thank you' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = new URL(fetchMock.mock.calls[0]![0] as string);
    expect(url.origin + url.pathname).toBe('https://translate.googleapis.com/translate_a/single');
    expect(url.searchParams.get('client')).toBe('gtx');
    expect(url.searchParams.get('sl')).toBe('auto');
    expect(url.searchParams.get('tl')).toBe('en');
    expect(url.searchParams.get('dt')).toBe('t');
    expect(url.searchParams.get('q')).toBe('こんにちは\nありがとう');
  });

  it('leaves out a translation identical to the original and skips the request when nothing is missing', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json([[['hello', 'hello', null, null, 10]]]));
    vi.stubGlobal('fetch', fetchMock);
    expect(await translateMissingLines([line(0, 'hello')])).toEqual({});

    fetchMock.mockClear();
    expect(
      await translateMissingLines([line(0, 'こんにちは', { translation: 'Hello' }), line(1_000, '')]),
    ).toEqual({});
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('splits long songs into batches under Google’s URL limit', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      const q = new URL(url).searchParams.get('q') ?? '';
      const rows = q.split('\n').map((text) => `EN ${text}`);
      return Promise.resolve(json([rows.map((row, i, all) => [`${row}${i < all.length - 1 ? '\n' : ''}`, 'x'])]));
    });
    vi.stubGlobal('fetch', fetchMock);

    const first = 'あ'.repeat(1_000);
    const second = 'い'.repeat(1_000);
    const third = 'う'.repeat(1_000);
    const result = await translateMissingLines([line(0, first), line(1_000, second), line(2_000, third)]);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result).toEqual({
      0: `EN ${first}`,
      1: `EN ${second}`,
      2: `EN ${third}`,
    });
  });
});
