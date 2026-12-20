// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  detectScriptLanguage,
  fetchRomanization,
  fetchTranslation,
  hasNonLatin,
  resolveTargetLanguage,
} from './translate';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('lyrics translate & romanize', () => {
  it('detects non-Latin scripts and dominant language', () => {
    expect(hasNonLatin('Hello world')).toBe(false);
    expect(hasNonLatin('こんにちは世界')).toBe(true);
    expect(hasNonLatin('안녕하세요')).toBe(true);

    expect(detectScriptLanguage(['Hello', '君の名は', 'さくら'])).toBe('ja');
    expect(detectScriptLanguage(['사랑해요', '안녕'])).toBe('ko');
    expect(detectScriptLanguage(['Plain English'])).toBe('auto');
    expect(resolveTargetLanguage('id')).toBe('id');
  });

  it('batches romanization for non-Latin lines and skips pure Latin lines', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify([[[null, null, null, 'konnichiwa 0000 sayonara']]]), { status: 200 }),
    );

    const out = await fetchRomanization(['Hello', 'こんにちは', 'さようなら', 'こんにちは']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(out).toEqual([null, 'konnichiwa', 'sayonara', 'konnichiwa']);
  });

  it('batches and deduplicates translations', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify([[['Halo\n\n;\n\nDunia']]]), { status: 200 }),
    );

    const out = await fetchTranslation(['Hello', 'World', 'Hello', '♪'], 'id');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(out).toEqual(['Halo', 'Dunia', 'Halo', null]);
  });
});
