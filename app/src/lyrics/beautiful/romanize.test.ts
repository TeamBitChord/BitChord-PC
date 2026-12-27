import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { line, type LyricLine } from '@/lyrics/model';
import { toBeautifulLyrics } from './convert';
import { romanizationTarget } from './languages';
import { dictionaryPath as dictionaryPathFor, romanizeLyrics } from './romanize';

const word = (text: string, startMs: number, endMs: number) => ({ text, startMs, endMs, syllables: [] });
const splitWord = (text: string, startMs: number, pieceMs: number, pieces: string[]) => {
  let char = 0;
  let ms = startMs;
  const syllables = pieces.map((piece) => {
    const part = { startMs: ms, endMs: ms + pieceMs, startChar: char, endChar: char + piece.length };
    char += piece.length;
    ms += pieceMs;
    return part;
  });
  return { text, startMs, endMs: ms, syllables };
};
const dictionaryPath = fileURLToPath(new URL('../../../public/kuromoji/', import.meta.url));

describe('Beautiful Lyrics romanization', () => {
  it('resolves the dictionary from the origin root on nested app routes', () => {
    expect(dictionaryPathFor('http://localhost:5173/home')).toBe('/kuromoji/');
    expect(dictionaryPathFor('http://localhost:5173/album/MPREb_123')).toBe('/kuromoji/');
    expect(dictionaryPathFor('app://bitchord/playlist/VLLM')).toBe('/kuromoji/');
  });

  it('picks Japanese, then Korean, then Chinese, by language or script', () => {
    expect(romanizationTarget('こんにちは', 'und')).toBe('Japanese');
    expect(romanizationTarget('東京', 'jpn')).toBe('Japanese');
    expect(romanizationTarget('안녕하세요', 'und')).toBe('Korean');
    expect(romanizationTarget('你好', 'und')).toBe('Chinese');
    expect(romanizationTarget('hello', 'und')).toBeUndefined();
  });

  it('romanizes Chinese lines with tone-marked, hyphen-joined pinyin', async () => {
    const base = toBeautifulLyrics([line(1_000, '你好世界')]);
    if (base.Type !== 'Line') throw new Error('expected lines');
    const result = await romanizeLyrics(base);
    if (result.Type !== 'Line') throw new Error('expected lines');
    expect(result.RomanizedLanguage).toBe('Chinese');
    expect(result.Content[0]).toMatchObject({ Text: '你好世界', RomanizedText: 'nǐ-hǎo-shì-jiè' });
    // The input is left untouched for the unromanized render.
    expect(base.Content[0]).not.toHaveProperty('RomanizedText');
  });

  it('romanizes Korean lines with Revised Romanization', async () => {
    const result = await romanizeLyrics(toBeautifulLyrics([line(1_000, '사랑해')]));
    if (result.Type !== 'Line') throw new Error('expected lines');
    expect(result.RomanizedLanguage).toBe('Korean');
    expect(result.Content[0]).toMatchObject({ Text: '사랑해', RomanizedText: 'salanghae' });
  });

  it('romanizes Japanese lines through Kuroshiro and Kuromoji', async () => {
    const result = await romanizeLyrics(toBeautifulLyrics([line(1_000, 'こんにちは世界')]), { dictionaryPath });
    if (result.Type !== 'Line') throw new Error('expected lines');
    expect(result.RomanizedLanguage).toBe('Japanese');
    expect(result.Content[0]).toMatchObject({ Text: 'こんにちは世界', RomanizedText: 'konnichiwa sekai' });
  });

  it('romanizes every syllable and background vocal', async () => {
    const sung: LyricLine = line(1_000, '안녕 세상', {
      words: [word('안녕', 1_000, 1_500), word('세상', 1_600, 2_000)],
      background: line(1_200, '사랑', { words: [word('사랑', 1_200, 1_600)] }),
    });
    const result = await romanizeLyrics(toBeautifulLyrics([sung]));
    if (result.Type !== 'Syllable') throw new Error('expected syllables');
    const group = result.Content[0];
    if (!group || group.Type !== 'Vocal') throw new Error('expected a vocal');
    expect(group.Lead.Syllables.map((s) => s.RomanizedText)).toEqual(['annyeong', 'sesang']);
    expect(group.Background?.[0]?.Syllables.map((s) => s.RomanizedText)).toEqual(['salang']);
  });

  it('romanizes static lyrics too', async () => {
    const result = await romanizeLyrics(toBeautifulLyrics([line(0, '你好'), line(0, '世界')]));
    if (result.Type !== 'Static') throw new Error('expected static');
    expect(result.RomanizedLanguage).toBe('Chinese');
    expect(result.Lines.map((l) => l.RomanizedText)).toEqual(['nǐ-hǎo', 'shì-jiè']);
  });

  it('resolves Chinese polyphones in vocal context for split syllables', async () => {
    // 行 reads háng in 银行; converting each timed syllable in isolation
    // loses the word and falls back to xíng.
    const sung = line(1_000, '银行', { words: [splitWord('银行', 1_000, 500, ['银', '行'])] });
    const result = await romanizeLyrics(toBeautifulLyrics([sung]));
    if (result.Type !== 'Syllable') throw new Error('expected syllables');
    const group = result.Content[0];
    if (!group || group.Type !== 'Vocal') throw new Error('expected a vocal');
    expect(group.Lead.Syllables.map((s) => s.RomanizedText)).toEqual(['yín', 'háng']);
  });

  it('keeps Korean liaison hyphens when syllables are split', async () => {
    // The vocal reads meog-eo; converting each timed syllable in isolation
    // drops the hyphen the batchim liaison belongs to.
    const sung = line(1_000, '먹어', { words: [splitWord('먹어', 1_000, 500, ['먹', '어'])] });
    const result = await romanizeLyrics(toBeautifulLyrics([sung]));
    if (result.Type !== 'Syllable') throw new Error('expected syllables');
    const group = result.Content[0];
    if (!group || group.Type !== 'Vocal') throw new Error('expected a vocal');
    expect(group.Lead.Syllables.map((s) => s.RomanizedText)).toEqual(['meog-', 'eo']);
  });

  it('keeps kana-less kanji fragments Japanese inside a Japanese vocal', async () => {
    // The vocal locks the language: 世 on its own misdetects as Chinese
    // (shì), and spaced fragments gain word breaks (ni chi).
    const sung = line(1_000, 'こんにちは世界', {
      words: [splitWord('こんにちは世界', 1_000, 200, ['こん', 'にち', 'は', '世', '界'])],
    });
    const result = await romanizeLyrics(toBeautifulLyrics([sung]), { dictionaryPath });
    if (result.Type !== 'Syllable') throw new Error('expected syllables');
    expect(result.RomanizedLanguage).toBe('Japanese');
    const group = result.Content[0];
    if (!group || group.Type !== 'Vocal') throw new Error('expected a vocal');
    expect(group.Lead.Syllables.map((s) => s.RomanizedText)).toEqual(['kon', 'nichi', 'wa', 'yo', 'sakai']);
  });

  it('reads an unsplit Japanese vocal as a whole line', async () => {
    const sung = line(1_000, 'こんにちは世界', { words: [word('こんにちは世界', 1_000, 2_000)] });
    const result = await romanizeLyrics(toBeautifulLyrics([sung]), { dictionaryPath });
    if (result.Type !== 'Syllable') throw new Error('expected syllables');
    const group = result.Content[0];
    if (!group || group.Type !== 'Vocal') throw new Error('expected a vocal');
    expect(group.Lead.Syllables.map((s) => s.RomanizedText)).toEqual(['konnichiwa sekai']);
  });
});
