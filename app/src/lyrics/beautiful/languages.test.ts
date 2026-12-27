import { describe, expect, it } from 'vitest';
import { textDirection } from './languages';

describe('textDirection', () => {
  it('reads Devanagari and Latin lines left-to-right', () => {
    expect(textDirection('तेरे होने से ही')).toBe('ltr');
    expect(textDirection('I am confused')).toBe('ltr');
  });

  it('reads Arabic and Hebrew lines right-to-left', () => {
    expect(textDirection('تیرے ہونے سے ہی')).toBe('rtl');
    expect(textDirection('שלום עולם')).toBe('rtl');
  });

  it('lets the first strong character win in mixed lines', () => {
    expect(textDirection('mil jaaye बस तेरी ही')).toBe('ltr');
    expect(textDirection('بسی तेरी ही')).toBe('rtl');
  });

  it('skips neutral punctuation and defaults empty text to ltr', () => {
    expect(textDirection(',ही तेरी')).toBe('ltr');
    expect(textDirection('')).toBe('ltr');
    expect(textDirection('123')).toBe('ltr');
  });
});
