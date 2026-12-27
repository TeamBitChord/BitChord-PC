// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import SyllableVocals from './SyllableVocals';

const syllable = (Text: string, StartTime: number, EndTime: number) => ({
  Text,
  StartTime,
  EndTime,
  IsPartOfWord: false,
});

describe('SyllableVocals letters', () => {
  it('keeps combining marks attached to their base letter', () => {
    const host = document.createElement('div');
    // A 2s syllable takes the per-letter path; splitting तेरे by code
    // point detaches its matras onto dotted circles.
    const vocals = new SyllableVocals(host, [syllable('तेरे', 0, 2)], false, false);
    try {
      const letters = [...host.querySelectorAll('.Letter')].map((element) => element.textContent ?? '');
      expect(letters.join('')).toBe('तेरे');
      expect(letters.every((letter) => !/^\p{Mark}/u.test(letter))).toBe(true);
    } finally {
      vocals.Destroy();
    }
  });

  it('keeps Latin letters split one by one', () => {
    const host = document.createElement('div');
    const vocals = new SyllableVocals(host, [syllable('hello', 0, 2)], false, false);
    try {
      const letters = [...host.querySelectorAll('.Letter')].map((element) => element.textContent ?? '');
      expect(letters).toEqual(['h', 'e', 'l', 'l', 'o']);
    } finally {
      vocals.Destroy();
    }
  });
});
