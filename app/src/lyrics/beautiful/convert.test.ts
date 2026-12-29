import { describe, expect, it } from 'vitest';
import { line, type LyricLine } from '@/lyrics/model';
import { toBeautifulLyrics } from './convert';

const word = (text: string, startMs: number, endMs: number) => ({ text, startMs, endMs, syllables: [] });

describe('toBeautifulLyrics', () => {
  it('keeps untimed lyrics static, without times', () => {
    const result = toBeautifulLyrics([line(0, 'one'), line(0, 'two')]);
    expect(result.Type).toBe('Static');
    if (result.Type !== 'Static') return;
    expect(result.Lines.map((l) => l.Text)).toEqual(['one', 'two']);
  });

  it('maps line-timed lyrics to line vocals, in seconds', () => {
    const result = toBeautifulLyrics([line(1_000, 'one', { sungUntilMs: 3_000 }), line(4_000, 'two')]);
    expect(result.Type).toBe('Line');
    if (result.Type !== 'Line') return;
    expect(result.StartTime).toBe(1);
    expect(result.Content[0]).toMatchObject({ Type: 'Vocal', Text: 'one', StartTime: 1, EndTime: 3 });
  });

  it('maps word-timed lyrics to syllables, with background vocals', () => {
    const sung: LyricLine = line(1_000, 'hello world', {
      words: [word('hello', 1_000, 1_500), word('world', 1_600, 2_200)],
      background: line(1_200, 'echo', { words: [word('echo', 1_200, 1_800)] }),
    });
    const result = toBeautifulLyrics([sung]);
    expect(result.Type).toBe('Syllable');
    if (result.Type !== 'Syllable') return;
    const group = result.Content[0];
    expect(group).toMatchObject({ Type: 'Vocal' });
    if (!group || group.Type !== 'Vocal') return;
    expect(group.Lead.Syllables.map((s) => s.Text)).toEqual(['hello', 'world']);
    expect(group.Lead.Syllables.every((s) => s.IsPartOfWord === false)).toBe(true);
    expect(group.Background?.[0]?.Syllables.map((s) => s.Text)).toEqual(['echo']);
  });

  it('marks all but the last piece of a split word as part of the word', () => {
    const sung: LyricLine = line(0, 'ab', {
      words: [
        {
          text: 'ab',
          startMs: 0,
          endMs: 400,
          syllables: [
            { startMs: 0, endMs: 200, startChar: 0, endChar: 1 },
            { startMs: 200, endMs: 400, startChar: 1, endChar: 2 },
          ],
        },
      ],
    });
    const result = toBeautifulLyrics([sung]);
    if (result.Type !== 'Syllable') throw new Error('expected syllables');
    const group = result.Content[0];
    if (!group || group.Type !== 'Vocal') throw new Error('expected a vocal');
    expect(group.Lead.Syllables.map((s) => [s.Text, s.IsPartOfWord])).toEqual([
      ['a', true],
      ['b', false],
    ]);
  });

  it('turns a long instrumental gap into an interlude, and drops a short one', () => {
    const long = toBeautifulLyrics([line(0, 'a'), line(10_000, ''), line(20_000, 'b')]);
    if (long.Type !== 'Line') throw new Error('expected lines');
    expect(long.Content[1]).toMatchObject({ Type: 'Interlude', StartTime: 10, EndTime: 20 });

    const short = toBeautifulLyrics([line(0, 'a'), line(10_000, ''), line(11_000, 'b')]);
    if (short.Type !== 'Line') throw new Error('expected lines');
    expect(short.Content.some((entry) => entry.Type === 'Interlude')).toBe(false);
  });

  it('aligns naturally to the majority side of a duet', () => {
    expect(toBeautifulLyrics([line(0, 'a'), line(1_000, 'b', { alignment: 'end' })]).NaturalAlignment).toBe('Left');
    expect(
      toBeautifulLyrics([
        line(0, 'a', { alignment: 'end' }),
        line(1_000, 'b', { alignment: 'end' }),
        line(2_000, 'c'),
      ]).NaturalAlignment,
    ).toBe('Right');
  });

  it('carries the source’s translation row', () => {
    const result = toBeautifulLyrics([line(1_000, 'こんにちは', { translation: 'hello' })]);
    if (result.Type !== 'Line') throw new Error('expected lines');
    expect(result.Content[0]).toMatchObject({ Translation: 'hello' });
  });

  it('leaves the translation out when asked to', () => {
    const result = toBeautifulLyrics([line(1_000, 'hi', { translation: 'hello' })], { translations: false });
    if (result.Type !== 'Line') throw new Error('expected lines');
    expect(result.Content[0]).not.toHaveProperty('Translation');
  });

  it('drops a translation identical to the line', () => {
    const result = toBeautifulLyrics([line(1_000, 'hello', { translation: ' hello ' })]);
    if (result.Type !== 'Line') throw new Error('expected lines');
    expect(result.Content[0]).not.toHaveProperty('Translation');
  });

  it('detects the language and the script Beautiful Lyrics can romanize', () => {
    const japanese = toBeautifulLyrics([line(1_000, 'こんにちは世界'), line(2_000, '君の名は')]);
    expect(japanese.Language).toBe('jpn');
    expect(japanese.RomanizedLanguage).toBe('Japanese');

    const korean = toBeautifulLyrics([line(1_000, '사랑해')]);
    expect(korean.RomanizedLanguage).toBe('Korean');

    const chinese = toBeautifulLyrics([line(1_000, '你好世界')]);
    expect(chinese.RomanizedLanguage).toBe('Chinese');

    expect(toBeautifulLyrics([line(1_000, 'hello world, this is a song')]).RomanizedLanguage).toBeUndefined();
  });

  it('aligns right-to-left languages to the right regardless of the duet side', () => {
    const result = toBeautifulLyrics([line(1_000, 'سلام دنیا'), line(2_000, 'چطوری')]);
    expect(result.Language).toBe('urd');
    expect(result.NaturalAlignment).toBe('Right');
  });

  it('finds romanizable static lines too', () => {
    const result = toBeautifulLyrics([line(0, 'こんにちは'), line(0, '世界')]);
    if (result.Type !== 'Static') throw new Error('expected static');
    expect(result.RomanizedLanguage).toBe('Japanese');
  });
});
