import { afterEach, describe, expect, it, vi } from 'vitest';
import { line } from '@/lyrics/model';
import { translateMissingLines } from './translate';

const bridge = vi.hoisted(() => ({ current: null as { call: ReturnType<typeof vi.fn> } | null }));
vi.mock('@/extension/bridge', () => ({ getBridge: () => bridge.current }));

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

afterEach(() => {
  vi.unstubAllGlobals();
  bridge.current = null;
});

describe('Beautiful Lyrics translation fallback', () => {
  it('translates only missing lines through Google’s translate endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json([['Hello\nThank you', 'ja']]));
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
    expect(url.origin + url.pathname).toBe('https://translate.googleapis.com/translate_a/t');
    expect(url.searchParams.get('client')).toBe('dict-chrome-ex');
    expect(url.searchParams.get('sl')).toBe('auto');
    expect(url.searchParams.get('tl')).toBe('en');
    expect(url.searchParams.get('q')).toBe('こんにちは\nありがとう');
  });

  it('falls back to the extension bridge when CORS blocks the page request', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetchMock);
    const call = vi.fn().mockResolvedValue({
      status: 200,
      headers: { 'content-type': 'application/json' },
      url: 'https://translate.googleapis.com/translate_a/single',
      bodyEncoding: 'text',
      body: JSON.stringify([['Hello', 'ja']]),
    });
    bridge.current = { call };

    expect(await translateMissingLines([line(0, 'こんにちは')])).toEqual({ 0: 'Hello' });
    expect(call).toHaveBeenCalledTimes(1);
    const [method, params, options] = call.mock.calls[0]!;
    expect(method).toBe('lyrics.fetch');
    expect((params as { url: string }).url).toMatch(/^https:\/\/translate\.googleapis\.com\/translate_a\/t\?/);
    expect(options).toEqual({ timeoutMs: 15_000 });
  });

  it('leaves out a translation identical to the original and skips the request when nothing is missing', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json([['hello', 'en']]));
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
      return Promise.resolve(json([[rows.join('\n'), 'ja']]));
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
